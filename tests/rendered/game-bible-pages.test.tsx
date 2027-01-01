/**
 * A game's bible in the interface (12.4, D74): the board in two groups, "The game" and "The story", where an empty game
 * kind says what it is for; an entry and a link of a game's own kinds offer an interview (12.5); the interrogation page
 * says the stress test and the gap hunt are not for games yet, and the research picker offers the story's entries only.
 * A book's pages beside each are what they were.
 */
import { BOOK_AREA_LABELS } from '../helpers/book-area-labels';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/book_1',
    useSearchParams: () => new URLSearchParams(),
}));

import { BookBoard } from '@/components/bible/BookBoard';
import { ElementPage } from '@/components/bible/ElementPage';
import { RelationSheet } from '@/components/bible/RelationSheet';
import { InterrogatePage } from '@/components/interrogation/InterrogatePage';
import { ResearchPage } from '@/components/research/ResearchPage';
import type { BookView, RelationView } from '@/lib/bible/api-client';
import { BOOK_KINDS, kindsForMedium, SHIPPED_GAME_KINDS, type BibleKind, type ProjectMedium } from '@/lib/bible/kinds';
import { getTemplate, relationFieldDefs } from '@/lib/bible/templates';
import { kindSummaries, relationOptionsFor } from '@/lib/bible/ui-model';
import { KeyboardShortcutProvider } from '@/lib/hooks/use-keyboard-shortcut';
import type { GapHuntPage, StressTestPage } from '@/lib/interrogation/api-client';
import { API, BOOK, elementView, KIND_LABELS, mockFetch, pageProps, SLUG } from '../helpers/bible-ui';
import { fullLayout, LEVEL } from '../helpers/level-layouts';

const project = (medium: ProjectMedium): BookView => ({
    ...BOOK,
    medium,
    logline: null,
    penName: null,
    genre: null,
    audience: null,
    targetLength: null,
    stage: 'PLANNING',
    version: 1,
    sample: false,
    createdAt: '2026-12-29T10:00:00.000Z',
    updatedAt: '2026-12-29T10:00:00.000Z',
});

beforeEach(() => mockFetch({}));

describe('the board', () => {
    const board = (medium: ProjectMedium, held: Partial<Record<BibleKind, number>> = {}) => (
        <BookBoard
            areaLabels={BOOK_AREA_LABELS}
            workspaceSlug={SLUG}
            book={project(medium)}
            kinds={kindSummaries(medium)}
            board={kindsForMedium(medium).map((kind) => ({ kind, entryCount: held[kind] ?? 0, filledFieldCount: 0, entries: [], nextCursor: null }))}
            canEdit
        />
    );
    const kindsIn = (el: HTMLElement) => [...el.querySelectorAll('[data-kind]')].map((c) => c.getAttribute('data-kind'));

    it('a game’s is two groups, each kind in its order, a card’s heading below its group’s', async () => {
        const { container } = render(board('GAME'));
        expect(kindsIn(screen.getByRole('region', { name: 'The game' }))).toEqual([...SHIPPED_GAME_KINDS]);
        expect(kindsIn(screen.getByRole('region', { name: 'The story' }))).toEqual([...BOOK_KINDS]);
        expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(expect.arrayContaining(['The game', 'The story']));
        expect(screen.getByRole('heading', { level: 3, name: 'Core loop' })).toBeInTheDocument();
        expect(within(screen.getByRole('list', { name: 'The game' })).getAllByRole('listitem').length).toBeGreaterThanOrEqual(SHIPPED_GAME_KINDS.length);
        expect(await axe(container)).toHaveNoViolations();
    });

    it('an empty game kind says what it is for, and stops once it holds an entry; a story kind never did', () => {
        render(board('GAME', { LEVEL: 1 }));
        for (const kind of SHIPPED_GAME_KINDS) {
            if (kind === 'LEVEL') expect(screen.queryByTestId('purpose-LEVEL')).toBeNull();
            else expect(screen.getByTestId(`purpose-${kind}`)).toHaveTextContent(getTemplate(kind).description);
        }
        expect(BOOK_KINDS.filter((k) => screen.queryByTestId(`purpose-${k}`))).toEqual([]);
    });

    it('offers an interview about a story kind and a game kind with an entry (12.5), and none about an empty one; both can be added to', () => {
        render(board('GAME', { LEVEL: 2, CHARACTER: 2 }));
        expect(screen.getByTestId('grill-CHARACTER')).toBeInTheDocument();
        expect(screen.getByTestId('grill-LEVEL')).toBeInTheDocument();
        expect(screen.queryByTestId('grill-QUEST')).toBeNull();
        expect([screen.getByTestId('add-LEVEL'), screen.getByTestId('add-CHARACTER')]).toHaveLength(2);
        expect(document.getElementById('grill-book')).not.toBeNull();
    });

    it('a book’s is one list with no group and no purpose', () => {
        render(board('BOOK'));
        expect(screen.queryByText('The story')).toBeNull();
        expect(kindsIn(screen.getByRole('list', { name: 'Bible sections' }))).toEqual([...BOOK_KINDS]);
        expect(screen.getByRole('heading', { level: 2, name: 'Character' })).toBeInTheDocument();
        expect(document.querySelector('[data-testid^="purpose-"]')).toBeNull();
    });
});

