/**
 * The AI-use record on the Exports page (Phase 7.4), rendered: the card links to the public statement, downloads the
 * file the API answers under the name it gives, and shows a refusal instead of saving it; the book's title is asked
 * for only when the author ticks the box (owner decision 2026-12-10); a viewer without `books.export` is not offered
 * it; axe.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { axe } from 'jest-axe';
import { Toaster } from 'sonner';

jest.mock('next/link', () => ({
    __esModule: true,
    default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}));
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/book_1/exports',
    useSearchParams: () => new URLSearchParams(),
}));

import { AiUseRecordCard } from '@/components/exports/AiUseRecordCard';
import { ExportsPage } from '@/components/exports/ExportsPage';

const URL_OF_RECORD = '/api/w/ada/books/book_1/export/ai-use';

function fetchAnswering(answer: { status: number; body: BlobPart; type: string; disposition?: string }): string[] {
    const calls: string[] = [];
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
        calls.push(String(input));
        return {
            ok: answer.status < 300,
            status: answer.status,
            headers: { get: (h: string) => (h.toLowerCase() === 'content-disposition' ? (answer.disposition ?? null) : answer.type) },
            blob: async () => new Blob([answer.body], { type: answer.type }),
            json: async () => JSON.parse(String(answer.body)),
        };
    }) as unknown as typeof fetch;
    return calls;
}

function mount() {
    return render(
        <>
            <AiUseRecordCard workspaceSlug="ada" bookId="book_1" />
            <Toaster />
        </>,
    );
}

describe('AiUseRecordCard', () => {
    let clicked: Array<{ href: string; download: string }>;
    beforeEach(() => {
        clicked = [];
        URL.createObjectURL = jest.fn(() => 'blob:record');
        URL.revokeObjectURL = jest.fn();
        jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
            clicked.push({ href: this.getAttribute('href') ?? '', download: this.download });
        });
    });
    afterEach(() => jest.restoreAllMocks());

    it('links to the public statement of how the AI is used', () => {
        mount();
        expect(screen.getByRole('link', { name: 'Read how Inkquisitor uses AI' })).toHaveAttribute('href', '/ai-use');
    });

    it('saves the file the API answers, under the name it gives', async () => {
        const calls = fetchAnswering({ status: 200, body: '# AI-use record', type: 'text/markdown', disposition: 'attachment; filename="ai-use-record-book_1.md"' });
        mount();
        fireEvent.click(screen.getByRole('button', { name: 'Download the record' }));
        await waitFor(() => expect(clicked).toEqual([{ href: 'blob:record', download: 'ai-use-record-book_1.md' }]));
        expect(calls).toEqual([URL_OF_RECORD]);
    });

    it('asks for the title only when the box is ticked, which it is not by default', async () => {
        const calls = fetchAnswering({ status: 200, body: '# AI-use record', type: 'text/markdown', disposition: 'attachment; filename="ai-use-record-book_1.md"' });
        mount();
        const box = screen.getByRole('checkbox', { name: "Include the book's title" });
        expect(box).not.toBeChecked();
        fireEvent.click(box);
        expect(box).toBeChecked();
        fireEvent.click(screen.getByRole('button', { name: 'Download the record' }));
        await waitFor(() => expect(calls).toEqual([`${URL_OF_RECORD}?title=true`]));
        fireEvent.click(box);
        await waitFor(() => expect(screen.getByRole('button', { name: 'Download the record' })).not.toBeDisabled());
        fireEvent.click(screen.getByRole('button', { name: 'Download the record' }));
        await waitFor(() => expect(calls).toEqual([`${URL_OF_RECORD}?title=true`, URL_OF_RECORD]));
    });

    it('shows a refusal instead of saving the error as the record', async () => {
        fetchAnswering({ status: 403, body: JSON.stringify({ error: { code: 'FORBIDDEN', message: 'x' } }), type: 'application/json' });
        mount();
        fireEvent.click(screen.getByRole('button', { name: 'Download the record' }));
        expect(await screen.findByText('The record could not be downloaded. Try again in a moment.')).toBeInTheDocument();
        expect(clicked).toEqual([]);
    });

    it('is not offered to a viewer without books.export', () => {
        render(<ExportsPage workspaceSlug="ada" book={{ id: 'book_1', title: 'The Salt Roads' }} initial={null} />);
        expect(document.getElementById('exports-ai-use')).toBeNull();
    });

    it('has no axe violations', async () => {
        const { container } = mount();
        expect(await axe(container)).toHaveNoViolations();
    });
});
