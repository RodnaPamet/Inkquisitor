/**
 * "Why these facts were checked together" on the Continuity page (reasoning roadmap I4): the latest night's oversized
 * subjects, their counts and reasons worded from codes, and each witness pair as its facts stand now — a pair the
 * budget cut is marked cut, a fact gone says so, a cut list says so, and with no subject there is no section at all. The
 * counts and reasons always show; the pairs are collapsed until the reader opens them (K2).
 * I4.H: an editor dismisses a subject's explanation (and shows the dismissed ones again); a reader sees the explanation
 * and the count of dismissed ones, and no control. Rendered on the page itself, so the wiring is held too.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { Toaster } from 'sonner';

jest.mock('next-intl', () => jest.requireActual<typeof import('../helpers/next-intl-plural')>('../helpers/next-intl-plural').pluralNextIntl());

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/book_1/continuity',
    useSearchParams: () => new URLSearchParams(),
}));

import { ContinuityPage } from '@/components/continuity/ContinuityPage';
import { KeyboardShortcutProvider } from '@/lib/hooks/use-keyboard-shortcut';
import type { ContinuityPage as PageData, SelectionFactView, SelectionSubjectView } from '@/lib/continuity/api-client';

const BOOK = { id: 'book_1', title: 'The Salt Roads', medium: 'BOOK' as const };
/** A fact that says nothing about when it holds. */
const NEVER = { storyTimeFrom: null, storyTimeTo: null, at: null };

function page(selection: PageData['selection']): PageData {
    return {
        assessed: true,
        liveFacts: 12,
        unknownKindEntries: 0,
        contradictions: { items: [], pending: 0, truncated: false },
        noLongerStated: { items: [], pending: 0, truncated: false },
        threads: { items: [], truncated: false, linksCut: false },
        threadProposals: { items: [], pending: 0, truncated: false },
        decideLater: { items: [], truncated: false },
        stale: { items: [], truncated: false },
        nightly: {
            lastRunAt: '2026-12-18T02:30:00.000Z',
            outcome: 'OK',
            subjectsCovered: 1,
            subjectsRemaining: 0,
            factsRead: 12,
            coveredThrough: '2026-12-18T02:15:00.000Z',
            passUnderWay: false,
            factsCut: false,
            factsCutRead: 0,
            draftFactsCut: false,
            ruleGroupCut: 0,
            draftSubjectFactsCut: 0,
            parkedSubjects: 0,
            passedOverOutstanding: 0,
            passedOverCut: false,
            newFactsUnchecked: 0,
            complete: true,
        },
        backfill: { total: 0, read: 0, notRead: 0, waiting: 0 },
        draft: {
            reading: { scenesWithText: 0, scenesRead: 0, scenesWaiting: 0, scenesPassedOver: 0, lastRunAt: null, lastOutcome: null },
            mismatches: { items: [], open: 0, truncated: false },
            linkProposals: { items: [], pending: 0, truncated: false },
            recentlyResolved: { items: [], days: 30, truncated: false },
        },
        settings: { deepReadsDraft: false },
        selection,
    };
}

const SUBJECT: SelectionSubjectView = {
    subjectKey: 'CHARACTER:el_ada',
    contentKey: 'a'.repeat(64),
    elementId: 'el_ada',
    elementName: 'Ada <b>Locke</b>',
    newFacts: 3,
    factsSent: 4,
    factsOmitted: 9,
    pairsShown: 1,
    pairsOmitted: 2,
    reasons: ['NEW_FACTS_CUT'],
    pairsCut: true,
    pairs: [
        {
            newFact: { id: 'f_new', statement: 'Ada throws the brass key into the sea.', source: { kind: 'ELEMENT', elementId: 'el_ada', name: 'Ada Locke' }, moment: { storyTimeFrom: 'the flood', storyTimeTo: null, at: { elementId: 'el_flood', elementName: 'The flood', order: 'PLOT_BEAT', position: 3 } } },
            oldFact: { id: 'f_old', statement: 'Ada hides the brass key in the well.', source: { kind: 'SOURCE', filename: 'book-one<i>.docx</i>', series: false }, moment: NEVER },
            shown: true,
            why: { predicates: ['EVENT', 'POSSESSION'], words: ['brass', 'ключ<b>'] },
        },
        { newFact: { id: 'f_new2', statement: 'Ada <script>sails</script> north.', source: { kind: 'RESOLUTION' }, moment: NEVER }, oldFact: null, shown: false, why: null },
    ],
};

