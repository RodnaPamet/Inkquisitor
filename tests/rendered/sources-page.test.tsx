/**
 * The Sources page (Phase 4.0, D23 and D26; 7.H-a), rendered (issue #124): what each state of a library and a source
 * says to the author — an empty library, a source ready to read with its cost shown before anything is sent, the
 * confirmation that names the "at most" and the one POST it sends, a changed estimate worded and re-quoted, a running
 * source's progress, every stop worded from its code, the passages the model DECLINED counted plainly (7.H-a), an
 * upload refused by its reason, the series library and a book's opt-in to it, and a reader who reads and presses
 * nothing; axe.
 *
 * Counted wording is checked with its count: the suite selects ICU plurals (`tests/helpers/next-intl-plural.ts`).
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { Toaster } from 'sonner';

jest.mock('next-intl', () => jest.requireActual<typeof import('../helpers/next-intl-plural')>('../helpers/next-intl-plural').pluralNextIntl());
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/book_1/sources',
    useSearchParams: () => new URLSearchParams(),
}));

import { SourcesPage } from '@/components/sources/SourcesPage';
import { KeyboardShortcutProvider } from '@/lib/hooks/use-keyboard-shortcut';
import type { SourceView } from '@/lib/sources/api-client';
import { mockFetch } from '../helpers/bible-ui';

const BOOK = { id: 'book_1', title: 'The Salt Roads' };

function sourceOf(over: Partial<SourceView> & Pick<SourceView, 'id' | 'filename'>): SourceView {
    return {
        format: 'DOCX',
        byteLength: 20_480,
        version: 1,
        supersedesId: null,
        status: 'ESTIMATED',
        outcome: null,
        chunkCount: 12,
        chunksDone: 0,
        factCount: 0,
        estimateMicroUsd: 40_000,
        worstCaseMicroUsd: 120_000,
        spentMicroUsd: 0,
        scope: 'BOOK',
        createdAt: '2026-12-01T10:00:00.000Z',
        finishedAt: null,
        awaitsEmbedding: false,
        modelRefused: 0,
        ...over,
    };
}

type Series = Array<SourceView & { optedIn: boolean }>;

function mount({ sources = [], series = [], canEdit = true, book = BOOK }: { sources?: SourceView[]; series?: Series; canEdit?: boolean; book?: typeof BOOK | null } = {}) {
    return render(
        <KeyboardShortcutProvider>
            <SourcesPage workspaceSlug="ada" book={book} sources={sources} series={book ? series : undefined} canEdit={canEdit} />
            <Toaster />
        </KeyboardShortcutProvider>,
    );
}

function card(name: string): HTMLElement {
    return screen.getByRole('heading', { name: new RegExp(name) }).closest('[data-testid="source-card"]') as HTMLElement;
}

beforeEach(() => mockFetch({}));
afterEach(() => jest.useRealTimers());

describe('the Sources page: an empty library', () => {
    it('says the book has no sources yet, offers the upload to an editor, and says the series library is empty', () => {
        mount();
        expect(screen.getByRole('heading', { level: 1, name: 'Sources' })).toBeInTheDocument();
        expect(screen.getByText('No sources yet')).toBeInTheDocument();
        expect(screen.getByText('Upload a draft, notes or an earlier book to have its facts read.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Upload a source' })).toBeInTheDocument();
        expect(screen.getByText('DOCX, Markdown, text, EPUB or PDF (with a text layer), up to 20 MB.')).toBeInTheDocument();
        expect(screen.getByText('The series library holds no sources yet.')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Review facts' })).toHaveAttribute('href', '/w/ada/books/book_1/facts');
        expect(screen.queryByTestId('source-card')).toBeNull();
    });

    it('the series library: its own title and list, its facts link, and no opt-in panel', () => {
        mount({ book: null });
        expect(screen.getByRole('heading', { level: 1, name: 'Series library' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Series sources' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Review facts' })).toHaveAttribute('href', '/w/ada/series/facts');
        expect(document.getElementById('series-opt-in')).toBeNull();
    });
});

describe('the Sources page: a source to read', () => {
    const READY = sourceOf({ id: 'src_1', filename: 'draft-one.docx' });

    it('shows the source, its status and its cost before anything is sent', () => {
        mount({ sources: [READY] });
        const c = within(card('draft-one.docx'));
        expect(c.getByText('Ready to read')).toBeInTheDocument();
        expect(c.getByText('DOCX · 20 KB · 0 of 12 passages read · 0 facts')).toBeInTheDocument();
        expect(c.getByText('Estimated cost $0.04, at most $0.12; spent so far $0.00.')).toBeInTheDocument();
        expect(c.getByRole('button', { name: 'Read facts' })).toBeInTheDocument();
        expect(screen.queryByTestId('source-model-refused')).toBeNull();
    });

    it('reading facts asks first, naming the "at most", and the confirmation sends exactly that amount once', async () => {
        const { requests } = mockFetch({
            'POST /api/w/ada/sources/src_1/ingest': { json: { sourceId: 'src_1' } },
            'GET /api/w/ada/sources/src_1': { json: { source: { ...READY, status: 'RUNNING', chunksDone: 3 } } },
        });
        mount({ sources: [READY] });
        fireEvent.click(within(card('draft-one.docx')).getByRole('button', { name: 'Read facts' }));
        const dialog = await screen.findByRole('dialog');
        expect(dialog).toHaveTextContent('Read the facts in draft-one.docx?');
        expect(dialog).toHaveTextContent(/12 passages will be sent to the AI model\. Expected cost \$0\.04; it will not spend more than \$0\.12\./);
        expect(requests.filter((r) => r.method === 'POST')).toEqual([]);
        await act(async () => {
            fireEvent.click(within(dialog).getByRole('button', { name: 'Read facts (at most $0.12)' }));
        });
        await waitFor(() => expect(requests.filter((r) => r.method === 'POST').map((r) => [r.url, r.body])).toEqual([['/api/w/ada/sources/src_1/ingest', { confirmWorstCaseMicroUsd: 120_000 }]]));
        await waitFor(() => expect(within(card('draft-one.docx')).getByText('Queued')).toBeInTheDocument());
        expect(within(card('draft-one.docx')).getByRole('status')).toHaveTextContent('Reading passage 0 of 12…');
        expect(await screen.findByText('Reading facts…')).toBeInTheDocument();
    });

    it('a cost that changed since the page showed it is worded, and the dialog re-quotes the server’s new amount', async () => {
        mockFetch({
            'POST /api/w/ada/sources/src_1/ingest': {
                status: 409,
                json: { error: { code: 'CONFLICT', message: 'server words', details: { reason: 'ESTIMATE_CHANGED', worstCaseMicroUsd: 250_000, expectedMicroUsd: 90_000 } } },
            },
        });
        mount({ sources: [READY] });
        fireEvent.click(within(card('draft-one.docx')).getByRole('button', { name: 'Read facts' }));
        const dialog = await screen.findByRole('dialog');
        await act(async () => {
            fireEvent.click(within(dialog).getByRole('button', { name: 'Read facts (at most $0.12)' }));
        });
        expect(await screen.findByText('The cost changed since it was shown. Check the new amount and confirm again.')).toBeInTheDocument();
        expect(screen.queryByText('server words')).toBeNull();
        expect(await within(screen.getByRole('dialog')).findByRole('button', { name: 'Read facts (at most $0.25)' })).toBeInTheDocument();
        expect(screen.getByRole('dialog')).toHaveTextContent(/Expected cost \$0\.09; it will not spend more than \$0\.25\./);
    });

    it('a running source shows its progress and is polled until it finishes; nothing to press but Remove', async () => {
        jest.useFakeTimers();
        const running = sourceOf({ id: 'src_2', filename: 'notes.md', format: 'MARKDOWN', status: 'RUNNING', chunksDone: 4 });
        const { requests } = mockFetch({ 'GET /api/w/ada/sources/src_2': { json: { source: { ...running, status: 'DONE', chunksDone: 12, factCount: 7, outcome: 'OK' } } } });
        mount({ sources: [running] });
        const c = within(card('notes.md'));
        expect(c.getByText('Reading')).toBeInTheDocument();
        expect(c.getByRole('status')).toHaveTextContent('Reading passage 4 of 12…');
        expect(c.queryByRole('button', { name: /Read facts|Resume reading/ })).toBeNull();
        expect(c.getByRole('button', { name: 'Remove' })).toBeInTheDocument();
        await act(async () => {
            jest.advanceTimersByTime(2_000);
        });
        expect(requests.map((r) => `${r.method} ${r.url}`)).toContain('GET /api/w/ada/sources/src_2');
        await act(async () => {
            await Promise.resolve();
        });
        expect(within(card('notes.md')).getByText('Read')).toBeInTheDocument();
        expect(within(card('notes.md')).queryByRole('status')).toBeNull();
        expect(within(card('notes.md')).getByText('MARKDOWN · 20 KB · 12 of 12 passages read · 7 facts')).toBeInTheDocument();
    });
});

describe('the Sources page: how a run ended', () => {
    it.each([
        ['CEILING', "Stopped: the workspace's monthly AI spending limit was reached. Resume next month or after raising it."],
        ['BUDGET', 'Stopped: the next passage would cost more than the amount you confirmed. Resume to confirm a new amount.'],
        ['PARTIAL', 'Some passages could not be read this time; read the rest again to resume.'],
        ['SOMETHING_NEW', 'Stopped.'],
    ])('a stop of %s is worded from its code, and the rest can be resumed', (outcome, words) => {
        mount({ sources: [sourceOf({ id: 'src_3', filename: 'old-book.epub', format: 'EPUB', status: 'STOPPED', outcome, chunksDone: 5 })] });
        const c = within(card('old-book.epub'));
        expect(c.getByText('Stopped')).toBeInTheDocument();
        expect(c.getByText(words)).toBeInTheDocument();
        expect(c.getByRole('button', { name: 'Resume reading' })).toBeInTheDocument();
    });

    it('a resume confirms only the remaining passages’ share of the "at most"', async () => {
        mount({ sources: [sourceOf({ id: 'src_3', filename: 'old-book.epub', status: 'STOPPED', outcome: 'CEILING', chunksDone: 6 })] });
        fireEvent.click(within(card('old-book.epub')).getByRole('button', { name: 'Resume reading' }));
        const dialog = await screen.findByRole('dialog');
        expect(dialog).toHaveTextContent(/6 passages will be sent/);
        expect(within(dialog).getByRole('button', { name: 'Read facts (at most $0.06)' })).toBeInTheDocument();
    });

    it('every passage read but the indexing failed: says so (no model call) and offers the resume', () => {
        mount({ sources: [sourceOf({ id: 'src_4', filename: 'index-me.txt', status: 'STOPPED', outcome: 'PARTIAL', chunksDone: 12, awaitsEmbedding: true })] });
        const c = within(card('index-me.txt'));
        expect(c.getByText('Every passage was read, but indexing them for search failed; resume to index them again (no model call).')).toBeInTheDocument();
        expect(c.queryByText('Some passages could not be read this time; read the rest again to resume.')).toBeNull();
        expect(c.getByRole('button', { name: 'Resume reading' })).toBeInTheDocument();
    });

    it('a finished source with nothing left to read offers no read button', () => {
        mount({ sources: [sourceOf({ id: 'src_5', filename: 'done.docx', status: 'DONE', outcome: 'OK', chunksDone: 12, factCount: 9 })] });
        const c = within(card('done.docx'));
        expect(c.getByText('Read')).toBeInTheDocument();
        expect(c.queryByRole('button', { name: /Read facts|Resume reading/ })).toBeNull();
    });
});

describe('the Sources page: passages the model declined (7.H-a)', () => {
    it('counts them plainly: nothing was taken from them, the rest was read as usual', () => {
        mount({ sources: [sourceOf({ id: 'src_6', filename: 'dark-chapter.docx', status: 'DONE', outcome: 'OK', chunksDone: 12, factCount: 4, modelRefused: 3 })] });
        expect(within(card('dark-chapter.docx')).getByTestId('source-model-refused')).toHaveTextContent(
            'The AI declined to read 3 passages of this file, so nothing was taken from them. The rest was read as usual.',
        );
    });

    it('one declined passage reads in the singular', () => {
        mount({ sources: [sourceOf({ id: 'src_6', filename: 'dark-chapter.docx', status: 'DONE', outcome: 'OK', chunksDone: 12, modelRefused: 1 })] });
        expect(screen.getByTestId('source-model-refused')).toHaveTextContent('The AI declined to read 1 passage of this file, so nothing was taken from it. The rest was read as usual.');
    });

    it('beside a stop: both the stop and the count are said', () => {
        mount({ sources: [sourceOf({ id: 'src_7', filename: 'half.docx', status: 'STOPPED', outcome: 'CEILING', chunksDone: 6, modelRefused: 2 })] });
        const c = within(card('half.docx'));
        expect(c.getByText(/monthly AI spending limit was reached/)).toBeInTheDocument();
        expect(c.getByTestId('source-model-refused')).toHaveTextContent('The AI declined to read 2 passages of this file');
    });
});

describe('the Sources page: uploading', () => {
    function pick(file: File) {
        const input = document.getElementById('source-upload-input') as HTMLInputElement;
        Object.defineProperty(input, 'files', { configurable: true, value: [file] });
        fireEvent.change(input);
    }

    it('a file past 20 MB is refused in the browser, worded, and never sent', async () => {
        const { requests } = mockFetch({});
        mount();
        const big = new File(['x'], 'huge.pdf', { type: 'application/pdf' });
        Object.defineProperty(big, 'size', { value: 20 * 1024 * 1024 + 1 });
        pick(big);
        expect(await screen.findByText('That file is larger than 20 MB.')).toBeInTheDocument();
        expect(requests).toEqual([]);
    });

    it('a refused upload is worded from its reason, never the server’s sentence; nothing is added', async () => {
        mockFetch({ 'POST /api/w/ada/books/book_1/sources/upload': { status: 400, json: { error: { code: 'BAD_REQUEST', message: 'server words', details: { reason: 'SOURCE_NO_TEXT_LAYER' } } } } });
        mount();
        await act(async () => {
            pick(new File(['%PDF-1.7'], 'scan.pdf', { type: 'application/pdf' }));
        });
        expect(await screen.findByText('That PDF has no text layer (it is probably scanned pages). Inkquisitor does not read text from images.')).toBeInTheDocument();
        expect(screen.queryByText('server words')).toBeNull();
        expect(screen.queryByTestId('source-card')).toBeNull();
    });

    it('a read upload is listed at once, its name in the header and never the URL', async () => {
        const uploaded = sourceOf({ id: 'src_new', filename: 'chapter one.md', format: 'MARKDOWN' });
        const { fn } = mockFetch({ 'POST /api/w/ada/books/book_1/sources/upload': { json: { source: uploaded } } });
        mount();
        await act(async () => {
            pick(new File(['# One'], 'chapter one.md', { type: 'text/markdown' }));
        });
        expect(await screen.findByText('Source read.')).toBeInTheDocument();
        expect(card('chapter one.md')).toBeInTheDocument();
        const [url, init] = fn.mock.calls[0] as [string, RequestInit];
        // The upload's own path, which the proxy does not run for (owner decision 10): never the library's GET.
        expect([url, init.method]).toEqual(['/api/w/ada/books/book_1/sources/upload', 'POST']);
        expect((init.headers as Record<string, string>)['x-source-filename']).toBe('chapter%20one.md');
    });
});

describe('the Sources page: removing and the series', () => {
    it('Remove hides the source at once behind an undo toast', async () => {
        mount({ sources: [sourceOf({ id: 'src_1', filename: 'draft-one.docx' })] });
        fireEvent.click(within(card('draft-one.docx')).getByRole('button', { name: 'Remove' }));
        expect(screen.queryByTestId('source-card')).toBeNull();
        expect(await screen.findByText('draft-one.docx removed')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    });

    it('a book draws on a series source by one PUT, and the button then offers to stop', async () => {
        const { requests } = mockFetch({ 'PUT /api/w/ada/books/book_1/series-sources/ser_1': { json: { optedIn: true } } });
        mount({ series: [{ ...sourceOf({ id: 'ser_1', filename: 'book-one.epub', scope: 'SERIES', factCount: 14 }), optedIn: false }] });
        expect(screen.getByText(/book-one\.epub/)).toHaveTextContent('book-one.epub · 14 facts');
        const toggle = screen.getByTestId('series-opt-in');
        expect(toggle).toHaveAccessibleName('Draw on it');
        expect(toggle).toHaveAttribute('aria-pressed', 'false');
        await act(async () => {
            fireEvent.click(toggle);
        });
        await waitFor(() => expect(screen.getByTestId('series-opt-in')).toHaveAccessibleName('Stop drawing on it'));
        expect(screen.getByTestId('series-opt-in')).toHaveAttribute('aria-pressed', 'true');
        expect(requests.map((r) => `${r.method} ${r.url}`)).toEqual(['PUT /api/w/ada/books/book_1/series-sources/ser_1']);
    });
});

describe('the Sources page: a reader', () => {
    it('reads the sources, their costs and the declined count, and is given nothing to press', () => {
        mount({
            canEdit: false,
            sources: [sourceOf({ id: 'src_1', filename: 'draft-one.docx', status: 'STOPPED', outcome: 'CEILING', chunksDone: 2, modelRefused: 2 })],
            series: [
                { ...sourceOf({ id: 'ser_1', filename: 'book-one.epub', scope: 'SERIES' }), optedIn: true },
                { ...sourceOf({ id: 'ser_2', filename: 'book-two.epub', scope: 'SERIES' }), optedIn: false },
            ],
        });
        expect(screen.getByText('You can read the sources and their facts; an owner or editor adds and removes them.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Upload a source' })).toBeNull();
        expect(document.getElementById('source-upload-input')).toBeNull();
        const c = within(card('draft-one.docx'));
        expect(c.getByText(/monthly AI spending limit was reached/)).toBeInTheDocument();
        expect(c.getByTestId('source-model-refused')).toBeInTheDocument();
        expect(c.queryByRole('button')).toBeNull();
        expect(screen.queryByTestId('series-opt-in')).toBeNull();
        expect(screen.getByText('Drawn on')).toBeInTheDocument();
        expect(screen.getByText('Not drawn on')).toBeInTheDocument();
    });
});

describe('the Sources page: accessibility', () => {
    it('has no axe violations with sources in several states', async () => {
        const { container } = mount({
            sources: [
                sourceOf({ id: 'src_1', filename: 'draft-one.docx' }),
                sourceOf({ id: 'src_2', filename: 'dark.docx', status: 'DONE', outcome: 'OK', chunksDone: 12, modelRefused: 2 }),
            ],
            series: [{ ...sourceOf({ id: 'ser_1', filename: 'book-one.epub', scope: 'SERIES' }), optedIn: false }],
        });
        expect(await axe(container)).toHaveNoViolations();
    });
});
