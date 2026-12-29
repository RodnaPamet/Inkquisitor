/**
 * A game in the interface (12.1, D74): the choice "A book" / "A game" only where the server says a game can be made,
 * its badge wherever a title is listed, and a game's pages without what a game does not have — no Readiness, no
 * materials, no import, no prose checks, no cover, no EPUB and no print interior — beside a book's, unchanged.
 */
import { BOOK_AREA_LABELS } from '../helpers/book-area-labels';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';

const push = jest.fn();
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push, refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books',
    useSearchParams: () => new URLSearchParams(),
}));

import { BookBoard } from '@/components/bible/BookBoard';
import { BooksList } from '@/components/bible/BooksList';
import { DeletedBooksList } from '@/components/bible/DeletedBooksList';
import { ExportsPage } from '@/components/exports/ExportsPage';
import { ManuscriptPage } from '@/components/manuscript/ManuscriptPage';
import { KeyboardShortcutProvider } from '@/lib/hooks/use-keyboard-shortcut';
import type { BookView } from '@/lib/bible/api-client';
import type { ProjectMedium } from '@/lib/bible/kinds';
import { kindSummaries } from '@/lib/bible/ui-model';
import type { ExportsPageView } from '@/lib/export/api-client';
import type { OutlineView } from '@/lib/manuscript/api-client';
import { boardOf, mockFetch, SLUG } from '../helpers/bible-ui';

const project = (medium: ProjectMedium, over: Partial<BookView> = {}): BookView => ({
    id: medium === 'GAME' ? 'game_1' : 'book_1',
    title: 'The Drowned Tower',
    medium,
    logline: null,
    penName: null,
    genre: null,
    audience: null,
    targetLength: null,
    stage: 'PLANNING',
    version: 1,
    sample: false,
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
    ...over,
});

beforeEach(() => push.mockClear());

describe('making one', () => {
    const openModal = async (canMakeGame: boolean) => {
        render(<BooksList workspaceSlug={SLUG} books={[project('BOOK')]} canEdit canMakeGame={canMakeGame} />);
        fireEvent.click(screen.getByRole('button', { name: /New book|Book/ }));
        return screen.findByRole('dialog');
    };

    it('says nothing of games where none can be made, and sends what it always sent', async () => {
        const { requests } = mockFetch({ 'POST /api/w/ada/books': { status: 201, json: { book: project('BOOK', { id: 'new_1' }) } } });
        const dialog = await openModal(false);
        expect(within(dialog).queryByRole('radio')).toBeNull();
        expect(dialog.textContent).not.toMatch(/game/i);
        fireEvent.change(document.getElementById('create-book-title')!, { target: { value: 'A novel' } });
        fireEvent.click(document.getElementById('create-book-submit')!);
        await waitFor(() => expect(push).toHaveBeenCalledWith('/w/ada/books/new_1'));
        expect(requests.filter((r) => r.method === 'POST').map((r) => r.body)).toEqual([{ title: 'A novel' }]);
    });

    it('offers a book or a game, a book first, and says it cannot be changed later', async () => {
        const { requests } = mockFetch({ 'POST /api/w/ada/books': { status: 201, json: { book: project('GAME', { id: 'new_2' }) } } });
        const dialog = await openModal(true);
        const group = within(dialog).getByRole('radiogroup', { name: 'What are you making?' });
        const [book, game] = within(group).getAllByRole('radio');
        expect(book).toBeChecked();
        expect(game).not.toBeChecked();
        expect(within(group).getByLabelText(/^A game/)).toBe(game);
        expect(within(dialog).getByText('This cannot be changed later.')).toBeInTheDocument();
        expect(group).toHaveAccessibleDescription('This cannot be changed later.');
        expect(await axe(dialog)).toHaveNoViolations();
        fireEvent.click(game);
        fireEvent.change(document.getElementById('create-book-title')!, { target: { value: 'A game' } });
        fireEvent.click(document.getElementById('create-book-submit')!);
        await waitFor(() => expect(push).toHaveBeenCalledWith('/w/ada/books/new_2'));
        expect(requests.filter((r) => r.method === 'POST').map((r) => r.body)).toEqual([{ title: 'A game', medium: 'GAME' }]);
    });

    it('a server that refuses is worded, never quoted', async () => {
        mockFetch({ 'POST /api/w/ada/books': { status: 403, json: { error: { code: 'FORBIDDEN', message: 'server words', details: { reason: 'GAME_NOT_AVAILABLE' } } } } });
        const dialog = await openModal(true);
        fireEvent.click(within(dialog).getAllByRole('radio')[1]);
        fireEvent.change(document.getElementById('create-book-title')!, { target: { value: 'A game' } });
        fireEvent.click(document.getElementById('create-book-submit')!);
        const alert = await within(dialog).findByRole('alert');
        expect(alert).toHaveTextContent(/game/i);
        expect(alert).not.toHaveTextContent('server words');
        expect(push).not.toHaveBeenCalled();
    });
});

describe('the badge', () => {
    it('is on a game in the books list and in Recently deleted, and on no book', () => {
        mockFetch({});
        const { unmount } = render(<BooksList workspaceSlug={SLUG} books={[project('BOOK'), project('GAME')]} canEdit />);
        const badges = screen.getAllByTestId('game-badge');
        expect(badges).toHaveLength(1);
        expect(badges[0]).toHaveTextContent('Game');
        expect(badges[0].closest('tr')?.querySelector('a')).toHaveAttribute('href', '/w/ada/books/game_1');
        unmount();
        const deleted = { deletedAt: '2026-12-20T10:00:00.000Z', restorableUntil: '2027-01-19T10:00:00.000Z' };
        render(
            <KeyboardShortcutProvider>
                <DeletedBooksList workspaceSlug={SLUG} books={[{ id: 'b', title: 'A novel', medium: 'BOOK', ...deleted }, { id: 'g', title: 'A game', medium: 'GAME', ...deleted }]} />
            </KeyboardShortcutProvider>,
        );
        expect(screen.getAllByTestId('game-badge')).toHaveLength(1);
    });
});