function mount(data: PageData, canEdit = true) {
    return render(
        <KeyboardShortcutProvider>
            <ContinuityPage workspaceSlug="ada" book={BOOK} initial={data} canEdit={canEdit} />
            <Toaster />
        </KeyboardShortcutProvider>,
    );
}

/** Opens every subject's collapsed pairs. */
function openPairs() {
    for (const b of screen.getAllByTestId('selection-pairs-toggle')) fireEvent.click(b);
}

it('explains each subject: counts, reasons in words, pairs side by side or cut, and a fact gone', async () => {
    const { container } = mount(page({ checkedAt: '2026-12-18T02:30:00.000Z', subjects: [SUBJECT], truncated: true, dismissed: 0 }));
    const section = screen.getByTestId('continuity-selection');
    expect(within(section).getByRole('heading', { name: 'Why these facts were checked together' })).toBeInTheDocument();
    const subject = within(section).getByTestId('selection-subject');
    // Author text renders as TEXT, never markup.
    expect(within(subject).getByText('Ada <b>Locke</b>')).toBeInTheDocument();
    expect(subject.querySelector('b')).toBeNull();
    expect(subject.textContent).toContain('Facts counted as new: 3. Facts checked: 4; left out: 9.');
    expect(subject.textContent).toContain('Pairs checked side by side: 1; found but not checked side by side: 2.');
    expect(within(subject).getByTestId('selection-reason')).toHaveTextContent('This check could not hold every fact that counted as new, so some of them were left out.');
    openPairs();
    const pairs = within(subject).getAllByTestId('selection-pair');
    expect(pairs).toHaveLength(2);
    expect(pairs[0]).toHaveTextContent('Ada throws the brass key into the sea.');
    expect(pairs[0]).toHaveTextContent('Ada hides the brass key in the well.');
    expect(within(pairs[0]).getByTestId('selection-pair-status')).toHaveTextContent('Checked side by side');
    expect(within(pairs[1]).getByTestId('selection-pair-status')).toHaveTextContent('Cut for length');
    expect(pairs[1]).toHaveTextContent('This fact is no longer in the book.');
    expect(pairs[1].querySelector('script')).toBeNull();
    expect(subject.textContent).toContain('Only some of these pairs are listed here.');
    expect(screen.getByTestId('continuity-selection-truncated')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
});

it('says when in the story each fact holds, and why the pair was read together, in words both use (I4.1, KC2)', () => {
    const same = { ...SUBJECT.pairs[0], why: { predicates: ['AGE', 'AGE'] as [string, string], words: [] } };
    mount(page({ checkedAt: null, subjects: [{ ...SUBJECT, pairs: [...SUBJECT.pairs, same] }], truncated: false, dismissed: 0 }));
    openPairs();
    const pairs = screen.getAllByTestId('selection-pair');
    // The new fact says when; the old one does not, and nothing is said for it.
    expect(within(pairs[0]).getAllByTestId('selection-fact-when').map((l) => l.textContent)).toEqual(['when: the flood · at plot beat 3: The flood']);
    const why = within(pairs[0]).getByTestId('selection-pair-why');
    expect(why).toHaveTextContent('Paired because one can bear on the other: event and possession. Both mention brass and ключ<b>.');
    expect(why.querySelector('b')).toBeNull();
    // One of its facts is gone: nothing is guessed. No word shared: only what both speak of.
    expect(within(pairs[1]).queryByTestId('selection-pair-why')).toBeNull();
    expect(within(pairs[2]).getByTestId('selection-pair-why').textContent).toBe('Paired because both speak of the same thing about this entry: age.');
});

it('says where each fact comes from, linked to its page, and a gone source says so (I4.H)', async () => {
    const sources: SelectionFactView['source'][] = [
        { kind: 'ELEMENT', elementId: 'el_ada', name: 'Ada Locke' },
        { kind: 'RELATION', elementId: 'el_ada', fromName: 'Ada Locke', toName: 'Bram' },
        { kind: 'SOURCE', filename: 'book-one.docx', series: false },
        { kind: 'SOURCE', filename: 'series-notes.md', series: true },
        { kind: 'SCENE', sceneId: 'sc_1', title: 'The well' },
        { kind: 'SCENE', sceneId: null, title: null },
        { kind: 'RESOLUTION' },
        { kind: 'UNKNOWN' },
    ];
    const pairs = sources.map((source, i) => ({ newFact: { id: `f_${i}`, statement: `Fact ${i}.`, source, moment: NEVER }, oldFact: null, shown: true, why: null }));
    const { container } = mount(page({ checkedAt: null, subjects: [{ ...SUBJECT, pairsCut: false, pairs }], truncated: false, dismissed: 0 }));
    openPairs();
    const lines = screen.getAllByTestId('selection-fact-source');
    expect(lines.map((l) => l.textContent)).toEqual([
        'From the bible: Ada Locke',
        'From the bible: the link between Ada Locke and Bram',
        'From the source file: book-one.docx',
        'From the series source file: series-notes.md',
        'From the manuscript: The well',
        'From a scene in Recently deleted: an untitled scene',
        'From your explanation of a contradiction you resolved.',
        'Where this fact came from is no longer in the book.',
    ]);
    const href = (i: number) => within(lines[i]).queryByRole('link')?.getAttribute('href') ?? null;
    expect(href(0)).toBe('/w/ada/books/book_1/elements/el_ada');
    expect(href(1)).toBe('/w/ada/books/book_1/elements/el_ada');
    expect(href(2)).toBe('/w/ada/books/book_1/sources');
    expect(href(3)).toBe('/w/ada/books/book_1/sources');
    expect(href(4)).toBe('/w/ada/books/book_1/manuscript/scenes/sc_1');
    // A deleted scene, a resolution and a gone source are named, never linked.
    expect([href(5), href(6), href(7)]).toEqual([null, null, null]);
    expect(await axe(container)).toHaveNoViolations();
});

it('renders a source name as text, never markup', () => {
    mount(page({ checkedAt: null, subjects: [SUBJECT], truncated: false, dismissed: 0 }));
    openPairs();
    const lines = screen.getAllByTestId('selection-fact-source');
    expect(lines[1]).toHaveTextContent('From the source file: book-one<i>.docx</i>');
    expect(lines[1].querySelector('i')).toBeNull();
    // A fact gone has no source line of its own.
    expect(within(screen.getAllByTestId('selection-pair')[1]).getAllByTestId('selection-fact-source')).toHaveLength(1);
});

it('names an entry gone from the bible, and a reader sees the same explanation (no control to act on)', () => {
    mount(page({ checkedAt: null, subjects: [{ ...SUBJECT, elementName: null, pairsCut: false, reasons: ['NO_WITNESS'] }], truncated: false, dismissed: 0 }), false);
    const section = screen.getByTestId('continuity-selection');
    expect(within(section).getByText('An entry no longer in the bible')).toBeInTheDocument();
    expect(within(section).getByTestId('selection-reason')).toHaveTextContent('No earlier fact shared a topic');
    // The one button opens the pairs: nothing here changes anything.
    expect(within(section).getAllByRole('button')).toEqual([screen.getByTestId('selection-pairs-toggle')]);
    expect(screen.queryByTestId('continuity-selection-truncated')).toBeNull();
});

it('keeps an entry’s pairs collapsed, however many, until the reader opens them (K2)', async () => {
    const pairs = Array.from({ length: 30 }, (_, i) => ({ ...SUBJECT.pairs[0], newFact: { ...SUBJECT.pairs[0].newFact!, id: `f_${i}` } }));
    const { container } = mount(page({ checkedAt: null, subjects: [{ ...SUBJECT, pairs }], truncated: false, dismissed: 0 }), false);
    expect(screen.queryAllByTestId('selection-pair')).toHaveLength(0);
    expect(screen.getByTestId('selection-subject')).toHaveTextContent('Facts counted as new: 3.');
    expect(screen.getByTestId('selection-reason')).toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: '30 pairs of facts for Ada <b>Locke</b>' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByTestId('selection-pair')).toHaveLength(30);
    fireEvent.click(toggle);
    await waitFor(() => expect(screen.queryAllByTestId('selection-pair')).toHaveLength(0));
});

