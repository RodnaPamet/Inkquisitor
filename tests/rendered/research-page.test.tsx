/**
 * The Research page (Phase 2.6): write a brief (question, purpose, scope,
 * URLs, depth); run it; a live run's progress; a finished run that kept
 * nothing says why (rule 6); findings with their quoted, linked sources;
 * proposals reviewed with 2.5's review UI; a reader reads and decides nothing;
 * refusals worded from their reason; no axe violation.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { Toaster } from 'sonner';

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/book_1/research',
    useSearchParams: () => new URLSearchParams(),
}));

import { ResearchPage } from '@/components/research/ResearchPage';
import { applyResearchEvent, INITIAL_RESEARCH_STREAM } from '@/components/research/use-research-stream';
import type { BriefView, RunReviewView, RunView } from '@/lib/research/api-client';
import { getFieldDef } from '@/lib/bible/templates';
import { EMPTY_PROGRESS } from '@/lib/research/vocabulary';
import { KIND_LABELS, mockFetch, SLUG } from '../helpers/bible-ui';

const BOOK = { id: 'book_1', title: 'The Mews' };
const API = `/api/w/${SLUG}/books/${BOOK.id}/research`;
const ELEMENTS = [{ id: 'e1', name: 'Wren', kind: 'CHARACTER' as const }];

function run(over: Partial<RunView> = {}): RunView {
    return {
        id: 'r1',
        briefId: 'b1',
        status: 'DONE',
        outcome: 'OK',
        depth: 'QUICK',
        progress: { ...EMPTY_PROGRESS, phase: 'finished' },
        spentMicroUsd: 42_000,
        createdAt: '2026-11-20T10:00:00.000Z',
        finishedAt: '2026-11-20T10:01:00.000Z',
        metrics: { searches: 2, fetches: 3, sourcesRead: 3, findingsDrafted: 2, findingsKept: 1, proposalsKept: 1, findingRefusals: {}, fitRefusals: {}, reviewRequired: false, errorCode: null, egressListed: 2, egressUnlisted: 0 },
        ...over,
    };
}

function brief(over: Partial<BriefView> = {}): BriefView {
    return {
        id: 'b1',
        question: 'How did medieval falconers train hawks?',
        purpose: 'Methods for my falconer.',
        depth: 'QUICK',
        status: 'DONE',
        urls: ['https://falconry.example.org/manning'],
        scope: [{ id: 'e1', name: 'Wren', kind: 'CHARACTER' }],
        chapters: [],
        scenes: [],
        sources: [{ id: 's1', filename: 'notes.txt', byteLength: 120 }],
        createdAt: '2026-11-20T09:00:00.000Z',
        latestRun: run(),
        ...over,
    };
}

const REVIEW: RunReviewView = {
    sceneNotes: [],
    run: run(),
    egress: {
        items: [
            { position: 0, tool: 'web_search', text: 'medieval falconry manning a hawk', refusal: null },
            { position: 1, tool: 'web_fetch', text: 'https://falconry.example.org/manning', refusal: null },
        ],
        unlisted: 0,
    },
    findings: [
        {
            id: 'f-1',
            ref: 'f1',
            claim: 'Falconers began by manning the bird.',
            summary: 'Falconers kept the bird on the fist for hours.',
            confidence: 'HIGH',
            noFitReason: null,
            keptElementId: null,
            citations: [{ id: 'c1', kind: 'URL', url: 'https://falconry.example.org/manning', title: 'Manning a hawk', quotedSpan: 'Medieval falconers began training by manning the bird.', retrievedAt: null }],
        },
    ],
    fields: [
        {
            id: 'p1',
            kind: 'FIELD',
            status: 'PENDING',
            operation: 'ADD',
            elementId: 'e1',
            elementName: 'Wren',
            elementKind: 'CHARACTER',
            fieldKey: 'want',
            field: getFieldDef('CHARACTER', 'want')!,
            proposedValue: 'To man the queen’s falcon.',
            currentValue: null,
            baseVersion: 2,
            currentVersion: 2,
            rationale: 'Manning shapes what she wants.',
            flags: ['POSSIBLE_INSTRUCTION'],
            findingIds: ['f-1'],
        },
    ],
    newElements: [],
};

function renderPage(over: Partial<Parameters<typeof ResearchPage>[0]> = {}) {
    return render(
        <>
            <ResearchPage workspaceSlug={SLUG} book={BOOK} briefs={[brief()]} truncated={false} elements={ELEMENTS} kindLabels={KIND_LABELS} canEdit initialReview={REVIEW} {...over} />
            <Toaster />
        </>,
    );
}

describe('the research page', () => {
    it('shows the brief, its finished run, the findings with quoted and linked sources, and the proposals; no axe violation', async () => {
        mockFetch({});
        const { container } = renderPage();
        const card = screen.getByTestId('research-brief');
        expect(within(card).getByText('How did medieval falconers train hawks?')).toBeInTheDocument();
        expect(within(card).getByText('About: Wren')).toBeInTheDocument();
        expect(within(card).getByTestId('run-outcome')).toHaveTextContent('Each finding below rests on a passage quoted from its source');
        const finding = screen.getByTestId('research-finding');
        expect(within(finding).getByText(/Medieval falconers began training by manning the bird\./)).toBeInTheDocument();
        const link = within(finding).getByRole('link', { name: 'Manning a hawk' });
        expect(link).toHaveAttribute('href', 'https://falconry.example.org/manning');
        expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
        const proposal = screen.getByTestId('research-field-proposal');
        expect(within(proposal).getByTestId('research-diff-p1')).toBeInTheDocument();
        expect(within(proposal).getByTestId('proposal-flag')).toBeInTheDocument();
        expect(within(proposal).getByText('f1 — Falconers began by manning the bird.')).toBeInTheDocument();
        expect(await axe(container)).toHaveNoViolations();
    });

    it('writes a brief from the form: question, purpose, URLs, depth', async () => {
        const { requests } = mockFetch({ [`POST ${API}/briefs`]: { status: 201, json: { brief: { id: 'b2' } } }, [`GET ${API}/briefs`]: { json: { briefs: [brief()], truncated: false } } });
        renderPage({ briefs: [], initialReview: null });
        fireEvent.change(screen.getByLabelText(/^Question/), { target: { value: 'What did a Regency dance card hold?' } });
        fireEvent.change(screen.getByLabelText(/^What it is for/), { target: { value: 'My heroine’s first ball.' } });
        fireEvent.change(screen.getByLabelText(/^URLs to read/), { target: { value: 'https://regency.example.net/cards\nhttps://regency.example.net/balls' } });
        fireEvent.click(screen.getByLabelText(/^Thorough/));
        fireEvent.click(screen.getByRole('button', { name: 'Save brief' }));
        await waitFor(() => expect(requests.some((r) => r.method === 'POST')).toBe(true));
        expect(requests.find((r) => r.method === 'POST')!.body).toEqual({
            question: 'What did a Regency dance card hold?',
            purpose: 'My heroine’s first ball.',
            depth: 'THOROUGH',
            scopeElementIds: [],
            scopeChapterIds: [],
            urls: ['https://regency.example.net/cards', 'https://regency.example.net/balls'],
        });
        expect(await screen.findByText('Brief saved.')).toBeInTheDocument();
    });

    it('the scope picker searches every entry on the server as the author types, not only the first page (A-32)', async () => {
        const pageApi = `POST /api/w/${SLUG}/books/${BOOK.id}/elements/page`;
        const { requests } = mockFetch({
            [pageApi]: { json: { elements: [{ id: 'e140', name: 'Zara Venn', kind: 'CHARACTER' }], nextCursor: null } },
            [`POST ${API}/briefs`]: { status: 201, json: { brief: { id: 'b2' } } },
            [`GET ${API}/briefs`]: { json: { briefs: [], truncated: false } },
        });
        renderPage({ briefs: [], initialReview: null });
        const user = userEvent.setup();
        await user.click(screen.getByRole('combobox', { name: 'Choose entries' }));
        // The page's first entries, with nothing typed; no request yet.
        expect(await screen.findByRole('option', { name: /Wren/ })).toBeInTheDocument();
        await user.type(screen.getByPlaceholderText('Search entries…'), 'Zara');
        await user.click(await screen.findByRole('option', { name: /Zara Venn/ }));
        // What the author typed went in the body of the list's POST page request, never in an address (A-117).
        const searches = requests.filter((r) => r.url === `/api/w/${SLUG}/books/${BOOK.id}/elements/page`);
        expect(searches.length).toBeGreaterThan(0);
        for (const r of searches) expect(r.method).toBe('POST');
        expect(searches.at(-1)!.body).toMatchObject({ q: 'Zara' });
        for (const r of requests) expect(r.url).not.toMatch(/[?&]q=/);
        expect(requests.some((r) => r.url.includes('Zara'))).toBe(false);
        fireEvent.change(screen.getByLabelText(/^Question/), { target: { value: 'Q' } });
        fireEvent.change(screen.getByLabelText(/^What it is for/), { target: { value: 'P' } });
        fireEvent.submit(document.getElementById('new-brief-form')!);
        await waitFor(() => expect(requests.some((r) => r.method === 'POST' && r.url.endsWith('/briefs'))).toBe(true));
        expect(requests.find((r) => r.method === 'POST' && r.url.endsWith('/briefs'))!.body).toMatchObject({ scopeElementIds: ['e140'] });
    });

    it('a scope search with more matches than it shows says so, never a silent cut', async () => {
        const many = Array.from({ length: 51 }, (_, i) => ({ id: `z${i + 1}`, name: `Zed ${String(i + 1).padStart(2, '0')}`, kind: 'CHARACTER' as const }));
        // The first search finds more than a page; a narrower one, by then, finds three.
        let asked = 0;
        const { requests } = mockFetch({
            [`POST /api/w/${SLUG}/books/${BOOK.id}/elements/page`]: () => ({ json: (asked += 1) === 1 ? { elements: many, nextCursor: 'more' } : { elements: many.slice(0, 3), nextCursor: null } }),
        });
        renderPage({ briefs: [], initialReview: null });
        const user = userEvent.setup();
        await user.click(screen.getByRole('combobox', { name: 'Choose entries' }));
        await user.type(screen.getByPlaceholderText('Search entries…'), 'Zed');
        expect(await screen.findByText('More entries match than the first 50 shown. Keep typing to narrow the list.')).toBeInTheDocument();
        // One past the page was asked for, and only the page is offered.
        expect(requests.at(-1)!.body).toMatchObject({ q: 'Zed', take: 51 });
        await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(50));
        expect(screen.queryByRole('option', { name: /Zed 51/ })).toBeNull();
        // A search that is not cut says nothing of the kind.
        await user.type(screen.getByPlaceholderText('Search entries…'), ' 0');
        await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(3));
        expect(requests.at(-1)!.body).toMatchObject({ q: 'Zed 0' });
        expect(screen.queryByText(/More entries match/)).toBeNull();
    });

    it('with nothing typed, the scope picker says when the book holds more entries than its first page, and only then', async () => {
        const first = Array.from({ length: 100 }, (_, i) => ({ id: `p${i + 1}`, name: `Entry ${String(i + 1).padStart(3, '0')}`, kind: 'CHARACTER' as const }));
        mockFetch({ [`POST /api/w/${SLUG}/books/${BOOK.id}/elements/page`]: { json: { elements: [first[0]], nextCursor: null } } });
        const { unmount } = renderPage({ briefs: [], initialReview: null, elements: first, elementsTruncated: true });
        const user = userEvent.setup();
        await user.click(screen.getByRole('combobox', { name: 'Choose entries' }));
        expect(await screen.findByText('The book holds more entries than the first 100 shown. Type to search them all.')).toBeInTheDocument();
        // Typing searches every entry on the server; that answer is not cut, so the first page's notice goes.
        await user.type(screen.getByPlaceholderText('Search entries…'), 'Entry 001');
        await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
        expect(screen.queryByText(/The book holds more entries/)).toBeNull();
        unmount();
        // A book whose entries all fit says nothing of the kind.
        renderPage({ briefs: [], initialReview: null, elements: first.slice(0, 3) });
        await user.click(screen.getByRole('combobox', { name: 'Choose entries' }));
        expect(await screen.findByRole('option', { name: /Entry 001/ })).toBeInTheDocument();
        expect(screen.queryByText(/The book holds more entries/)).toBeNull();
    });

    it('the scope picker stops at the twelve entries a brief may name, and says so (A-37)', async () => {
        mockFetch({});
        const many = Array.from({ length: 13 }, (_, i) => ({ id: `e${i + 1}`, name: `Entry ${String(i + 1).padStart(2, '0')}`, kind: 'CHARACTER' as const }));
        renderPage({ briefs: [], initialReview: null, elements: many });
        expect(screen.getByText(/Choose up to 12/)).toBeInTheDocument();
        const user = userEvent.setup();
        await user.click(screen.getByRole('combobox', { name: 'Choose entries' }));
        for (const e of many.slice(0, 12)) await user.click(await screen.findByRole('option', { name: new RegExp(e.name) }));
        expect(await screen.findByRole('option', { name: /Entry 13/ })).toHaveAttribute('aria-disabled', 'true');
    });

    it('words a refusal from its reason: a brief that repeats the book', async () => {
        mockFetch({ [`POST ${API}/briefs`]: { status: 400, json: { error: { code: 'VALIDATION_ERROR', message: 'x', details: { reason: 'BRIEF_QUOTES_BIBLE' } } } } });
        renderPage({ briefs: [], initialReview: null });
        fireEvent.change(screen.getByLabelText(/^Question/), { target: { value: 'q' } });
        fireEvent.change(screen.getByLabelText(/^What it is for/), { target: { value: 'p' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save brief' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('Queries never carry your book’s text');
    });

    it('a book past the index’s bound is worded as such, never as a quotation to rephrase: saving a brief, running one, and a run refused at its start', async () => {
        const incomplete = { status: 400, json: { error: { code: 'VALIDATION_ERROR', message: 'x', details: { reason: 'BRIEF_QUOTES_BIBLE', part: 'question', check: 'INDEX_INCOMPLETE' } } } };
        mockFetch({ [`POST ${API}/briefs`]: incomplete, [`POST ${API}/briefs/b1/runs`]: incomplete });
        const { unmount } = renderPage({ briefs: [brief({ latestRun: null, status: 'READY' })], initialReview: null });
        fireEvent.change(screen.getByLabelText(/^Question/), { target: { value: 'q' } });
        fireEvent.change(screen.getByLabelText(/^What it is for/), { target: { value: 'p' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save brief' }));
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('Your book holds more text than a brief can be checked against');
        expect(alert).not.toHaveTextContent(/rephrase it in your own words/i);
        // Running the brief is refused the same way (a toast beside the form's alert).
        fireEvent.click(screen.getByRole('button', { name: 'Run research' }));
        await waitFor(() => expect(screen.getAllByText(/no brief can be saved or run for it/)).toHaveLength(2));
        expect(screen.queryByText(/Rephrase it in your own words/)).toBeNull();
        unmount();
        // A run refused at its start for the same reason (its check's code rides on the run as `errorCode`).
        renderPage({ briefs: [brief({ status: 'REFUSED', latestRun: run({ status: 'REFUSED', outcome: 'BRIEF_QUOTES_BIBLE', metrics: { ...run().metrics, searches: 0, fetches: 0, sourcesRead: 0, findingsKept: 0, proposalsKept: 0, egressListed: 0, errorCode: 'INDEX_INCOMPLETE' } }) })], initialReview: null });
        expect(screen.getByTestId('run-outcome')).toHaveTextContent('Your book holds more text than a brief can be checked against, so nothing was sent');
        expect(screen.getByTestId('run-outcome')).not.toHaveTextContent(/Rephrase it in your own words/);
    });

    it('a run refused because its brief quotes the book still asks for a rephrasing', () => {
        mockFetch({});
        renderPage({ briefs: [brief({ status: 'REFUSED', latestRun: run({ status: 'REFUSED', outcome: 'BRIEF_QUOTES_BIBLE', metrics: { ...run().metrics, errorCode: 'QUOTES_BOOK_TEXT' } }) })], initialReview: null });
        expect(screen.getByTestId('run-outcome')).toHaveTextContent('The brief repeats text from your book, so it was not sent. Rephrase it in your own words.');
    });

    function attachFile(file: File) {
        const input = screen.getByTestId('attach-input-b1') as HTMLInputElement;
        Object.defineProperty(input, 'files', { configurable: true, value: [file] });
        fireEvent.change(input);
    }

    it('attaches a file with its name in a header, percent-encoded, and never in the URL (a file name is author text)', async () => {
        const name = 'Mira poisons the king.docx';
        const { fn } = mockFetch({
            [`POST ${API}/briefs/b1/sources`]: { status: 201, json: { source: { id: 's2', filename: name, byteLength: 1, truncated: false } } },
            [`GET ${API}/briefs`]: { json: { briefs: [brief()], truncated: false } },
        });
        renderPage({ briefs: [brief({ latestRun: null, status: 'READY' })], initialReview: null });
        attachFile(new File(['x'], name, { type: '' }));
        expect(await screen.findByText(`${name} attached.`)).toBeInTheDocument();
        const [url, init] = fn.mock.calls.find(([, i]) => i?.method === 'POST') as [string, RequestInit];
        expect(url).toBe(`${API}/briefs/b1/sources`);
        expect(url).not.toContain('Mira');
        const headers = init.headers as Record<string, string>;
        expect(headers['x-source-filename']).toBe('Mira%20poisons%20the%20king.docx');
        expect(headers['content-type']).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    });

    it('a file past the upload bound is worded as a file; any other too-large request is not', async () => {
        const tooLarge = { status: 413, json: { error: { code: 'PAYLOAD_TOO_LARGE', message: 'x', details: { reason: 'BODY_TOO_LARGE', maxBytes: 2 * 1024 * 1024 } } } };
        mockFetch({ [`POST ${API}/briefs/b1/sources`]: tooLarge, [`POST ${API}/briefs`]: tooLarge });
        renderPage({ briefs: [brief({ latestRun: null, status: 'READY' })], initialReview: null });
        attachFile(new File(['x'], 'big.pdf', { type: 'application/pdf' }));
        expect(await screen.findByText('That file is larger than 20 MB.')).toBeInTheDocument();
        // A brief is JSON, refused at its own bound: no file and no 20 MB in its sentence.
        fireEvent.change(screen.getByLabelText(/^Question/), { target: { value: 'q' } });
        fireEvent.change(screen.getByLabelText(/^What it is for/), { target: { value: 'p' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save brief' }));
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('That is too large to send.');
        expect(alert).not.toHaveTextContent(/file|20 MB/);
    });

    it('runs a brief, and a live run shows its progress', async () => {
        const { requests } = mockFetch({ [`POST ${API}/briefs/b1/runs`]: { status: 202, json: { runId: 'r2' } }, [`GET ${API}/briefs`]: { json: { briefs: [brief({ status: 'QUEUED', latestRun: run({ id: 'r2', status: 'QUEUED', outcome: null }) })], truncated: false } } });
        renderPage({ briefs: [brief({ latestRun: null, status: 'READY' })], initialReview: null });
        fireEvent.click(screen.getByRole('button', { name: 'Run research' }));
        await waitFor(() => expect(requests.some((r) => r.method === 'POST' && r.url.endsWith('/briefs/b1/runs'))).toBe(true));
        expect(await screen.findByTestId('run-progress')).toHaveTextContent('Waiting for a worker');
    });

    it('zero is never complete: a run that kept nothing says why', () => {
        mockFetch({});
        renderPage({ briefs: [brief({ latestRun: run({ outcome: 'NO_SOURCES', metrics: { ...run().metrics, findingsKept: 0, proposalsKept: 0, egressListed: 0 } }) })], initialReview: null });
        expect(screen.getByTestId('run-outcome')).toHaveTextContent('Nothing was found to read');
        expect(screen.queryByRole('button', { name: 'Show results' })).toBeNull();
    });

    it('7.H-a: a run the model DECLINED says so plainly, not that the provider failed', () => {
        mockFetch({});
        renderPage({ briefs: [brief({ latestRun: run({ outcome: 'PROVIDER_FAILURE', status: 'FAILED', metrics: { ...run().metrics, findingsKept: 0, proposalsKept: 0, errorCode: 'MODEL_REFUSED' } }) })], initialReview: null });
        expect(screen.getByTestId('run-outcome')).toHaveTextContent('The AI declined to work with this content, so nothing was changed.');
    });

    it('accept sends the version the author reviewed', async () => {
        const { requests } = mockFetch({ [`POST ${API}/proposals/p1/accept`]: { json: { decision: { proposalId: 'p1', status: 'ACCEPTED', elementId: 'e1', versionNumber: 3 } } }, [`GET ${API}/runs/r1`]: { json: { review: REVIEW } } });
        renderPage();
        fireEvent.click(screen.getByRole('button', { name: /^Accept the change to/ }));
        await waitFor(() => expect(requests.some((r) => r.method === 'POST')).toBe(true));
        expect(requests.find((r) => r.method === 'POST')!.body).toEqual({ baseVersion: 2 });
    });

    it('lists every query and address the run sent, as text and never as a link; a refused one is marked (D15)', async () => {
        mockFetch({});
        const refused: RunReviewView = {
            ...REVIEW,
            run: run({ outcome: 'QUERY_REFUSED', status: 'FAILED', metrics: { ...run().metrics, findingsKept: 0, proposalsKept: 0, egressListed: 3, egressUnlisted: 4 } }),
            egress: {
                items: [
                    ...REVIEW.egress.items,
                    { position: 2, tool: 'web_search', text: 'javascript:alert(1) the queen’s gyrfalcons in the old mews', refusal: 'QUOTES_BOOK_TEXT' },
                ],
                unlisted: 4,
            },
            findings: [],
            fields: [],
        };
        const { container } = renderPage({ briefs: [brief({ status: 'FAILED', latestRun: refused.run })], initialReview: refused });
        const list = screen.getByTestId('run-egress');
        expect(within(list).getByText('What this run sent out')).toBeInTheDocument();
        const items = within(list).getAllByTestId('run-egress-item');
        expect(items.map((li) => li.textContent)).toEqual([
            'Search: medieval falconry manning a hawk',
            'Fetched: https://falconry.example.org/manning',
            'Search: javascript:alert(1) the queen’s gyrfalcons in the old mews Stopped the run: it repeated text from your book',
        ]);
        expect(items[2]).toHaveAttribute('data-refused', 'true');
        expect(within(list).queryAllByRole('link')).toHaveLength(0);
        expect(within(list).getByText('Not listed: 4 more sent by this run (the list keeps the first 100).')).toBeInTheDocument();
        // A run that kept nothing but sent something still opens its results.
        expect(screen.getByRole('button', { name: 'Hide results' })).toBeInTheDocument();
        expect(await axe(container)).toHaveNoViolations();
    });

    it('a reader reads everything and decides nothing', () => {
        mockFetch({});
        renderPage({ canEdit: false });
        expect(within(screen.getByTestId('run-egress')).getAllByTestId('run-egress-item')).toHaveLength(2);
        expect(screen.queryByRole('button', { name: 'Save brief' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Run again' })).toBeNull();
        expect(screen.queryByRole('button', { name: /^Accept/ })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Keep as research note' })).toBeNull();
        expect(screen.getByTestId('research-finding')).toBeInTheDocument();
    });
});

describe('the progress stream reducer', () => {
    it('applies progress, then the finished run', () => {
        const p = applyResearchEvent(INITIAL_RESEARCH_STREAM, { type: 'progress', progress: { ...EMPTY_PROGRESS, phase: 'reading', fetches: 2 } });
        expect(p.progress).toMatchObject({ phase: 'reading', fetches: 2 });
        const f = applyResearchEvent(p, { type: 'finished', run: run() });
        expect(f.finished?.outcome).toBe('OK');
        expect(applyResearchEvent(f, { type: 'refusal', reason: 'NOT_FOUND' }).refusal).toBe('NOT_FOUND');
    });
});
