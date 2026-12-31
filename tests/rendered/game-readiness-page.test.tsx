/**
 * A game's Readiness page and its milestones (12.9, D74), rendered: every stage with its items, each worded as done,
 * missing or not assessed with why (rule 6) and never a score; what is missing as links to where it is closed; the line
 * for entries of a kind this version does not know; a milestone marked through the API, "what changed since" read on
 * demand, a refusal worded from its code, and the delete offered to the owner alone, through the undo toast; axe.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { Toaster } from 'sonner';

// The wording carries counts: plurals are selected, so a count's wiring is asserted.
jest.mock('next-intl', () => jest.requireActual<typeof import('../helpers/next-intl-plural')>('../helpers/next-intl-plural').pluralNextIntl());
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/game_1/readiness',
    useSearchParams: () => new URLSearchParams(),
}));

import { GameReadinessPage } from '@/components/game/readiness/GameReadinessPage';
import { evaluateGameReadiness } from '@/lib/game/readiness/checklist';
import { noCoreFields, sliceRead, structureRead, type GameReadModel } from '@/lib/game/readiness/read-model';
import { GAME_ITEM_IDS, type GameMilestoneView, type GameReadinessView, type MilestoneChangesView } from '@/lib/game/readiness/vocabulary';
import { checkStructure } from '@/lib/game/structure/checks';
import { KeyboardShortcutProvider } from '@/lib/hooks/use-keyboard-shortcut';
import { mockFetch } from '../helpers/bible-ui';
import { ENDING, gameOf, START } from '../helpers/structure-games';

const BOOK = { id: 'game_1', title: 'The Drowned Bell' };
const API = '/api/w/ada/books/game_1/milestones';
const KINDS = { LEVEL: 'Level', MECHANIC: 'Mechanic', ENEMY: 'Enemy', ITEM: 'Item' };

function model(over: Partial<GameReadModel> = {}): GameReadModel {
    const game = gameOf([['a', 'LEVEL', START], ['b', 'LEVEL', ENDING], ['c', 'LEVEL']], [['a', 'leads_to', 'b']]);
    return {
        bookId: BOOK.id,
        premise: { elements: 1, requiredTotal: 2, requiredFilled: 2, incompleteElements: 0, incomplete: [] },
        coreLoop: noCoreFields(),
        mechanics: { elements: 2, requiredTotal: 4, requiredFilled: 3, incompleteElements: 1, incomplete: [{ id: 'el_dive', kind: 'MECHANIC', name: 'Diving', missingFields: 1 }] },
        levels: noCoreFields(),
        quests: noCoreFields(),
        assets: noCoreFields(),
        shownNames: noCoreFields(),
        levelsSet: { total: 0, linked: 0, first: [] },
        shownByAsset: { total: 0, linked: 0, first: [] },
        facts: { live: 0, contradictionsOpen: 0 },
        stale: { population: 0, standing: 0, firstStanding: [] },
        structure: structureRead(game, checkStructure(game), 10),
        slice: sliceRead(
            [{ id: 'el_vault', kind: 'LEVEL', name: 'The Vault', status: 'SETTLED' }, { id: 'el_eel', kind: 'ENEMY', name: 'The Eel', status: 'DRAFT' }, { id: 'el_flood', kind: 'ENCOUNTER', name: 'The flood', status: 'SETTLED' }, { id: 'el_quay', kind: 'SETTING', name: 'The quay', status: 'SETTLED' }],
            [{ type: 'set_in', fromElementId: 'el_vault', toElementId: 'el_quay' }, { type: 'holds', fromElementId: 'el_vault', toElementId: 'el_flood' }, { type: 'appears_in', fromElementId: 'el_eel', toElementId: 'el_flood' }, { type: 'shown_by', fromElementId: 'el_vault', toElementId: 'art' }, { type: 'shown_by', fromElementId: 'el_eel', toElementId: 'art' }],
            false,
        ),
        unknownKindEntries: 0,
        ...over,
    };
}

const milestone = (over: Partial<GameMilestoneView> = {}): GameMilestoneView => ({ id: 'm1', stage: 'SYSTEMS', title: 'First playable design', specName: '0123456789ab', createdAt: '2026-12-30T09:00:00.000Z', createdBy: 'Ada Quill', ...over });

function mount(view: GameReadinessView, more: { milestones?: GameMilestoneView[]; canEdit?: boolean; canDelete?: boolean; max?: number } = {}) {
    return render(
        <KeyboardShortcutProvider>
            <GameReadinessPage workspaceSlug="ada" book={BOOK} view={view} milestones={more.milestones ?? []} milestonesMax={more.max ?? 50} kindLabels={KINDS} canEdit={more.canEdit ?? true} canDelete={more.canDelete ?? true} />
            <Toaster />
        </KeyboardShortcutProvider>,
    );
}

const itemEl = (id: string) => screen.getAllByTestId('game-readiness-item').find((el) => el.getAttribute('data-item') === id)!;

describe('the checklist', () => {
    it('shows five stages and every item, each done, missing or not assessed with why, and no score', async () => {
        mockFetch({});
        const { container } = mount(evaluateGameReadiness(model()));
        expect(screen.getAllByTestId('game-readiness-stage').map((s) => s.getAttribute('data-stage'))).toEqual(['CONCEPT', 'SYSTEMS', 'CONTENT', 'PRODUCTION', 'VERTICAL_SLICE']);
        expect(screen.getAllByTestId('game-readiness-item').map((i) => i.getAttribute('data-item'))).toEqual([...GAME_ITEM_IDS]);
        expect(screen.getAllByTestId('game-readiness-counts')[0]).toHaveTextContent('1 done · 0 missing · 1 not assessed');

        const premise = itemEl('concept.premise');
        expect([premise.getAttribute('data-status'), premise.textContent]).toEqual(['DONE', expect.stringContaining('2 of 2')]);
        // Over nothing: said in words, never as done.
        const loop = itemEl('concept.core_loop');
        expect(loop).toHaveAttribute('data-status', 'NOT_ASSESSED');
        expect(loop).toHaveTextContent('Not assessed');
        expect(loop).toHaveTextContent('There is no core loop entry yet.');
        // What is missing is named, and each name leads to where it is closed.
        const mechanics = itemEl('systems.mechanics');
        expect(within(mechanics).getByRole('link', { name: 'Diving (Mechanic): 1 core field empty' })).toHaveAttribute('href', '/w/ada/books/game_1/elements/el_dive');
        const slice = itemEl('slice.one_level');
        expect(slice).toHaveTextContent('Nearest to done: The Vault');
        expect(within(slice).getByRole('link', { name: 'The Eel (Enemy): not settled' })).toHaveAttribute('href', '/w/ada/books/game_1/elements/el_eel');
        // A certain finding of the structure checks, by its own title, with how many.
        const structure = itemEl('slice.structure');
        expect(structure).toHaveAttribute('data-status', 'MISSING');
        expect(within(structure).getByRole('link', { name: /^Nothing leads here: 1$/ })).toHaveAttribute('href', '/w/ada/books/game_1/structure');

        // No share of the whole anywhere: the one place the word is used says there is none.
        expect(container.textContent).not.toMatch(/%|percent|\bscore\b/i);
        expect(screen.queryByTestId('unknown-kinds')).toBeNull();
        expect(await axe(container)).toHaveNoViolations();
    });

    it('says how many entries of a kind it does not know were left out, and what a cut read cannot say', () => {
        mockFetch({});
        const game = gameOf([['a', 'LEVEL', START]], [], { cut: true });
        mount(evaluateGameReadiness(model({ unknownKindEntries: 3, structure: structureRead(game, checkStructure(game), 10) })));
        expect(screen.getByTestId('unknown-kinds')).toHaveTextContent('3');
        expect(itemEl('slice.structure')).toHaveTextContent('The structure checks did not read everything');
        expect(itemEl('slice.structure')).toHaveAttribute('data-status', 'NOT_ASSESSED');
    });
});

describe('milestones', () => {
    it('marks one through the API and lists it first; a refusal is worded from its code', async () => {
        const made = milestone({ id: 'm2', title: 'Slice one', stage: 'VERTICAL_SLICE' });
        const { requests } = mockFetch({ [`POST ${API}`]: { status: 201, json: { milestone: made } } });
        mount(evaluateGameReadiness(model()), { milestones: [milestone()] });
        expect(screen.getAllByTestId('milestone')).toHaveLength(1);
        expect(screen.getByTestId('milestone')).toHaveTextContent('Systems · marked on 30 Dec 2026 by Ada Quill · Spec 0123456789ab');

        // An empty title sends nothing.
        fireEvent.click(document.getElementById('milestone-mark')!);
        expect(requests).toEqual([]);
        fireEvent.click(screen.getByRole('radio', { name: 'Vertical slice' }));
        fireEvent.change(document.getElementById('milestone-title')!, { target: { value: 'Slice one' } });
        fireEvent.click(document.getElementById('milestone-mark')!);
        await waitFor(() => expect(screen.getAllByTestId('milestone')).toHaveLength(2));
        expect(requests).toEqual([{ method: 'POST', url: API, body: { stage: 'VERTICAL_SLICE', title: 'Slice one' } }]);
        expect(screen.getAllByTestId('milestone')[0]).toHaveTextContent('Slice one');
        expect(document.getElementById('milestone-title')).toHaveValue('');

        mockFetch({ [`POST ${API}`]: { status: 409, json: { error: { code: 'CONFLICT', message: 'server words', details: { reason: 'EMPTY_GAME' } } } } });
        fireEvent.change(document.getElementById('milestone-title')!, { target: { value: 'Too early' } });
        fireEvent.click(document.getElementById('milestone-mark')!);
        expect(await screen.findByText('The game has no entries of its own yet, so there is nothing to record.')).toBeInTheDocument();
        expect(screen.queryByText('server words')).toBeNull();
        expect(screen.getAllByTestId('milestone')).toHaveLength(2);
    });

    it('reads what changed since only when asked, and says so when nothing a tool reads did', async () => {
        const changes: MilestoneChangesView = {
            milestoneId: 'm1',
            added: { total: 1, shown: [{ id: 'e9', what: 'entry', kind: 'ENEMY', name: 'The Eel', to: null }] },
            changed: { total: 3, shown: [{ id: 'e1', what: 'entry', kind: 'LEVEL', name: 'The Vault', to: null }] },
            removed: { total: 1, shown: [{ id: 'r1', what: 'link', kind: 'leads_to', name: 'The Vault', to: 'The Gallery' }] },
        };
        const { requests } = mockFetch({ [`GET ${API}/m1/changes`]: { json: changes }, [`GET ${API}/m0/changes`]: { json: { milestoneId: 'm0', added: { total: 0, shown: [] }, changed: { total: 0, shown: [] }, removed: { total: 0, shown: [] } } } });
        const { container } = mount(evaluateGameReadiness(model()), { milestones: [milestone(), milestone({ id: 'm0', title: 'Before', createdBy: null })] });
        expect(requests).toEqual([]);
        const [first, second] = screen.getAllByTestId('milestone');
        fireEvent.click(within(first!).getByRole('button', { name: 'What changed since' }));
        const read = await within(first!).findByTestId('milestone-changes');
        expect(within(read).getByTestId('milestone-added')).toHaveTextContent('Added (1)The Eel (Enemy)');
        expect(within(read).getByTestId('milestone-changed')).toHaveTextContent('Changed (3)The Vault (Level)Not listed here: 2');
        expect(within(read).getByTestId('milestone-removed')).toHaveTextContent('The Vault — leads to — The Gallery');
        fireEvent.click(within(second!).getByRole('button', { name: 'What changed since' }));
        expect(await within(second!).findByTestId('milestone-changes')).toHaveTextContent('No entry or link a tool reads has changed since this milestone.');
        expect(second).toHaveTextContent('Systems · marked on 30 Dec 2026 · Spec');
        expect(await axe(container)).toHaveNoViolations();
        // And it closes again.
        fireEvent.click(within(first!).getByRole('button', { name: 'Hide' }));
        expect(within(first!).queryByTestId('milestone-changes')).toBeNull();
    });

    it('a milestone marked under another spec format shows no spec name, and everything else of it (12.9: the freeze)', () => {
        mockFetch({});
        mount(evaluateGameReadiness(model()), { milestones: [milestone(), milestone({ id: 'm0', title: 'Before the freeze', specName: null })] });
        const [now, before] = screen.getAllByTestId('milestone');
        expect(now).toHaveTextContent('Systems · marked on 30 Dec 2026 by Ada Quill · Spec 0123456789ab');
        expect(before).toHaveTextContent('Before the freeze');
        expect(before).toHaveTextContent('Systems · marked on 30 Dec 2026 by Ada Quill');
        expect(before).not.toHaveTextContent('Spec');
        expect(within(before!).getByRole('button', { name: 'What changed since' })).toBeInTheDocument();
    });

    it('a reader marks and deletes nothing; an editor marks; the owner alone is offered the delete, which can be undone', async () => {
        mockFetch({});
        const view = evaluateGameReadiness(model());
        const reader = mount(view, { milestones: [milestone()], canEdit: false, canDelete: false });
        expect(document.getElementById('milestone-form')).toBeNull();
        expect(screen.queryByRole('button', { name: /^Delete the milestone/ })).toBeNull();
        expect(screen.getByRole('button', { name: 'What changed since' })).toBeInTheDocument();
        reader.unmount();
        const editor = mount(view, { milestones: [milestone()], canDelete: false });
        expect(document.getElementById('milestone-form')).not.toBeNull();
        expect(screen.queryByRole('button', { name: /^Delete the milestone/ })).toBeNull();
        editor.unmount();
        // A game read-only on the plan: the owner may still delete one to make room, and marks none (owner, 2026-12-30).
        const readOnly = mount(view, { milestones: [milestone()], canEdit: false, canDelete: true });
        expect(document.getElementById('milestone-form')).toBeNull();
        expect(screen.getByRole('button', { name: 'Delete the milestone First playable design' })).toBeInTheDocument();
        readOnly.unmount();

        jest.useFakeTimers();
        try {
            const { requests } = mockFetch({ [`DELETE ${API}/m1`]: { json: { deleted: true } } });
            mount(view, { milestones: [milestone()] });
            fireEvent.click(screen.getByRole('button', { name: 'Delete the milestone First playable design' }));
            expect(screen.queryByTestId('milestone')).toBeNull();
            expect(screen.getByTestId('milestones-none')).toBeInTheDocument();
            // Nothing is sent while it can still be undone.
            expect(requests).toEqual([]);
            await act(async () => void (await jest.advanceTimersByTimeAsync(6_000)));
            expect(requests).toEqual([{ method: 'DELETE', url: `${API}/m1`, body: undefined }]);
        } finally {
            jest.useRealTimers();
        }
    });

    it('at the bound says so in place of the form', () => {
        mockFetch({});
        mount(evaluateGameReadiness(model()), { milestones: [milestone()], max: 1 });
        expect(document.getElementById('milestone-form')).toBeNull();
        expect(screen.getByTestId('milestones-full')).toHaveTextContent('This game holds 1 milestones');
    });
});