it('says the words of a deleted scene are hidden, and still names the scene (K2)', () => {
    const withheld = { newFact: { id: 'f_scene', statement: null, source: { kind: 'SCENE' as const, sceneId: null, title: 'The well' }, moment: NEVER }, oldFact: SUBJECT.pairs[0].oldFact, shown: true, why: null };
    mount(page({ checkedAt: null, subjects: [{ ...SUBJECT, pairs: [withheld] }], truncated: false, dismissed: 0 }));
    openPairs();
    const pair = screen.getByTestId('selection-pair');
    expect(pair).toHaveTextContent('The text is hidden because its scene was deleted; it shows again if the scene is restored.');
    expect(pair).toHaveTextContent('From a scene in Recently deleted: The well');
    expect(pair).not.toHaveTextContent('no longer in the book');
});

it('shows no section when no subject was too large for one check', () => {
    mount(page({ checkedAt: null, subjects: [], truncated: false, dismissed: 0 }));
    expect(screen.queryByTestId('continuity-selection')).toBeNull();
    expect(screen.getByTestId('continuity-nightly')).toBeInTheDocument();
});

describe('dismissing an explanation (I4.H)', () => {
    let fetchMock: jest.Mock;
    const calls = () => fetchMock.mock.calls.map(([url, init]) => ({ url: url as string, method: (init as RequestInit | undefined)?.method ?? 'GET', body: (init as RequestInit | undefined)?.body ?? null }));
    const answer = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

    beforeEach(() => {
        fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
            if ((init?.method ?? 'GET') === 'GET') return answer(page({ checkedAt: '2026-12-18T02:30:00.000Z', subjects: [], truncated: false, dismissed: 1 }));
            return answer(init?.method === 'DELETE' ? { cleared: 1 } : { subjectKey: SUBJECT.subjectKey, dismissed: true });
        });
        global.fetch = fetchMock as unknown as typeof fetch;
    });

    it('an editor dismisses the explanation they read, by its subject and key, and the page then counts it dismissed', async () => {
        const { container } = mount(page({ checkedAt: '2026-12-18T02:30:00.000Z', subjects: [SUBJECT], truncated: false, dismissed: 0 }));
        expect(screen.queryByTestId('continuity-selection-dismissed')).toBeNull();
        const button = within(screen.getByTestId('selection-subject')).getByRole('button', { name: 'Dismiss the explanation for Ada <b>Locke</b>' });
        expect(await axe(container)).toHaveNoViolations();
        fireEvent.click(button);
        await waitFor(() => expect(screen.getByTestId('continuity-selection-dismissed')).toBeInTheDocument());
        expect(calls()[0]).toEqual({ url: '/api/w/ada/books/book_1/continuity/explanations/dismissals', method: 'POST', body: JSON.stringify({ subjectKey: 'CHARACTER:el_ada', contentKey: 'a'.repeat(64) }) });
        expect(screen.queryByTestId('selection-subject')).toBeNull();
        expect(screen.getByTestId('continuity-selection-dismissed')).toHaveTextContent('1 explanation dismissed: it shows again when the pairs it lists, or its reasons, change.');
        expect(await screen.findByText('Explanation dismissed. It shows again when the pairs it lists, or its reasons, change.')).toBeInTheDocument();
    });

    it('an explanation that lists no pairs is not promised back when a night checks other facts (K2)', async () => {
        mount(page({ checkedAt: null, subjects: [{ ...SUBJECT, pairs: [], pairsCut: false, reasons: ['NO_WITNESS'] }], truncated: false, dismissed: 0 }));
        expect(screen.queryByTestId('selection-pairs-toggle')).toBeNull();
        fireEvent.click(screen.getByTestId('selection-dismiss'));
        expect(await screen.findByText('Explanation dismissed. It lists no pairs, so it stays hidden until a night lists some for this entry or gives another reason.')).toBeInTheDocument();
    });

    it('a dismissal refused because a night replaced the explanation says so, and the new one is read (K2)', async () => {
        const next = { ...SUBJECT, contentKey: 'b'.repeat(64), newFacts: 8 };
        fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
            (init?.method ?? 'GET') === 'GET'
                ? answer(page({ checkedAt: '2026-12-19T02:30:00.000Z', subjects: [next], truncated: false, dismissed: 0 }))
                : { ok: false, status: 409, json: async () => ({ error: { message: 'x', details: { reason: 'EXPLANATION_CHANGED' } } }) },
        );
        mount(page({ checkedAt: '2026-12-18T02:30:00.000Z', subjects: [SUBJECT], truncated: false, dismissed: 0 }));
        fireEvent.click(screen.getByTestId('selection-dismiss'));
        expect(await screen.findByText('A later night has replaced that explanation. Read the new one, then dismiss it if you like.')).toBeInTheDocument();
        await waitFor(() => expect(screen.getByTestId('selection-subject')).toHaveTextContent('Facts counted as new: 8.'));
    });

    it('with every subject dismissed the section stands, and an editor shows them again', async () => {
        const { container } = mount(page({ checkedAt: '2026-12-18T02:30:00.000Z', subjects: [], truncated: false, dismissed: 2 }));
        const dismissed = screen.getByTestId('continuity-selection-dismissed');
        expect(dismissed).toHaveTextContent('2 explanations dismissed');
        expect(await axe(container)).toHaveNoViolations();
        fireEvent.click(within(dismissed).getByRole('button', { name: 'Show them again' }));
        await waitFor(() => expect(calls().some((c) => c.method === 'DELETE')).toBe(true));
        expect(calls().find((c) => c.method === 'DELETE')).toEqual({ url: '/api/w/ada/books/book_1/continuity/explanations/dismissals', method: 'DELETE', body: null });
    });

    it('a reader sees the explanation and the count, and no control to dismiss or show again', async () => {
        const { container } = mount(page({ checkedAt: '2026-12-18T02:30:00.000Z', subjects: [SUBJECT], truncated: false, dismissed: 1 }), false);
        const section = screen.getByTestId('continuity-selection');
        expect(within(section).getByTestId('selection-subject')).toBeInTheDocument();
        expect(within(section).getByTestId('continuity-selection-dismissed')).toHaveTextContent('1 explanation dismissed');
        expect(within(section).getAllByRole('button')).toEqual([screen.getByTestId('selection-pairs-toggle')]);
        expect(await axe(container)).toHaveNoViolations();
        expect(fetchMock).not.toHaveBeenCalled();
    });
});

it('a decide-later series source question withheld from a reader says so in place of its words (D46 answer 12)', async () => {
    const data = page({ checkedAt: null, subjects: [], truncated: false, dismissed: 0 });
    data.decideLater.items = [
        { answerId: 'a_1', sessionId: 's_1', elementId: 'el_ada', elementName: 'Ada', pair: null, fieldKeys: ['want'], question: '', seriesSourceWithheld: true, answeredAt: '2026-12-18T02:30:00.000Z' },
        { answerId: 'a_2', sessionId: 's_1', elementId: 'el_ada', elementName: 'Ada', pair: null, fieldKeys: ['fear'], question: 'What does Ada fear most?', answeredAt: '2026-12-18T02:31:00.000Z' },
    ];
    const { container } = mount(data, false);
    const [withheld, plain] = screen.getAllByTestId('continuity-decide-later');
    expect(within(withheld).getByTestId('decide-later-series-withheld')).toHaveTextContent('The series library is not shared with you, so its wording is not shown.');
    expect(within(plain).queryByTestId('decide-later-series-withheld')).toBeNull();
    expect(plain).toHaveTextContent('What does Ada fear most?');
    expect(await axe(container)).toHaveNoViolations();
});
