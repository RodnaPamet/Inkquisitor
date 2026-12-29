/**
 * The Interrogate page (Phase 4.3, D29; 7.1; 7.H-a), rendered (issue #124): what each state of the stress test and the
 * gap hunt says to the author — "not assessed" over an empty book (rule 6), the coverage and the "at most" shown before
 * anything is sent, the confirmation and the one POST it sends, a changed estimate re-quoted, a refusal worded from its
 * reason (the plan's included), a running test, a finished one's weak points as questions with what they rest on, a
 * stop worded from its code, a test the model DECLINED worded plainly (7.H-a), gaps ranked and unranked (the model's
 * MODEL_REFUSED view among them), the plan gates on the stress test and the panel, and a reader who reads and presses
 * nothing; axe.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { Toaster } from 'sonner';

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/book_1/interrogate',
    useSearchParams: () => new URLSearchParams(),
}));

import { InterrogatePage } from '@/components/interrogation/InterrogatePage';
import { KeyboardShortcutProvider } from '@/lib/hooks/use-keyboard-shortcut';
import type { GapHuntPage, GapHuntView, StressTestPage, StressTestView } from '@/lib/interrogation/api-client';
import type { PlanAccess } from '@/lib/billing/view';
import type { StressCoverage } from '@/lib/stress-test/input';
import type { GapCandidate } from '@/lib/gap-hunt/vocabulary';
import { mockFetch } from '../helpers/bible-ui';
import { setupRoutes } from '../helpers/interview-ui';

const BOOK = { id: 'book_1', title: 'The Salt Roads' };
const STRESS_API = '/api/w/ada/books/book_1/stress-tests';
const GAPS_API = '/api/w/ada/books/book_1/gap-hunts';
const MODEL_REFUSED = 'The AI declined to work with this content, so nothing was changed. What you wrote is kept; you can reword it and try again.';

const COVERAGE: StressCoverage = {
    elements: { shown: 12, total: 12 },
    facts: { shown: 40, total: 55 },
    threads: { shown: 3, total: 3 },
    passages: { shown: 6, total: 20 },
    budgetChars: 60_000,
    cut: true,
};

function testOf(over: Partial<StressTestView> & Pick<StressTestView, 'id' | 'status'>): StressTestView {
    return {
        outcome: null,
        modelRefused: false,
        createdAt: '2026-12-01T10:00:00.000Z',
        finishedAt: null,
        confirmedWorstMicroUsd: 400_000,
        costMicroUsd: 0,
        coverage: null,
        weakPoints: [],
        sessionElementIds: [],
        ...over,
    };
}

function stressPage(over: Partial<StressTestPage> = {}): StressTestPage {
    return { assessed: true, estimate: { worstMicroUsd: 400_000, coverage: COVERAGE, overBudget: false }, unavailable: null, tests: [], canEdit: true, ...over };
}

function candidate(n: number, over: Partial<GapCandidate> = {}): GapCandidate {
    return {
        n,
        kind: 'CHARACTER',
        kindLabel: 'Character',
        fieldKey: 'wound',
        fieldLabel: 'Wound',
        required: true,
        level: 2,
        elements: 4,
        empty: 3,
        dependents: 2,
        relations: 0,
        facts: 0,
        citations: 0,
        score: 50,
        emptyElementIds: ['e1', 'e2', 'e3'],
        ...over,
    };
}

function huntOf(over: Partial<GapHuntView> = {}): GapHuntView {
    return {
        id: 'gap_1',
        ranked: true,
        unrankedReason: null,
        candidates: [candidate(1), candidate(2, { kind: 'SETTING', kindLabel: 'Setting', fieldKey: 'rules', fieldLabel: 'Rules', elements: 1, empty: 1, dependents: 0, emptyElementIds: ['s1'] })],
        picks: [
            { n: 1, reason: 'Three of four characters carry no wound, and two other fields wait on it.', cites: [1], flags: [] },
            { n: 2, reason: null, cites: [], flags: ['POSSIBLE_INSTRUCTION'] },
        ],
        sessions: [
            { n: 1, target: { scope: 'KIND', kind: 'CHARACTER' }, depth: 3 },
            { n: 2, target: { scope: 'ELEMENT', elementId: 's1' }, depth: 2 },
        ],
        changedSince: false,
        elementsCut: false,
        costMicroUsd: 15_000,
        createdAt: '2026-12-01T11:00:00.000Z',
        elementNames: { s1: 'The Saltmarsh' },
        ...over,
    };
}

function gapPage(over: Partial<GapHuntPage> = {}): GapHuntPage {
    return { notForGamesYet: false, assessed: true, hunt: huntOf(), ranking: { available: true, worstMicroUsd: 20_000 }, unknownKindEntries: 0, canEdit: true, ...over };
}

function mount({ stress = stressPage(), gaps = gapPage(), canEdit = true, planAccess = null }: { stress?: StressTestPage; gaps?: GapHuntPage; canEdit?: boolean; planAccess?: PlanAccess | null } = {}) {
    return render(
        <KeyboardShortcutProvider>
            <InterrogatePage workspaceSlug="ada" book={BOOK} stress={stress} gaps={gaps} canEdit={canEdit} planAccess={planAccess} />
            <Toaster />
        </KeyboardShortcutProvider>,
    );
}

const stressSection = () => within(document.getElementById('stress-test') as HTMLElement);
const gapSection = () => within(document.getElementById('gap-hunt') as HTMLElement);
const refusal = (reason: string, extra: Record<string, unknown> = {}) => ({ status: 409, json: { error: { code: 'CONFLICT', message: 'server words', details: { reason, ...extra } } } });

beforeEach(() => mockFetch({}));
afterEach(() => jest.useRealTimers());

describe('the Interrogate page: an empty book (rule 6)', () => {
    it('reads "not assessed" in both sections, offers no stress test and no gaps', () => {
        mount({ stress: stressPage({ assessed: false, estimate: null }), gaps: gapPage({ assessed: false, hunt: huntOf({ candidates: [], picks: [], sessions: [] }) }) });
        expect(stressSection().getByText('Not assessed')).toBeInTheDocument();
        expect(stressSection().getByText('Add elements to the bible first: a book with nothing in it has nothing to test.')).toBeInTheDocument();
        expect(gapSection().getByText('Not assessed')).toBeInTheDocument();
        expect(gapSection().getByText('Add elements to the bible first: there is nothing to measure yet.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Stress test this book' })).toBeNull();
        expect(screen.queryByTestId('gap-hunt')).toBeNull();
    });

    it('a book with every field filled says so, never "not assessed"', () => {
        mount({ gaps: gapPage({ hunt: huntOf({ candidates: [], picks: [], sessions: [] }) }) });
        expect(gapSection().getByText('Every field of every element the book holds is filled.')).toBeInTheDocument();
        expect(gapSection().queryByText('Not assessed')).toBeNull();
    });
});

describe('the Interrogate page: starting a stress test', () => {
    it('shows what the pass reads and leaves out and its "at most" before anything is sent', () => {
        mount();
        const estimate = within(screen.getByTestId('stress-estimate'));
        expect(estimate.getByTestId('stress-coverage')).toHaveTextContent(
            'Reads 12 of 12 elements, 40 of 55 facts, 3 of 3 open threads and 6 of 20 passages. The rest was left out to keep the call within its budget.',
        );
        expect(estimate.getByText('This costs at most $0.40.')).toBeInTheDocument();
        expect(estimate.getByRole('button', { name: 'Stress test this book' })).toBeEnabled();
    });

    it('asks first, naming the cost, then sends exactly that amount once and shows the queued test', async () => {
        const queued = testOf({ id: 'st_new', status: 'QUEUED' });
        const { requests } = mockFetch({ [`POST ${STRESS_API}`]: { json: { stressTest: queued } }, [`GET ${STRESS_API}/st_new`]: { json: { stressTest: queued } } });
        mount();
        fireEvent.click(screen.getByRole('button', { name: 'Stress test this book' }));
        const dialog = await screen.findByRole('dialog');
        expect(dialog).toHaveTextContent('Stress test this book?');
        expect(dialog).toHaveTextContent('One deep pass over the book. It costs at most $0.40 and counts against your monthly AI limit.');
        expect(requests).toEqual([]);
        await act(async () => {
            fireEvent.click(within(dialog).getByRole('button', { name: 'Run for at most $0.40' }));
        });
        await waitFor(() => expect(requests.filter((r) => r.method === 'POST').map((r) => [r.url, r.body])).toEqual([[STRESS_API, { confirmWorstCaseMicroUsd: 400_000 }]]));
        const card = await screen.findByTestId('stress-test');
        expect(card).toHaveAttribute('data-status', 'QUEUED');
        expect(within(card).getByText('Queued')).toBeInTheDocument();
        expect(within(card).getByRole('status')).toHaveTextContent('Reading the book…');
        expect(await screen.findByText('Stress test started.')).toBeInTheDocument();
        // One test of a book at a time: the start is off while it runs.
        expect(screen.getByRole('button', { name: 'Stress test this book' })).toBeDisabled();
    });

    it('a cost that changed is worded and re-quoted from the server’s figure', async () => {
        mockFetch({ [`POST ${STRESS_API}`]: refusal('ESTIMATE_CHANGED', { worstCaseMicroUsd: 650_000 }) });
        mount();
        fireEvent.click(screen.getByRole('button', { name: 'Stress test this book' }));
        const dialog = await screen.findByRole('dialog');
        await act(async () => {
            fireEvent.click(within(dialog).getByRole('button', { name: 'Run for at most $0.40' }));
        });
        expect(await screen.findByText('The cost changed since it was shown. Check the new amount and confirm again.')).toBeInTheDocument();
        expect(screen.queryByText('server words')).toBeNull();
        expect(await within(screen.getByRole('dialog')).findByRole('button', { name: 'Run for at most $0.65' })).toBeInTheDocument();
        expect(within(screen.getByTestId('stress-estimate')).getByText('This costs at most $0.65.')).toBeInTheDocument();
    });

    it.each([
        ['STRESS_TEST_IN_PROGRESS', {}, 'A stress test of this book is already running.'],
        ['PLAN_FEATURE_REQUIRED', { feature: 'STRESS_TEST', plan: 'AUTHOR', unlockedBy: 'PRO' }, 'The stress test is part of the Pro plan.'],
        ['SOMETHING_NEW', {}, 'That did not work. Try again.'],
    ])('a refusal of %s is worded from its reason, never the server’s sentence', async (reason, extra, words) => {
        mockFetch({ [`POST ${STRESS_API}`]: { status: 403, json: { error: { code: 'FORBIDDEN', message: 'server words', details: { reason, ...extra } } } } });
        mount();
        fireEvent.click(screen.getByRole('button', { name: 'Stress test this book' }));
        const dialog = await screen.findByRole('dialog');
        await act(async () => {
            fireEvent.click(within(dialog).getByRole('button', { name: 'Run for at most $0.40' }));
        });
        expect(await screen.findByText(words)).toBeInTheDocument();
        expect(screen.queryByText('server words')).toBeNull();
    });

    it('a book too large for one call says so and cannot be started', () => {
        mount({ stress: stressPage({ estimate: { worstMicroUsd: 9_000_000, coverage: COVERAGE, overBudget: true } }) });
        expect(screen.getByText('This book is too large for one stress test within its budget.')).toBeInTheDocument();
        expect(screen.queryByText(/This costs at most/)).toBeNull();
        expect(screen.getByRole('button', { name: 'Stress test this book' })).toBeDisabled();
    });

    it('a deployment that cannot run it says why, worded from its code, and cannot be started', () => {
        mount({ stress: stressPage({ unavailable: 'STRESS_TEST_NOT_EVALUATED' }) });
        expect(screen.getByText('The stress test is not available in this deployment yet.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Stress test this book' })).toBeDisabled();
    });
});

describe('the Interrogate page: a stress test’s result', () => {
    const DONE = testOf({
        id: 'st_1',
        status: 'DONE',
        outcome: 'OK',
        costMicroUsd: 310_000,
        coverage: { ...COVERAGE, cut: false },
        sessionElementIds: ['e1', 'e2'],
        weakPoints: [
            {
                id: 'wp_1',
                position: 1,
                kind: 'UNMOTIVATED_TURN',
                title: 'Mara’s betrayal in the third act',
                questions: ['What does Mara gain by turning on the guild?', 'Who knew before she did it?'],
                citations: [
                    { type: 'ELEMENT', id: 'e1', label: 'Mara' },
                    { type: 'FACT', id: 'f1', label: null },
                ],
                flags: [],
            },
            {
                id: 'wp_2',
                position: 2,
                kind: 'UNPAID_PROMISE',
                title: 'The sealed letter',
                questions: ['When is the letter opened?'],
                citations: [{ type: 'THREAD', id: 't1', label: 'The sealed letter' }],
                flags: ['POSSIBLE_INSTRUCTION'],
            },
        ],
    });

    it('shows each weak point as its kind, its questions and what it rests on — never a verdict', () => {
        mount({ stress: stressPage({ tests: [DONE] }) });
        const card = within(screen.getByTestId('stress-test'));
        expect(card.getByText('Done')).toBeInTheDocument();
        expect(card.getByTestId('stress-outcome')).toHaveTextContent('Weak points found. Each is a set of questions for you.');
        expect(card.getByText('Cost $0.31 of at most $0.40.')).toBeInTheDocument();
        const [first, second] = card.getAllByTestId('weak-point');
        expect(within(first).getByText('Unmotivated turn')).toBeInTheDocument();
        expect(within(first).getByRole('heading', { name: 'Mara’s betrayal in the third act' })).toBeInTheDocument();
        expect(within(within(first).getByRole('list', { name: 'Questions' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
            'What does Mara gain by turning on the guild?',
            'Who knew before she did it?',
        ]);
        expect(within(first).getByTestId('weak-point-cites')).toHaveTextContent('Rests on: Element: Mara; Fact: (no longer in the book)');
        expect(within(first).queryByText(/Possible instruction/)).toBeNull();
        expect(within(second).getByText('Promise never paid')).toBeInTheDocument();
        expect(within(second).getByText('Possible instruction: this text addresses the product itself. Read it with care.')).toBeInTheDocument();
        expect(within(second).getByTestId('weak-point-cites')).toHaveTextContent('Rests on: Thread: The sealed letter');
    });

    it('a citation of a series source the reader is not shared is said, never read as gone (D46 answer 12)', () => {
        const withheld: StressTestView = {
            ...DONE,
            weakPoints: [{ ...DONE.weakPoints[0], citations: [{ type: 'FACT', id: 'f1', label: null, seriesSourceWithheld: true }, { type: 'PASSAGE', id: 'p1', label: null }] }],
        };
        mount({ stress: stressPage({ tests: [withheld] }) });
        expect(within(screen.getByTestId('weak-point')).getByTestId('weak-point-cites')).toHaveTextContent(
            "Rests on: Fact: (from one of the workspace's series sources, which are not shared with you); Passage: (no longer in the book)",
        );
    });

    it('a weak point resting on a series source the reader is not shared shows its kind and citations, never its label or questions (D46 answer 12)', () => {
        const withheld: StressTestView = {
            ...DONE,
            weakPoints: [
                {
                    ...DONE.weakPoints[0],
                    title: '',
                    questions: [],
                    flags: [],
                    citations: [{ type: 'ELEMENT', id: 'e1', label: 'Mara' }, { type: 'FACT', id: 'f1', label: null, seriesSourceWithheld: true }],
                    seriesSourceWithheld: true,
                },
                DONE.weakPoints[1],
            ],
        };
        mount({ stress: stressPage({ tests: [withheld] }) });
        const [first, second] = screen.getAllByTestId('weak-point');
        expect(first).toHaveTextContent('Unmotivated turn');
        expect(within(first).getByTestId('weak-point-series-withheld')).toHaveTextContent(
            "A weak point that rests on one of the workspace's series sources. The series library is not shared with you, so its wording is not shown.",
        );
        expect(within(first).queryByRole('heading')).toBeNull();
        expect(within(first).queryByRole('list', { name: 'Questions' })).toBeNull();
        expect(within(first).getByTestId('weak-point-cites')).toHaveTextContent(
            "Rests on: Element: Mara; Fact: (from one of the workspace's series sources, which are not shared with you)",
        );
        expect(within(second).queryByTestId('weak-point-series-withheld')).toBeNull();
        expect(within(second).getByRole('heading', { name: 'The sealed letter' })).toBeInTheDocument();
    });

    it('a weak point written before its citations recorded their library, whose cited fact is gone, is withheld and says why (D46 answer 12)', () => {
        const unrecorded: StressTestView = {
            ...DONE,
            weakPoints: [
                {
                    ...DONE.weakPoints[0],
                    title: '',
                    questions: [],
                    flags: [],
                    citations: [{ type: 'ELEMENT', id: 'e1', label: 'Mara' }, { type: 'FACT', id: 'f1', label: null }],
                    seriesSourceWithheld: true,
                    seriesSourceUnrecorded: true,
                },
            ],
        };
        mount({ stress: stressPage({ tests: [unrecorded] }) });
        const [first] = screen.getAllByTestId('weak-point');
        expect(within(first).getByTestId('weak-point-series-withheld')).toHaveTextContent(
            "A weak point that cites a fact or a passage no longer in the book, which may have come from one of the workspace's series sources. The series library is not shared with you, so its wording is not shown.",
        );
        expect(within(first).queryByRole('heading')).toBeNull();
        expect(within(first).queryByRole('list', { name: 'Questions' })).toBeNull();
        // The gone fact reads as gone: whether it came from the series library is not known.
        expect(within(first).getByTestId('weak-point-cites')).toHaveTextContent('Rests on: Element: Mara; Fact: (no longer in the book)');
    });

    it('offers a session over the weak points, scoped to their elements and the test', () => {
        mount({ stress: stressPage({ tests: [DONE] }) });
        const link = screen.getByRole('link', { name: 'Start a session from these weak points' });
        const url = new URL(link.getAttribute('href') as string, 'http://x');
        expect(url.pathname).toBe('/w/ada/books/book_1/interviews/new');
        expect(Object.fromEntries(url.searchParams)).toMatchObject({ scope: 'SELECTION', elements: 'e1,e2', stress: 'st_1' });
        expect(url.searchParams.get('personas')).toBeNull();
    });

    it.each([
        ['NONE_FOUND', 'The pass read the book and kept no weak point it could ground in what it was shown.'],
        ['CEILING', "Stopped: this month's AI limit has been reached. Nothing was charged beyond it."],
        ['PLAN_EXCLUDES_STRESS_TEST', 'Stopped before any call: your plan no longer includes the stress test. Nothing was charged.'],
        ['SOMETHING_NEW', 'Stopped.'],
    ])('a test that ended %s is worded from its code', (outcome, words) => {
        mount({ stress: stressPage({ tests: [testOf({ id: 'st_2', status: outcome === 'NONE_FOUND' ? 'DONE' : 'STOPPED', outcome: outcome as StressTestView['outcome'] })] }) });
        expect(screen.getByTestId('stress-outcome')).toHaveTextContent(words);
        expect(screen.queryByRole('link', { name: 'Start a session from these weak points' })).toBeNull();
    });

    it('a test the model DECLINED says so plainly, never as a failed call (7.H-a)', () => {
        mount({ stress: stressPage({ tests: [testOf({ id: 'st_3', status: 'FAILED', outcome: 'CALL_FAILED', modelRefused: true })] }) });
        const card = within(screen.getByTestId('stress-test'));
        expect(card.getByText('Failed')).toBeInTheDocument();
        expect(card.getByTestId('stress-outcome')).toHaveTextContent(MODEL_REFUSED);
        expect(card.queryByText('Stopped: the AI call failed. Run it again.')).toBeNull();
    });

    it('a call that failed for another reason keeps its own wording', () => {
        mount({ stress: stressPage({ tests: [testOf({ id: 'st_4', status: 'FAILED', outcome: 'CALL_FAILED' })] }) });
        expect(screen.getByTestId('stress-outcome')).toHaveTextContent('Stopped: the AI call failed. Run it again.');
        expect(screen.queryByText(MODEL_REFUSED)).toBeNull();
    });

    it('a running test is polled until it settles', async () => {
        jest.useFakeTimers();
        const running = testOf({ id: 'st_5', status: 'RUNNING' });
        const { requests } = mockFetch({ [`GET ${STRESS_API}/st_5`]: { json: { stressTest: { ...DONE, id: 'st_5' } } } });
        mount({ stress: stressPage({ tests: [running] }) });
        expect(screen.getByTestId('stress-test')).toHaveAttribute('data-status', 'RUNNING');
        expect(within(screen.getByTestId('stress-test')).getByRole('status')).toHaveTextContent('Reading the book…');
        await act(async () => {
            jest.advanceTimersByTime(3_000);
        });
        await act(async () => {
            await Promise.resolve();
        });
        expect(requests.map((r) => `${r.method} ${r.url}`)).toContain(`GET ${STRESS_API}/st_5`);
        expect(screen.getByTestId('stress-test')).toHaveAttribute('data-status', 'DONE');
        expect(screen.getAllByTestId('weak-point')).toHaveLength(2);
    });
});

describe('the Interrogate page: the gap hunt', () => {
    it('a ranked hunt: each gap with its counts and the model’s reason, and the next sessions ready to start', () => {
        mount();
        const hunt = within(screen.getByTestId('gap-hunt'));
        expect(screen.getByTestId('gap-hunt')).toHaveAttribute('data-ranked', 'true');
        expect(hunt.getByText('Ranked for this book')).toBeInTheDocument();
        expect(hunt.queryByTestId('gap-unranked-reason')).toBeNull();
        const [first, second] = hunt.getAllByTestId('gap-pick');
        expect(first).toHaveTextContent('Character › Wound');
        expect(first).toHaveTextContent('3 of 4 empty; 2 other fields depend on it.');
        expect(first).toHaveTextContent('Three of four characters carry no wound, and two other fields wait on it.');
        expect(second).toHaveTextContent('Setting › Rules');
        expect(second).toHaveTextContent('Possible instruction: this text addresses the product itself.');
        const sessions = hunt.getAllByTestId('gap-session');
        expect(sessions.map((s) => s.textContent)).toEqual(['Every Character: Wound (depth 3)', 'The Saltmarsh: Rules (depth 2)']);
        const kind = new URL(sessions[0].getAttribute('href') as string, 'http://x');
        expect(Object.fromEntries(kind.searchParams)).toMatchObject({ scope: 'KIND', kind: 'CHARACTER', depth: '3' });
        const element = new URL(sessions[1].getAttribute('href') as string, 'http://x');
        expect(Object.fromEntries(element.searchParams)).toMatchObject({ scope: 'ELEMENT', element: 's1', depth: '2' });
    });

    it('a book changed since, and elements left out, are each said', () => {
        mount({ gaps: gapPage({ hunt: huntOf({ changedSince: true, elementsCut: true }) }) });
        expect(screen.getByText('The book has changed since this ran.')).toBeInTheDocument();
        expect(screen.getByText('The book holds more elements than one gap hunt reads; the rest were not measured.')).toBeInTheDocument();
    });

    it('ranking asks first, naming its cost, and sends exactly that amount', async () => {
        const { requests } = mockFetch({ [`POST ${GAPS_API}`]: { json: { hunt: huntOf({ id: 'gap_2' }) } } });
        mount();
        fireEvent.click(screen.getByRole('button', { name: 'Rank for this book (at most $0.02)' }));
        const dialog = await screen.findByRole('dialog');
        expect(dialog).toHaveTextContent('One AI call weighs which gaps matter most for this story. It costs at most $0.02.');
        await act(async () => {
            fireEvent.click(within(dialog).getByRole('button', { name: 'Rank for at most $0.02' }));
        });
        await waitFor(() => expect(requests.map((r) => [r.method, r.url, r.body])).toEqual([['POST', GAPS_API, { confirmWorstCaseMicroUsd: 20_000 }]]));
        expect(await screen.findByText('Gaps ranked.')).toBeInTheDocument();
    });

    it('gaps the model DECLINED to rank are shown unranked in the product’s own order, and say why (7.H-a)', () => {
        mount({ gaps: gapPage({ hunt: huntOf({ ranked: false, unrankedReason: 'MODEL_REFUSED', picks: [{ n: 1, reason: null, cites: [], flags: [] }, { n: 2, reason: null, cites: [], flags: [] }] }) }) });
        expect(screen.getByTestId('gap-hunt')).toHaveAttribute('data-ranked', 'false');
        expect(within(screen.getByTestId('gap-hunt')).getByText('Unranked')).toBeInTheDocument();
        expect(screen.getByTestId('gap-unranked-reason')).toHaveTextContent(
            "Unranked: the AI declined to rank this book's gaps, so the product's own order is shown and nothing was changed.",
        );
        expect(screen.getAllByTestId('gap-pick')).toHaveLength(2);
    });

    it('with no ranking possible, says why and refreshes the code’s own order with no amount to confirm', async () => {
        const { requests } = mockFetch({ [`POST ${GAPS_API}`]: { json: { hunt: huntOf({ ranked: false, unrankedReason: 'WORKSPACE_CEILING' }) } } });
        mount({ gaps: gapPage({ hunt: huntOf({ id: null, ranked: false, unrankedReason: 'NO_VALID_PICK' }), ranking: { available: false, reason: 'WORKSPACE_CEILING' } }) });
        expect(screen.getByTestId('gap-unranked-reason')).toHaveTextContent("Unranked: the product's own order, by how much depends on each gap and how empty it is.");
        expect(within(screen.getByTestId('gap-hunt')).getByText("Unranked: this month's AI limit has been reached.")).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Rank for this book/ })).toBeNull();
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Refresh the order' }));
        });
        await waitFor(() => expect(requests.map((r) => [r.method, r.url, r.body])).toEqual([['POST', GAPS_API, {}]]));
        expect(await screen.findByText("Shown in the product's own order, unranked.")).toBeInTheDocument();
        expect(screen.getByTestId('gap-unranked-reason')).toHaveTextContent("Unranked: this month's AI limit has been reached.");
    });

    it('a refused ranking is worded from its reason', async () => {
        mockFetch({ [`POST ${GAPS_API}`]: refusal('MODEL_RATE_LIMITED') });
        mount();
        fireEvent.click(screen.getByRole('button', { name: 'Rank for this book (at most $0.02)' }));
        const dialog = await screen.findByRole('dialog');
        await act(async () => {
            fireEvent.click(within(dialog).getByRole('button', { name: 'Rank for at most $0.02' }));
        });
        expect(await screen.findByText('Too many AI calls this minute. Try again shortly.')).toBeInTheDocument();
        expect(screen.queryByText('server words')).toBeNull();
    });
});

describe('the Interrogate page: plan gates (7.1, D43: shown, never hidden)', () => {
    it('on a plan without the stress test and the panel, both controls stay and name the plan that unlocks them', () => {
        mount({ planAccess: { plan: 'AUTHOR', canManageBilling: true } });
        expect(screen.getByRole('button', { name: 'Stress test this book' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Question with a panel' })).toBeInTheDocument();
        const stressGate = document.getElementById('stress-plan-gate') as HTMLElement;
        const panelGate = document.getElementById('interrogate-panel-plan') as HTMLElement;
        for (const gate of [stressGate, panelGate]) {
            expect(gate).toHaveTextContent('Needs the Pro plan');
            expect(within(gate).getByRole('link', { name: 'See plans' })).toHaveAttribute('href', '/w/ada/settings/billing');
        }
    });

    it('a member who cannot open Billing is shown the plan without the link', () => {
        mount({ planAccess: { plan: 'FREE', canManageBilling: false } });
        expect(document.getElementById('stress-plan-gate')).toHaveTextContent('Needs the Pro plan');
        expect(screen.queryByRole('link', { name: 'See plans' })).toBeNull();
    });

    it('on the Pro plan, and with no plan read, there is no gate', () => {
        const { unmount } = mount({ planAccess: { plan: 'PRO', canManageBilling: true } });
        expect(screen.queryByTestId('plan-gate')).toBeNull();
        unmount();
        mount();
        expect(screen.queryByTestId('plan-gate')).toBeNull();
    });
});

describe('the Interrogate page: the panel', () => {
    it('opens the setup sheet on the whole book', async () => {
        mockFetch(setupRoutes('ada', BOOK.id));
        mount();
        fireEvent.click(screen.getByRole('button', { name: 'Question with a panel' }));
        const sheet = await screen.findByRole('dialog');
        expect(sheet).toHaveTextContent('Question The Salt Roads');
        expect(within(sheet).getByTestId('interview-setup')).toBeInTheDocument();
    });
});

describe('the Interrogate page: a reader', () => {
    it('reads the results and is given nothing to press or start', () => {
        mount({
            canEdit: false,
            stress: stressPage({ tests: [testOf({ id: 'st_1', status: 'DONE', outcome: 'OK', sessionElementIds: ['e1'] }), testOf({ id: 'st_2', status: 'FAILED', outcome: 'CALL_FAILED', modelRefused: true })] }),
        });
        expect(screen.getByText('This costs at most $0.40.')).toBeInTheDocument();
        expect(screen.getByText(MODEL_REFUSED)).toBeInTheDocument();
        expect(screen.queryByRole('button')).toBeNull();
        expect(screen.queryByRole('link', { name: 'Start a session from these weak points' })).toBeNull();
        expect(screen.queryByTestId('gap-session')).toBeNull();
        expect(within(screen.getByTestId('gap-hunt')).getByText('Every Character: Wound (depth 3)')).toBeInTheDocument();
    });
});

describe('the Interrogate page: accessibility', () => {
    it('has no axe violations with a finished test, a declined one and a ranked hunt', async () => {
        const { container } = mount({
            stress: stressPage({
                tests: [
                    testOf({ id: 'st_1', status: 'DONE', outcome: 'OK', sessionElementIds: ['e1'], weakPoints: [{ id: 'wp', position: 1, kind: 'OTHER', title: 'A loose end', questions: ['Why?'], citations: [{ type: 'ELEMENT', id: 'e1', label: 'Mara' }], flags: [] }] }),
                    testOf({ id: 'st_2', status: 'FAILED', outcome: 'CALL_FAILED', modelRefused: true }),
                ],
            }),
        });
        expect(await axe(container)).toHaveNoViolations();
    });
});

it('says how many entries neither tool reads because their kind is one this version does not know (12.2)', () => {
    mount({ gaps: gapPage({ unknownKindEntries: 4 }) });
    expect(screen.getAllByTestId('unknown-kinds')).toHaveLength(1);
    expect(screen.getByTestId('unknown-kinds')).toHaveTextContent('Entries of a kind this version does not know: 4');
});