describe('a game’s own entry', () => {
    it('has its fields, its links and "Enrich" (12.5: every game kind has its craft pack), as a character in the same game has', () => {
        const page = (kind: BibleKind) => <ElementPage {...pageProps({ element: elementView({ kind, name: 'The Vault' }), kindLabels: Object.fromEntries(kindSummaries('GAME').map((k) => [k.kind, k.label])) as Record<BibleKind, string>, relationOptions: relationOptionsFor(kind, 'GAME') })} />;
        const { unmount } = render(page('LEVEL'));
        expect(screen.getByText('Place in the game')).toBeInTheDocument();
        expect(screen.getByTestId('relations-panel')).toBeInTheDocument();
        expect(screen.getByTestId('enrich')).toBeInTheDocument();
        unmount();
        render(page('CHARACTER'));
        expect(screen.getByTestId('enrich')).toBeInTheDocument();
    });

    it('has a Layout tab only when the page is given one, and what was changed in it survives a look at another tab (14.3)', async () => {
        const props = pageProps({ element: elementView({ id: LEVEL, kind: 'LEVEL', name: 'The Vault' }) });
        const { unmount } = render(<ElementPage {...props} />);
        expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Fields', 'History']);
        unmount();
        const view = { levelId: LEVEL, number: 1, layout: fullLayout(), size: { width: 18, length: 12, height: 4 }, sizeUsable: true, subjects: [], names: {}, assets: [], outOfDate: false, update: null };
        mockFetch({ [`GET /api/w/${props.workspaceSlug}/books/${props.book.id}/elements/${LEVEL}/layout`]: { json: view } });
        render(<ElementPage {...props} layoutLabel="Layout" />);
        fireEvent.click(screen.getByRole('tab', { name: 'Layout' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Remove Cylinder 1' }));
        expect(screen.getByTestId('layout-badge')).toHaveTextContent('Changed, not worked out yet');
        fireEvent.click(screen.getByRole('tab', { name: 'Fields' }));
        expect(screen.getByTestId('element-details')).toBeInTheDocument();
        expect(screen.getByTestId('layout-tab')).not.toBeVisible();
        fireEvent.click(screen.getByRole('tab', { name: 'Layout' }));
        expect(screen.getByTestId('layout-badge')).toBeVisible();
        expect(screen.getByTestId('layout-badge')).toHaveTextContent('Changed, not worked out yet');
    });

    it('a game’s entry shows its address to an editor, who changes it alone, by asking; a book’s and a reader’s show none (12.9)', async () => {
        const element = elementView({ id: 'el_con', kind: 'QUEST', name: 'The Con', slug: 'con', versionNumber: 3 });
        const url = `${API}/elements/el_con`;
        const { requests } = mockFetch({
            [`PATCH ${url}`]: (_u: string, sent: unknown) => {
                const body = sent as { slug?: string; name?: string; baseVersion: number };
                return body.slug === 'nul'
                    ? { status: 409, json: { error: { code: 'CONFLICT', message: 'server words', details: { reason: 'SLUG_TAKEN' } } } }
                    : { json: { element: { ...element, slug: body.slug ?? 'the-con', name: body.name ?? element.name, versionNumber: body.baseVersion + 1 } } };
            },
        });
        const patches = (key: 'slug' | 'name', value: string) => requests.filter((r) => r.method === 'PATCH' && (r.body as Record<string, unknown> | undefined)?.[key] === value);
        const { container, unmount } = render(<ElementPage {...pageProps({ element })} showsAddress />);
        const box = screen.getByLabelText('Address');
        expect(box).toHaveValue('con');
        const change = screen.getByRole('button', { name: 'Change address' });
        // Unchanged, or not an address, nothing is sent.
        expect(change).toBeDisabled();
        fireEvent.change(box, { target: { value: 'the-' } });
        expect(screen.getByTestId('entry-address')).toHaveTextContent('An address is small letters and digits');
        expect(change).toBeDisabled();
        // Taken: worded, never quoted, and the address stands.
        fireEvent.change(box, { target: { value: 'nul' } });
        fireEvent.click(change);
        expect(await screen.findByText('Another entry of this game already has that address. Choose another.')).toBeInTheDocument();
        expect(document.body).not.toHaveTextContent('server words');
        // Saved: one save of the address alone, over the version the page holds; the next save is over the new one.
        fireEvent.change(box, { target: { value: 'the-con' } });
        fireEvent.click(change);
        await waitFor(() => expect(patches('slug', 'the-con')).toHaveLength(1));
        expect(patches('slug', 'the-con')[0].body).toEqual({ slug: 'the-con', baseVersion: 3 });
        await waitFor(() => expect(change).toBeDisabled());
        expect(box).toHaveValue('the-con');
        fireEvent.change(document.getElementById('element-name')!, { target: { value: 'The Long Con' } });
        await waitFor(() => expect(patches('name', 'The Long Con')).toHaveLength(1), { timeout: 3000 });
        expect(patches('name', 'The Long Con')[0].body).toEqual({ name: 'The Long Con', baseVersion: 4 });
        expect(await axe(container)).toHaveNoViolations();
        unmount();

        render(<ElementPage {...pageProps({ element })} />);
        expect(screen.queryByTestId('entry-address')).toBeNull();
        render(<ElementPage {...pageProps({ element, canEdit: false })} showsAddress />);
        expect(screen.queryByTestId('entry-address')).toBeNull();
    });

    it('a link of a game’s own offers a question too (12.5), and its fields are edited as ever', async () => {
        const relation = (from: BibleKind, type: string, to: BibleKind): RelationView => ({
            id: 'r1',
            type,
            label: getTemplate(from).relationTypes.find((r) => r.key === type)!.label,
            inverseLabel: 'x',
            symmetric: false,
            from: { id: 'a', name: 'One', kind: from },
            to: { id: 'b', name: 'Two', kind: to },
            note: null,
            fields: relationFieldDefs(from, type).map((field) => ({ field, value: null })),
            versionNumber: 1,
            versions: [],
        });
        const open = async (r: RelationView) => {
            mockFetch({ [`GET ${API}/relations/r1`]: { json: { relation: r } } });
            const view = render(<RelationSheet open onOpenChange={() => {}} workspaceSlug={SLUG} bookId={BOOK.id} relationId="r1" title="A link" canEdit />);
            const sheet = await screen.findByTestId('relation-sheet');
            const seen = { save: within(sheet).queryByRole('button', { name: 'Save' }) !== null, question: document.getElementById('relation-sheet-question') !== null, text: sheet.textContent ?? '' };
            view.unmount();
            return seen;
        };
        const door = await open(relation('LEVEL', 'set_in', 'SETTING'));
        expect(door).toMatchObject({ save: true, question: true });
        expect(door.text).toContain('Why it matters');
        expect(await open(relation('CHARACTER', 'loves', 'CHARACTER'))).toMatchObject({ save: true, question: true });
    });
});

describe('the interrogation page', () => {
    const page = (over: { gaps?: Partial<GapHuntPage>; stress?: Partial<StressTestPage> } = {}) => (
        <KeyboardShortcutProvider>
            <InterrogatePage
                workspaceSlug={SLUG}
                book={BOOK}
                canEdit
                stress={{ assessed: false, estimate: null, unavailable: 'NOT_FOR_GAMES_YET', tests: [], canEdit: true, ...over.stress }}
                gaps={{
                    notForGamesYet: true,
                    assessed: false,
                    hunt: { id: null, ranked: false, unrankedReason: null, candidates: [], picks: [], sessions: [], changedSince: false, elementsCut: false, costMicroUsd: 0, createdAt: null, elementNames: {} },
                    ranking: { available: false, reason: 'NOT_EVALUATED' },
                    unknownKindEntries: 0,
                    canEdit: true,
                    ...over.gaps,
                }}
            />
        </KeyboardShortcutProvider>
    );

    it('says neither is for a game yet, with no price and no button that would start one; the panel stays', async () => {
        const { container } = render(page());
        expect(screen.getByTestId('not-for-games-yet')).toHaveTextContent('Nothing is sent and nothing is charged.');
        expect(['stress-test', 'gap-hunt', 'stress-start', 'gap-rank', 'gap-refresh'].filter((id) => document.getElementById(id) !== null)).toEqual([]);
        expect(container.textContent).not.toMatch(/\$\d|[Nn]ot assessed/);
        expect(document.getElementById('interrogate-panel')).not.toBeNull();
        expect(screen.queryByText('Earlier stress tests')).toBeNull();
        expect(await axe(container)).toHaveNoViolations();
    });

    it('still lists a test the game already holds', () => {
        render(page({ stress: { tests: [{ id: 't1', status: 'STOPPED', outcome: 'NOT_EVALUATED', modelRefused: false, createdAt: '2026-12-28T10:00:00.000Z', finishedAt: null, confirmedWorstMicroUsd: 1, costMicroUsd: 0, coverage: null, weakPoints: [], sessionElementIds: [] }] } }));
        expect(within(screen.getByRole('region', { name: 'Earlier stress tests' })).getAllByTestId('stress-test')).toHaveLength(1);
    });

    it('a book’s has both', () => {
        render(page({ gaps: { notForGamesYet: false }, stress: { unavailable: null } }));
        expect(screen.queryByTestId('not-for-games-yet')).toBeNull();
        expect([document.getElementById('stress-test'), document.getElementById('gap-hunt')]).not.toContain(null);
    });
});

describe('a research brief', () => {
    it('about a game searches its story’s entries only and says so; about a book, all of them, as it did', async () => {
        const search = `POST ${API}/elements/page`;
        const typed = async (storyKindsOnly: boolean) => {
            const { requests } = mockFetch({ [search]: { json: { elements: [], nextCursor: null } } });
            const view = render(<ResearchPage workspaceSlug={SLUG} book={BOOK} briefs={[]} truncated={false} elements={[{ id: 'e1', name: 'Wren', kind: 'CHARACTER' }]} storyKindsOnly={storyKindsOnly} kindLabels={KIND_LABELS} canEdit />);
            const said = view.container.textContent?.includes('only the story\'s entries are offered here') ?? false;
            const user = userEvent.setup();
            await user.click(screen.getByRole('combobox', { name: 'Choose entries' }));
            await user.type(screen.getByPlaceholderText('Search entries…'), 'Vault');
            await waitFor(() => expect((requests.at(-1)?.body as { q?: string } | undefined)?.q).toBe('Vault'));
            view.unmount();
            return { said, kinds: (requests.at(-1)!.body as { kinds?: string[] }).kinds };
        };
        expect(await typed(true)).toEqual({ said: true, kinds: [...BOOK_KINDS] });
        expect(await typed(false)).toEqual({ said: false, kinds: undefined });
    });

    it('refused for naming a game’s own entry is worded, never quoted', async () => {
        mockFetch({ [`POST ${API}/research/briefs`]: { status: 409, json: { error: { code: 'CONFLICT', message: 'server words', details: { reason: 'NOT_FOR_GAMES_YET', kind: 'LEVEL' } } } } });
        render(<ResearchPage workspaceSlug={SLUG} book={BOOK} briefs={[]} truncated={false} elements={[]} storyKindsOnly kindLabels={KIND_LABELS} canEdit />);
        const user = userEvent.setup();
        await user.type(screen.getByLabelText(/^Question/), 'How were bells cast?');
        await user.type(screen.getByLabelText(/^What it is for/), 'The tower.');
        await user.click(screen.getByRole('button', { name: 'Save brief' }));
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('one of the game\'s own entries');
        expect(alert).not.toHaveTextContent('server words');
    });
});
