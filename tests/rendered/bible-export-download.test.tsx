/**
 * The bible's export buttons word each refusal in the page's words and save nothing (Phase 1.H, #27), and a download
 * refused because the process's export slots are full (`STREAM_CAPACITY`, audit A-58) says to try again in a moment,
 * never that the bible is too large or the export failed.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { Toaster } from 'sonner';
import { useExportDownload } from '@/components/bible/use-export-download';
import { mockFetch } from '../helpers/bible-ui';

function Harness() {
    const { start } = useExportDownload('ada', 'book_1');
    return (
        <>
            <button type="button" onClick={() => void start('pdf')}>
                PDF
            </button>
            <button type="button" onClick={() => void start('bundle')}>
                Bundle
            </button>
            <Toaster />
        </>
    );
}

const refusal = (status: number, reason: string) => ({ status, json: { error: { code: status === 429 ? 'RATE_LIMITED' : 'VALIDATION_ERROR', message: 'refused', details: { reason } } } });

it('says to try again in a moment when every export slot is taken, and too large when the bible is', async () => {
    const created = jest.fn(() => 'blob:x');
    URL.createObjectURL = created;
    mockFetch({
        'GET /api/w/ada/books/book_1/export/pdf': refusal(429, 'STREAM_CAPACITY'),
        'GET /api/w/ada/books/book_1/export/bundle': refusal(400, 'EXPORT_TOO_LARGE'),
    });
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'PDF' }));
    expect(await screen.findByText('Too many downloads are running; try again in a moment.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Bundle' }));
    expect(await screen.findByText('This bible is too large to export as one file.')).toBeInTheDocument();
    expect(created).not.toHaveBeenCalled();
});
