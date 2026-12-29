/**
 * The Exports page (Phase 6.2, D39), rendered: what each export's state says (a failure worded from its code, never
 * the server's sentence; an expired file offered for rebuild), why an EPUB is not store-ready, EPUBCheck's messages as
 * plain text, Download and Rebuild only where the row allows them, the request form sending codes only and wording a
 * refusal (an empty book, rule 6) from its reason; a viewer without `books.export` gets nothing to press; axe.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { Toaster } from 'sonner';

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/book_1/exports',
    useSearchParams: () => new URLSearchParams(),
}));

import { ExportsPage } from '@/components/exports/ExportsPage';
import { KeyboardShortcutProvider } from '@/lib/hooks/use-keyboard-shortcut';
import type { ExportsPageView, ExportView } from '@/lib/export/api-client';
import { mockFetch } from '../helpers/bible-ui';

const BOOK = { id: 'book_1', title: 'The Salt Roads', medium: 'BOOK' as const };
const API = '/api/w/ada/books/book_1/exports';

function exportOf(over: Partial<ExportView> & Pick<ExportView, 'id' | 'kind' | 'status'>): ExportView {
    return {
        options: { kind: over.kind } as ExportView['options'],
        failureReason: null,
        storeReady: false,
        storeReadyReasons: [],
        validation: null,
        fileName: null,
        sizeBytes: null,
        pages: null,
        warnings: [],
        uncoveredGlyphs: null,
        hasCover: false,
        coverGone: false,
        downloadable: false,
        rebuildable: false,
        rebuildOfId: null,
        createdAt: '2026-12-04T10:00:00.000Z',
        finishedAt: null,
        expiresAt: null,
        versionKeptUntil: over.rebuildable ? '2027-12-04T10:00:00.000Z' : null,
        versionGone: false,
        ...over,
    };
}

const READY_DOCX = exportOf({ id: 'ex_docx', kind: 'MANUSCRIPT_DOCX', status: 'READY', sizeBytes: 40_960, downloadable: true, rebuildable: true, fileName: 'the-salt-roads.docx' });
const EPUB_NOT_READY = exportOf({
    id: 'ex_epub',
    kind: 'EPUB',
    status: 'READY',
    sizeBytes: 204_800,
    downloadable: true,
    rebuildable: true,
    storeReadyReasons: ['NO_COVER', 'EPUBCHECK_FAILED'],
    validation: {
        passed: false,
        version: '5.3.0',
        counts: { fatal: 0, error: 1, warning: 0, usage: 0 },
        messages: [{ id: 'RSC-005', severity: 'ERROR', path: 'OEBPS/chapter_0.xhtml', line: 12, column: 4, text: '<b>Error while parsing</b> the file' }],
        cut: false,
    },
});
const FAILED_PDF = exportOf({ id: 'ex_pdf', kind: 'PRINT_PDF', status: 'FAILED', failureReason: 'SCAN_INFECTED' });
const EXPIRED_MD = exportOf({ id: 'ex_md', kind: 'BIBLE_MARKDOWN', status: 'EXPIRED', rebuildable: true });

function page(over: Partial<ExportsPageView> = {}): ExportsPageView {
    return {
        book: BOOK,
        exports: [READY_DOCX, EPUB_NOT_READY, FAILED_PDF, EXPIRED_MD],
        truncated: false,
        cover: null,
        coverMinimums: { asOf: '2026-12-04', recommended: { width: 1600, height: 2560 } },
        unknownKindExports: 0,
        holds: { words: 82_000, scenes: 40, elements: 12 },
        ...over,
    };
}

function mount(initial: ExportsPageView | null) {
    return render(
        <KeyboardShortcutProvider>
            <ExportsPage workspaceSlug="ada" book={BOOK} initial={initial} />
            <Toaster />
        </KeyboardShortcutProvider>,
    );
}

describe('ExportsPage', () => {
    beforeEach(() => mockFetch({ [`GET ${API}`]: { json: page() } }));

    it('words each state from its code and offers only what the row allows', async () => {
        mount(page());
        expect(within(screen.getByTestId('export-status-ex_pdf')).getByText('The virus scan flagged the built file, so it was not kept.')).toBeInTheDocument();
        expect(within(screen.getByTestId('export-status-ex_md')).getByText('Expired')).toBeInTheDocument();

        expect(document.getElementById('export-download-ex_docx')).not.toBeNull();
        expect(document.getElementById('export-rebuild-ex_docx')).not.toBeNull();
        // A failed export has no file and recorded no version; an expired one has no file but can be built again.
        expect(document.getElementById('export-download-ex_pdf')).toBeNull();
        expect(document.getElementById('export-rebuild-ex_pdf')).toBeNull();
        expect(document.getElementById('export-download-ex_md')).toBeNull();
        expect(document.getElementById('export-rebuild-ex_md')).not.toBeNull();
    });

    it('says how long each export can be rebuilt exactly, and plainly when it no longer can (owner decision 2026-12-04)', () => {
        const readyGone = exportOf({ id: 'ex_gone', kind: 'MANUSCRIPT_DOCX', status: 'READY', downloadable: true, versionGone: true });
        const expiredGone = exportOf({ id: 'ex_old', kind: 'EPUB', status: 'EXPIRED', versionGone: true });
        mount(page({ exports: [READY_DOCX, EXPIRED_MD, readyGone, expiredGone] }));

        for (const id of ['ex_docx', 'ex_md']) {
            const kept = screen.getByTestId(`export-version-kept-${id}`);
            expect(kept).toHaveTextContent(/kept until at least/);
            expect(kept).toHaveTextContent(/2027/);
        }
        const ready = within(screen.getByTestId('export-status-ex_gone'));
        expect(ready.getByText('Its version is gone: once this file is deleted it can no longer be rebuilt exactly.')).toBeInTheDocument();
        expect(screen.queryByTestId('export-version-kept-ex_gone')).toBeNull();
        expect(document.getElementById('export-rebuild-ex_gone')).toBeNull();
        const expired = within(screen.getByTestId('export-status-ex_old'));
        expect(expired.getByText('The file was deleted, and its version is gone: it can no longer be rebuilt exactly.')).toBeInTheDocument();
        expect(document.getElementById('export-rebuild-ex_old')).toBeNull();
    });

    it('says plainly when an EPUB’s cover is gone, once, and offers no rebuild of it; a rebuild that ran into it reads its reason (owner decision 2026-12-22)', () => {
        // The rows as the server answers them: a gone cover is never rebuildable, its version's year still reported.
        const kept = '2027-12-04T10:00:00.000Z';
        const expiredCap = exportOf({ id: 'ex_cover_gone', kind: 'EPUB', status: 'EXPIRED', hasCover: true, coverGone: true, versionKeptUntil: kept });
        const readyCap = exportOf({ id: 'ex_cover_ready', kind: 'EPUB', status: 'READY', downloadable: true, hasCover: true, coverGone: true, versionKeptUntil: kept });
        const expiredRetention = exportOf({ id: 'ex_cover_old', kind: 'EPUB', status: 'EXPIRED', hasCover: true, coverGone: true, versionGone: true });
        const rebuildFailed = exportOf({ id: 'ex_cover_failed', kind: 'EPUB', status: 'FAILED', failureReason: 'COVER_GONE', hasCover: true, coverGone: true, rebuildOfId: 'ex_cover_gone' });
        const withCover = exportOf({ id: 'ex_cover_kept', kind: 'EPUB', status: 'EXPIRED', rebuildable: true, hasCover: true });
        mount(page({ exports: [expiredCap, readyCap, expiredRetention, rebuildFailed, withCover] }));

        // Expired, its version standing, its cover gone (the cap): one sentence, nothing offering a rebuild or a year.
        const expired = screen.getByTestId('export-status-ex_cover_gone');
        expect(screen.getByTestId('export-cover-gone-ex_cover_gone')).toHaveTextContent(
            'The file was deleted, and the cover it was built with is no longer stored: it can no longer be rebuilt exactly. Build a new export instead.',
        );
        expect(expired).not.toHaveTextContent('Rebuild it to download again.');
        expect(expired).not.toHaveTextContent(/its version is gone/);
        expect(screen.queryByTestId('export-version-kept-ex_cover_gone')).toBeNull();
        expect(document.getElementById('export-rebuild-ex_cover_gone')).toBeNull();
        // Ready, its file still downloadable: said for when the file goes.
        expect(screen.getByTestId('export-cover-gone-ex_cover_ready')).toHaveTextContent('The cover it was built with is no longer stored: once this file is deleted it can no longer be rebuilt exactly.');
        expect(screen.queryByTestId('export-version-kept-ex_cover_ready')).toBeNull();
        expect(document.getElementById('export-download-ex_cover_ready')).not.toBeNull();
        expect(document.getElementById('export-rebuild-ex_cover_ready')).toBeNull();
        // Its version gone too (the daily retention): the version's sentence alone, never a second cause beside it.
        const old = screen.getByTestId('export-status-ex_cover_old');
        expect(within(old).getByText('The file was deleted, and its version is gone: it can no longer be rebuilt exactly.')).toBeInTheDocument();
        expect(screen.queryByTestId('export-cover-gone-ex_cover_old')).toBeNull();
        expect(old).not.toHaveTextContent(/cover/);
        // The failed rebuild says it once, by its reason (the cap's figure filled in), and offers nothing to press.
        const failed = within(screen.getByTestId('export-status-ex_cover_failed'));
        expect(failed.getByText(/The cover this EPUB was built with is no longer stored \(a book keeps its 20 newest covers/)).toBeInTheDocument();
        expect(screen.queryByTestId('export-cover-gone-ex_cover_failed')).toBeNull();
        expect(document.getElementById('export-rebuild-ex_cover_failed')).toBeNull();
        // An EPUB whose removed cover is still stored rebuilds as before.
        expect(screen.queryByTestId('export-cover-gone-ex_cover_kept')).toBeNull();
        expect(within(screen.getByTestId('export-status-ex_cover_kept')).getByText('The file was deleted after 30 days. Rebuild it to download again.')).toBeInTheDocument();
        expect(document.getElementById('export-rebuild-ex_cover_kept')).not.toBeNull();
    });

    it('names the characters no bundled font draws on a ready export, and a cap or sandbox failure by its code (6.H-b, D42)', () => {
        const glyphs = exportOf({ id: 'ex_glyphs', kind: 'EPUB', status: 'READY', downloadable: true, warnings: ['GLYPHS_NOT_COVERED'], uncoveredGlyphs: 3 });
        const memory = exportOf({ id: 'ex_mem', kind: 'PRINT_PDF', status: 'FAILED', failureReason: 'RENDER_MEMORY_LIMIT' });
        const sandbox = exportOf({ id: 'ex_sbx', kind: 'EPUB', status: 'FAILED', failureReason: 'SANDBOX_UNAVAILABLE' });
        mount(page({ exports: [glyphs, READY_DOCX, memory, sandbox] }));
        expect(screen.getByTestId('export-warning-ex_glyphs')).toHaveTextContent(/not in any font the file carries/);
        expect(screen.queryByTestId('export-warning-ex_docx')).toBeNull();
        expect(within(screen.getByTestId('export-status-ex_mem')).getByText('Laying out the print interior used more memory than an export may, so it was stopped.')).toBeInTheDocument();
        expect(within(screen.getByTestId('export-status-ex_sbx')).getByText('The exporter could not start its tools safely, so the file was not built. Tell the person who runs this installation.')).toBeInTheDocument();
    });

    it('says why an EPUB is not store-ready and shows EPUBCheck’s messages as text', async () => {
        mount(page());
        expect(screen.getByText('Not store-ready')).toBeInTheDocument();
        expect(screen.getByText('It has no cover image.')).toBeInTheDocument();
        expect(screen.getByText('EPUBCheck found errors.')).toBeInTheDocument();

        fireEvent.click(document.getElementById('export-validation-ex_epub')!);
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByText(/Did not pass EPUBCheck 5\.3\.0\./)).toBeInTheDocument();
        expect(within(dialog).getByText('ERROR RSC-005')).toBeInTheDocument();
        expect(within(dialog).getByText('OEBPS/chapter_0.xhtml:12:4')).toBeInTheDocument();
        // The sentence is rendered as text, its markup visible and never parsed.
        expect(within(dialog).getByText('<b>Error while parsing</b> the file')).toBeInTheDocument();
        expect(dialog.querySelector('b')).toBeNull();
    });

    it('requests an export with codes only, and words an empty book’s refusal from its reason', async () => {
        const { requests } = mockFetch({
            [`GET ${API}`]: { json: page() },
            [`POST ${API}`]: { status: 400, json: { error: { code: 'VALIDATION_ERROR', message: 'server words', details: { reason: 'EMPTY_MANUSCRIPT' } } } },
        });
        mount(page());
        fireEvent.click(document.getElementById('exports-new')!);
        const dialog = await screen.findByRole('dialog');
        fireEvent.click(within(dialog).getByRole('radio', { name: /^EPUB/ }));
        fireEvent.click(document.getElementById('exports-request-submit')!);

        await waitFor(() => expect(requests.some((r) => r.method === 'POST')).toBe(true));
        const sent = requests.find((r) => r.method === 'POST')!;
        expect(sent.url).toBe(API);
        expect(sent.body).toMatchObject({ kind: 'EPUB' });
        // Nothing but codes and booleans leaves the page.
        for (const value of Object.values(sent.body as Record<string, unknown>)) expect(['string', 'boolean']).toContain(typeof value);
        expect(await screen.findByText('The manuscript has no scene with words yet, so there is nothing to export.')).toBeInTheDocument();
        expect(screen.queryByText('server words')).toBeNull();
    });

    it('requests the Markdown manuscript (6.H-a, #86) with its kind alone, and names it in the list', async () => {
        const mdExport = exportOf({ id: 'ex_mmd', kind: 'MANUSCRIPT_MARKDOWN', status: 'QUEUED' });
        const { requests } = mockFetch({
            [`GET ${API}`]: { json: page({ exports: [mdExport, ...page().exports] }) },
            [`POST ${API}`]: { status: 201, json: { export: mdExport } },
        });
        mount(page({ exports: [mdExport] }));
        expect(screen.getAllByText('Manuscript (Markdown)').length).toBeGreaterThan(0);
        fireEvent.click(document.getElementById('exports-new')!);
        const dialog = await screen.findByRole('dialog');
        fireEvent.click(within(dialog).getByRole('radio', { name: /^Manuscript \(Markdown\)/ }));
        // No font, cover or trim to choose: a plain file has none.
        expect(within(dialog).queryByRole('radiogroup', { name: /font|trim/i })).toBeNull();
        fireEvent.click(document.getElementById('exports-request-submit')!);

        await waitFor(() => expect(requests.some((r) => r.method === 'POST')).toBe(true));
        expect(requests.find((r) => r.method === 'POST')!.body).toEqual({ kind: 'MANUSCRIPT_MARKDOWN' });
    });

    it('shows the empty list as empty', () => {
        mount(page({ exports: [] }));
        expect(document.getElementById('exports-empty')).toHaveTextContent('No exports yet.');
    });

    it('offers a viewer without books.export nothing to press', () => {
        mount(null);
        expect(document.getElementById('exports-not-permitted')).not.toBeNull();
        expect(document.getElementById('exports-new')).toBeNull();
        expect(screen.queryByRole('button', { name: /Download|Rebuild|Build export/ })).toBeNull();
    });

    it('has no axe violations', async () => {
        const { container } = mount(page());
        expect(await axe(container)).toHaveNoViolations();
    });
});

it('says how many exports it left out because their kind is one this version does not build (12.2)', () => {
    mockFetch({ [`GET ${API}`]: { json: page() } });
    const { unmount } = mount(page({ unknownKindExports: 2 }));
    expect(screen.getByTestId('unknown-export-kinds')).toHaveTextContent('2');
    unmount();
    mount(page());
    expect(screen.queryByTestId('unknown-export-kinds')).toBeNull();
});