describe('a game\'s pages', () => {
    const board = (medium: ProjectMedium) => <BookBoard areaLabels={BOOK_AREA_LABELS} workspaceSlug={SLUG} book={project(medium)} kinds={kindSummaries(medium)} board={boardOf([])} canEdit />;

    it('its home shows the badge and "Script", and links to no Readiness and no materials; a book\'s home is as it was', () => {
        mockFetch({});
        const { unmount } = render(board('GAME'));
        expect(screen.getByTestId('game-badge')).toBeInTheDocument();
        expect([document.getElementById('book-readiness'), document.getElementById('book-materials')]).toEqual([null, null]);
        expect(document.getElementById('book-manuscript')).toHaveTextContent('Script');
        expect(document.getElementById('book-manuscript')).toHaveAttribute('href', '/w/ada/books/game_1/manuscript');
        unmount();
        render(board('BOOK'));
        expect(screen.queryByTestId('game-badge')).toBeNull();
        expect(document.getElementById('book-readiness')).toHaveAttribute('href', '/w/ada/books/book_1/readiness');
        expect(document.getElementById('book-materials')).toHaveAttribute('href', '/w/ada/books/book_1/materials');
        expect(document.getElementById('book-manuscript')).toHaveTextContent('Manuscript');
    });

    const OUTLINE: OutlineView = {
        manuscriptId: 'm1',
        singleDefaultPart: true,
        parts: [{ id: 'p1', title: null, wordCount: 5, chapters: [{ id: 'c1', title: 'One', wordCount: 5, scenes: [{ id: 's1', title: 'The lamp', wordCount: 5, povElementId: null }] }] }],
        totals: { parts: 1, chapters: 1, scenes: 1, words: 5, recentlyDeleted: 0 },
    };

    it('its script has no import and no prose checks, asks for none, and keeps the outline', async () => {
        const { requests } = mockFetch({});
        const page = (medium: ProjectMedium) => <ManuscriptPage workspaceSlug={SLUG} book={{ id: 'p', title: 'x', medium }} initial={OUTLINE} canEdit />;
        const { unmount } = render(page('GAME'));
        expect(screen.getByRole('heading', { level: 1, name: 'Script' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'The lamp' })).toBeInTheDocument();
        expect(document.getElementById('manuscript-add-chapter')).not.toBeNull();
        expect(document.getElementById('manuscript-import')).toBeNull();
        expect([screen.queryByTestId('chapter-recheck'), screen.queryByTestId('prose-check-settings')]).toEqual([null, null]);
        expect(requests.filter((r) => r.url.includes('prose-checks'))).toEqual([]);
        unmount();
        render(page('BOOK'));
        expect(screen.getByRole('heading', { level: 1, name: 'Manuscript' })).toBeInTheDocument();
        await waitFor(() => expect(requests.some((r) => r.url.includes('prose-checks'))).toBe(true));
        expect(document.getElementById('manuscript-import')).not.toBeNull();
        expect([screen.queryByTestId('chapter-recheck'), screen.queryByTestId('prose-check-settings')]).not.toContain(null);
    });

    it('its exports offer the bible\'s two, the script\'s two and the spec\'s two (12.4), with no cover', async () => {
        mockFetch({});
        const view = (medium: ProjectMedium): ExportsPageView => ({
            book: { id: 'p', title: 'x', medium },
            exports: [],
            truncated: false,
            cover: null,
            coverMinimums: { asOf: '2026-12-04', recommended: { width: 1600, height: 2560 } },
            unknownKindExports: 0,
            holds: { words: 5, scenes: 1, elements: 1 },
            game: medium === 'GAME' ? { specNoticeSeen: false } : null,
        });
        const kindsOffered = async (medium: ProjectMedium) => {
            const { unmount } = render(
                <KeyboardShortcutProvider>
                    <ExportsPage workspaceSlug={SLUG} book={{ id: 'p', title: 'x' }} initial={view(medium)} />
                </KeyboardShortcutProvider>,
            );
            const cover = document.getElementById('exports-cover') !== null;
            fireEvent.click(document.getElementById('exports-new')!);
            const dialog = await screen.findByRole('dialog');
            const values = within(dialog).getAllByRole('radio').map((r) => r.getAttribute('value')).filter((v) => /^(?:EPUB|PRINT_PDF|BIBLE_|MANUSCRIPT_|GAME_)/.test(v ?? ''));
            unmount();
            return { cover, values: values.sort() };
        };
        expect(await kindsOffered('GAME')).toEqual({ cover: false, values: ['BIBLE_MARKDOWN', 'BIBLE_PDF', 'GAME_SPEC_JSON', 'GAME_SPEC_MARKDOWN', 'MANUSCRIPT_DOCX', 'MANUSCRIPT_MARKDOWN'] });
        expect(await kindsOffered('BOOK')).toEqual({ cover: true, values: ['BIBLE_MARKDOWN', 'BIBLE_PDF', 'EPUB', 'MANUSCRIPT_DOCX', 'MANUSCRIPT_MARKDOWN', 'PRINT_PDF'] });
    });
});
