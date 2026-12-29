/**
 * The Readiness page (Phase 6.1, D38), rendered: each stage's items with their status, counts and what is missing
 * (each entry a link to where it is closed); "not assessed" worded with why (rule 6) and never as done; no score; both
 * final checklists side by side while no path is chosen, and the path chosen through the API (then read again); the
 * book details saved through the book's PATCH; a reader reads; axe. Also the Continuity page's "drop on purpose",
 * which asks for a reason before it sends anything.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { Toaster } from 'sonner';

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/book_1/readiness',
    useSearchParams: () => new URLSearchParams(),
}));

import { ContinuityPage } from '@/components/continuity/ContinuityPage';
import { ReadinessPage } from '@/components/readiness/ReadinessPage';
import { KeyboardShortcutProvider } from '@/lib/hooks/use-keyboard-shortcut';
import type { ContinuityPage as ContinuityData, ThreadView } from '@/lib/continuity/api-client';
import { evaluateReadiness } from '@/lib/readiness/checklist';
import { noMaterialsRead, type ReadinessReadModel } from '@/lib/readiness/read-model';
import type { BookReadinessView } from '@/lib/readiness/vocabulary';
import { mockFetch } from '../helpers/bible-ui';

const BOOK = { id: 'book_1', title: 'The Salt Roads', medium: 'BOOK' as const };
const API = '/api/w/ada/books/book_1';

function model(over: Partial<ReadinessReadModel> = {}): ReadinessReadModel {
    return {
        book: { id: 'book_1', hasLogline: false, genre: 'Fantasy', audience: 'Adult', path: null },
        premise: { elements: 0, requiredTotal: 0, requiredFilled: 0, incompleteElements: 0, incomplete: [] },
        outline: { elements: 2, requiredTotal: 12, requiredFilled: 9, incompleteElements: 1, incomplete: [{ id: 'el_wren', kind: 'CHARACTER', name: 'Wren', missingFields: 3 }] },
        beats: { total: 0, unplaced: 0, firstUnplaced: [] },
        facts: { live: 4, contradictionsOpen: 0 },
        scenes: [
            { id: 'sc1', position: 1, title: 'The dark lamp', hasPov: false, hasOutcome: true, words: 95_000, proseChecked: true, proseUncompared: false, proseNotes: 0, proseMore: false },
            { id: 'sc2', position: 2, title: null, hasPov: true, hasOutcome: false, words: 0, proseChecked: false, proseUncompared: false, proseNotes: 0, proseMore: false },
        ],
        words: 95_000,
        draftReading: { scenesWithText: 1, read: 0, waiting: 1, passedOver: 0, openMismatches: 0 },
        threads: { total: 0, handled: 0, unhandled: 0, firstUnhandled: [] },
        stale: { population: 0, standing: 0, firstStanding: [] },
        proseCompareCut: false,
        materials: noMaterialsRead(),
        ...over,
    };
}

function view(over: Partial<ReadinessReadModel> = {}): BookReadinessView {
    return evaluateReadiness(model(over), { logline: null, genre: 'Fantasy', audience: 'Adult', penName: null, version: 1 });
}

function mount(initial: BookReadinessView, canEdit = true) {
    return render(
        <KeyboardShortcutProvider>
            <ReadinessPage workspaceSlug="ada" book={BOOK} initial={initial} canEdit={canEdit} />
            <Toaster />
        </KeyboardShortcutProvider>,
    );
}

const itemEl = (id: string, scope?: string) => {
    const root = scope ? screen.getByTestId(scope) : document.body;
    const found = within(root)
        .getAllByTestId('readiness-item')
        .find((el) => el.getAttribute('data-item') === id);
    if (!found) throw new Error(`no item ${id}`);
    return found;
};

describe('the Readiness page', () => {
    beforeEach(() => mockFetch({}));

    it('shows each stage with its counts and each item with its status — and no score anywhere', () => {
        mount(view());
        expect(within(screen.getByTestId('readiness-stage-CONCEPT')).getByText('1 done · 1 missing · 1 not assessed')).toBeInTheDocument();
        expect(itemEl('concept.logline')).toHaveAttribute('data-status', 'MISSING');
        expect(itemEl('concept.logline')).toHaveTextContent('A logline');
        expect(itemEl('revision.prose_checks')).toHaveTextContent('Prose notes reviewed');
        expect(itemEl('concept.genre_audience')).toHaveAttribute('data-status', 'DONE');
        expect(document.body.textContent).not.toMatch(/%/);
    });

    it('words "not assessed" with why, never as done or as a zero (rule 6)', () => {
        mount(view());
        const premise = itemEl('concept.premise');
        expect(premise).toHaveAttribute('data-status', 'NOT_ASSESSED');
        expect(within(premise).getByTestId('readiness-item-status')).toHaveTextContent('Not assessed');
        expect(premise).toHaveTextContent('The book has no premise entry yet.');
        expect(within(premise).getByTestId('readiness-item-link')).toHaveAttribute('href', '/w/ada/books/book_1');
        expect(itemEl('revision.draft_mismatches')).toHaveTextContent('No scene has been read against the bible yet');
    });

    it('a scene passed over by the reading is not called "waiting": it is read again only once its text changes', () => {
        mount(view({ draftReading: { scenesWithText: 2, read: 1, waiting: 0, passedOver: 1, openMismatches: 0 } }));
        const item = itemEl('revision.draft_mismatches');
        expect(item).toHaveAttribute('data-status', 'NOT_ASSESSED');
        expect(item).toHaveTextContent('passed over until their text changes');
    });

    it('lists what is missing, each entry a link to where it is closed', () => {
        mount(view());
        const scenes = itemEl('draft.scenes_pov_outcome');
        expect(scenes).toHaveTextContent('0 of 2');
        const links = within(scenes).getAllByTestId('readiness-missing-link');
        expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
            ['Scene 1: The dark lamp — no point of view', '/w/ada/books/book_1/manuscript/scenes/sc1'],
            ['Scene 2 — no outcome on its card', '/w/ada/books/book_1/manuscript/scenes/sc2?panel=card'],
        ]);
        const fields = within(itemEl('outline.core_fields')).getByTestId('readiness-missing-link');
        expect(fields).toHaveTextContent(/^Wren — /); // the mock catalogue leaves ICU plurals unformatted; the E2E reads the real wording
        expect(fields).toHaveAttribute('href', '/w/ada/books/book_1/elements/el_wren');
        expect(within(itemEl('concept.logline')).getByTestId('readiness-missing-link')).toHaveAttribute('href', '/w/ada/books/book_1/readiness#readiness-book-details');
    });

    it('a word count against an unreviewed range says the range is unreviewed', () => {
        mount(view());
        const words = itemEl('draft.word_count');
        expect(words).toHaveTextContent('95,000 words; Adult fantasy: 90,000–120,000 · within the usual range');
        expect(within(words).getByTestId('readiness-range-unreviewed')).toHaveTextContent('Range not yet reviewed');
    });

    it('with no path chosen, shows both final checklists side by side; choosing one saves it and reads readiness again', async () => {
        const chosen = view({ book: { ...model().book, path: 'TRADITIONAL' } });
        const { requests } = mockFetch({ [`PUT ${API}/readiness/path`]: { json: { path: 'TRADITIONAL' } }, [`GET ${API}/readiness`]: { json: { readiness: chosen } } });
        mount(view());
        expect(screen.getByTestId('readiness-submission-TRADITIONAL')).toBeInTheDocument();
        expect(screen.getByTestId('readiness-submission-SELF_PUBLISHING')).toBeInTheDocument();
        expect(within(screen.getByTestId('readiness-submission-TRADITIONAL')).getAllByTestId('readiness-item').map((el) => el.getAttribute('data-item'))).toContain('submission.logline');
        expect(within(screen.getByTestId('readiness-submission-SELF_PUBLISHING')).getAllByTestId('readiness-item').map((el) => el.getAttribute('data-item'))).not.toContain('submission.logline');
        await act(async () => fireEvent.click(screen.getByRole('radio', { name: 'Traditional submission' })));
        await waitFor(() => expect(screen.queryByTestId('readiness-submission-SELF_PUBLISHING')).toBeNull());
        expect(requests.filter((r) => r.method === 'PUT')).toEqual([{ method: 'PUT', url: `${API}/readiness/path`, body: { path: 'TRADITIONAL' } }]);
        expect(screen.getByTestId('readiness-path')).toHaveTextContent('Traditional submission');
    });

    it('saves the book details through the book’s own PATCH, then reads readiness again', async () => {
        const after = evaluateReadiness(model({ book: { ...model().book, hasLogline: true } }), { logline: 'A keeper relights the lamp.', genre: 'Fantasy', audience: 'Adult', penName: null, version: 1 });
        const { requests } = mockFetch({ [`PATCH ${API}`]: { json: { book: {} } }, [`GET ${API}/readiness`]: { json: { readiness: after } } });
        mount(view());
        fireEvent.change(screen.getByLabelText('Logline'), { target: { value: 'A keeper relights the lamp.' } });
        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save details' })));
        await waitFor(() => expect(itemEl('concept.logline')).toHaveAttribute('data-status', 'DONE'));
        // Only the field the author changed, with the version the edit began from (#82): a field left alone is never
        // sent back over a change made elsewhere, and a newer version is refused.
        expect(requests.filter((r) => r.method === 'PATCH')).toEqual([{ method: 'PATCH', url: API, body: { logline: 'A keeper relights the lamp.', baseVersion: 1 } }]);
    });

    it('a cleared field is sent as null; a save that changes nothing sends nothing (an empty PATCH is refused)', async () => {
        const { requests } = mockFetch({ [`PATCH ${API}`]: { json: { book: {} } }, [`GET ${API}/readiness`]: { json: { readiness: view() } } });
        mount(view());
        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save details' })));
        expect(requests.filter((r) => r.method === 'PATCH')).toEqual([]);
        fireEvent.change(screen.getByLabelText('Audience'), { target: { value: '  ' } });
        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save details' })));
        await waitFor(() => expect(requests.filter((r) => r.method === 'PATCH')).toEqual([{ method: 'PATCH', url: API, body: { audience: null, baseVersion: 1 } }]));
    });

    it('the pen name (6.2) is a detail of its own: saved alone, and cleared as null', async () => {
        const { requests } = mockFetch({ [`PATCH ${API}`]: { json: { book: {} } }, [`GET ${API}/readiness`]: { json: { readiness: view() } } });
        mount(view());
        fireEvent.change(screen.getByLabelText('Author name as published'), { target: { value: 'Mary Shelley' } });
        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save details' })));
        await waitFor(() => expect(requests.filter((r) => r.method === 'PATCH')).toEqual([{ method: 'PATCH', url: API, body: { penName: 'Mary Shelley', baseVersion: 1 } }]));
    });

    it('a save refused VERSION_CONFLICT (#82) holds the edits and asks; "keep my edits" re-bases, never retries unasked', async () => {
        let calls = 0;
        const { requests } = mockFetch({
            [`PATCH ${API}`]: () => (++calls === 1 ? { status: 409, json: { error: { code: 'CONFLICT', message: 'x', details: { reason: 'VERSION_CONFLICT', currentVersion: 4, baseVersion: 1 } } } } : { json: { book: {} } }),
            [`GET ${API}/readiness`]: { json: { readiness: view() } },
        });
        mount(view());
        fireEvent.change(screen.getByLabelText('Genre'), { target: { value: 'Gothic' } });
        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save details' })));
        const notice = await screen.findByTestId('readiness-details-conflict');
        expect(notice).toHaveTextContent('saved by someone else');
        // Held: the edit stays in the box, nothing more is sent, and saving is closed until the author chooses.
        expect(screen.getByLabelText('Genre')).toHaveValue('Gothic');
        expect(screen.getByRole('button', { name: 'Save details' })).toBeDisabled();
        expect(requests.filter((r) => r.method === 'PATCH')).toHaveLength(1);
        await act(async () => fireEvent.click(within(notice).getByRole('button', { name: 'Keep my edits' })));
        expect(requests.filter((r) => r.method === 'PATCH')).toHaveLength(1);
        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save details' })));
        await waitFor(() => expect(requests.filter((r) => r.method === 'PATCH')).toHaveLength(2));
        expect(requests.filter((r) => r.method === 'PATCH')[1].body).toEqual({ genre: 'Gothic', baseVersion: 4 });
    });

    it('"reload" after a conflict drops the edits and reads the book again', async () => {
        const after = evaluateReadiness(model(), { logline: null, genre: 'Horror', audience: 'Adult', penName: null, version: 4 });
        const { requests } = mockFetch({
            [`PATCH ${API}`]: { status: 409, json: { error: { code: 'CONFLICT', message: 'x', details: { reason: 'VERSION_CONFLICT', currentVersion: 4, baseVersion: 1 } } } },
            [`GET ${API}/readiness`]: { json: { readiness: after } },
        });
        mount(view());
        fireEvent.change(screen.getByLabelText('Genre'), { target: { value: 'Gothic' } });
        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save details' })));
        await act(async () => fireEvent.click(within(await screen.findByTestId('readiness-details-conflict')).getByRole('button', { name: 'Reload' })));
        await waitFor(() => expect(screen.getByLabelText('Genre')).toHaveValue('Horror'));
        expect(screen.queryByTestId('readiness-details-conflict')).toBeNull();
        expect(requests.filter((r) => r.method === 'PATCH')).toHaveLength(1);
    });

    it('a reader reads: no path control and no form, the details as text', () => {
        mount(evaluateReadiness(model(), { logline: null, genre: 'Fantasy', audience: 'Adult', penName: 'Mary Shelley', version: 1 }), false);
        expect(screen.queryByRole('radiogroup')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Save details' })).toBeNull();
        expect(screen.getByText('Fantasy')).toBeInTheDocument();
        expect(screen.getByText('Mary Shelley')).toBeInTheDocument();
    });

    it('has no axe violations', async () => {
        const { container } = mount(view());
        expect(await axe(container)).toHaveNoViolations();
    });
});

describe('dropping a promise on purpose (the Continuity page)', () => {
    const promise: ThreadView = { id: 't1', kind: 'PROMISE', title: 'The second lamp', note: null, state: 'OPEN', dropReason: null, subjectElementId: null, subjectName: null, version: 3, updatedAt: '2026-12-04T10:00:00.000Z', plantedIn: [], paidIn: [], unpaidSetup: false };
    const page = (threads: ThreadView[]): ContinuityData => ({
        assessed: true,
        liveFacts: 2,
        unknownKindEntries: 0,
        contradictions: { items: [], pending: 0, truncated: false },
        noLongerStated: { items: [], pending: 0, truncated: false },
        threads: { items: threads, truncated: false, linksCut: false },
        threadProposals: { items: [], pending: 0, truncated: false },
        decideLater: { items: [], truncated: false },
        stale: { items: [], truncated: false },
        nightly: { lastRunAt: null, outcome: null, subjectsCovered: 0, subjectsRemaining: 0, factsRead: 0, coveredThrough: null, passUnderWay: false, factsCut: false, factsCutRead: 0, draftFactsCut: false, ruleGroupCut: 0, draftSubjectFactsCut: 0, parkedSubjects: 0, passedOverOutstanding: 0, passedOverCut: false, newFactsUnchecked: 0, complete: false },
        backfill: { total: 0, read: 0, notRead: 0, waiting: 0 },
        draft: {
            reading: { scenesWithText: 0, scenesRead: 0, scenesWaiting: 0, scenesPassedOver: 0, lastRunAt: null, lastOutcome: null },
            mismatches: { items: [], open: 0, truncated: false },
            linkProposals: { items: [], pending: 0, truncated: false },
            recentlyResolved: { items: [], days: 30, truncated: false },
        },
        settings: { deepReadsDraft: false },
        selection: { checkedAt: null, subjects: [], truncated: false, dismissed: 0 },
    });
    const mountContinuity = (threads: ThreadView[]) =>
        render(
            <KeyboardShortcutProvider>
                <ContinuityPage workspaceSlug="ada" book={BOOK} initial={page(threads)} canEdit />
                <Toaster />
            </KeyboardShortcutProvider>,
        );

    it('asks why before it sends anything, refuses an empty reason, then sends the state and the reason', async () => {
        const dropped = { ...promise, state: 'DROPPED', dropReason: 'Cut with the subplot.', version: 4 };
        const { requests } = mockFetch({ [`PATCH ${API}/threads/t1`]: { json: { thread: dropped } }, [`GET ${API}/continuity`]: { json: page([dropped]) } });
        mountContinuity([promise]);
        await act(async () => fireEvent.click(screen.getByTestId('thread-state-DROPPED')));
        const dialog = await screen.findByRole('dialog');
        await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Drop it' })));
        expect(within(dialog).getByText('Say why it is dropped.')).toBeInTheDocument();
        expect(requests.filter((r) => r.method === 'PATCH')).toEqual([]);
        fireEvent.change(within(dialog).getByLabelText(/Why it is dropped/), { target: { value: 'Cut with the subplot.' } });
        await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Drop it' })));
        await waitFor(() => expect(screen.getByTestId('thread-drop-reason')).toHaveTextContent('Dropped on purpose: Cut with the subplot.'));
        expect(requests.find((r) => r.method === 'PATCH')).toEqual({ method: 'PATCH', url: `${API}/threads/t1`, body: { baseVersion: 3, state: 'DROPPED', dropReason: 'Cut with the subplot.' } });
    });

    it('a thread dropped with no reason says so and offers "Say why"', () => {
        mountContinuity([{ ...promise, state: 'DROPPED' }]);
        expect(screen.getByTestId('thread-drop-reason')).toHaveTextContent('Dropped, with no reason given yet.');
        expect(screen.getByTestId('thread-drop-why')).toHaveTextContent('Say why');
    });
});
