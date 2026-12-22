/**
 * "Why these facts were checked together" on the Continuity page (reasoning roadmap I4): the latest night's oversized
 * subjects, their counts and reasons worded from codes, and each witness pair as its facts stand now — a pair the
 * budget cut is marked cut, a fact gone says so, a cut list says so, and with no subject there is no section at all.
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

const BOOK = { id: 'book_1', title: 'The Salt Roads' };

function page(selection: PageData['selection']): PageData {
    return {
        assessed: true,
        liveFacts: 12,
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
            parkedSubjects: 0,
            passedOverOutstanding: 0,
            passedOverCut: false,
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
            newFact: { id: 'f_new', statement: 'Ada throws the brass key into the sea.', source: { kind: 'ELEMENT', elementId: 'el_ada', name: 'Ada Locke' } },
            oldFact: { id: 'f_old', statement: 'Ada hides the brass key in the well.', source: { kind: 'SOURCE', filename: 'book-one<i>.docx</i>', series: false } },
            shown: true,
        },
        { newFact: { id: 'f_new2', statement: 'Ada <script>sails</script> north.', source: { kind: 'RESOLUTION' } }, oldFact: null, shown: false },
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

it('explains each subject: counts, reasons in words, pairs side by side or cut, and a fact gone', async () => {
    const { container } = mount(page({ checkedAt: '2026-12-18T02:30:00.000Z', subjects: [SUBJECT], truncated: true, dismissed: 0 }));
    const section = screen.getByTestId('continuity-selection');
    expect(within(section).getByRole('heading', { name: 'Why these facts were checked together' })).toBeInTheDocument();
    const subject = within(section).getByTestId('selection-subject');
    // Author text renders as TEXT, never markup.
    expect(within(subject).getByText('Ada <b>Locke</b>')).toBeInTheDocument();
    expect(subject.querySelector('b')).toBeNull();
    expect(subject.textContent).toContain('New facts: 3. Facts checked: 4; left out: 9.');
    expect(subject.textContent).toContain('Pairs checked side by side: 1; found but not checked side by side: 2.');
    expect(within(subject).getByTestId('selection-reason')).toHaveTextContent('More facts were new than one check holds');
    const pairs = within(subject).getAllByTestId('selection-pair');
    expect(pairs).toHaveLength(2);
    expect(pairs[0]).toHaveTextContent('Ada throws the brass key into the sea.');
    expect(pairs[0]).toHaveTextContent('Ada hides the brass key in the well.');
    expect(within(pairs[0]).getByTestId('selection-pair-status')).toHaveTextContent('Checked side by side');
    expect(within(pairs[1]).getByTestId('selection-pair-status')).toHaveTextContent('Cut for length');
    expect(pairs[1]).toHaveTextContent('This fact is no longer in the book.');
    expect(pairs[1].querySelector('script')).toBeNull();
    expect(subject.textContent).toContain('Only the first pairs of this night are listed here.');
    expect(screen.getByTestId('continuity-selection-truncated')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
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
    const pairs = sources.map((source, i) => ({ newFact: { id: `f_${i}`, statement: `Fact ${i}.`, source }, oldFact: null, shown: true }));
    const { container } = mount(page({ checkedAt: null, subjects: [{ ...SUBJECT, pairsCut: false, pairs }], truncated: false, dismissed: 0 }));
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
    expect(within(section).getByTestId('selection-reason')).toHaveTextContent('No older fact shared a topic');
    expect(within(section).queryByRole('button')).toBeNull();
    expect(screen.queryByTestId('continuity-selection-truncated')).toBeNull();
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

    it('an editor dismisses one subject by its key, and the page then counts it dismissed', async () => {
        const { container } = mount(page({ checkedAt: '2026-12-18T02:30:00.000Z', subjects: [SUBJECT], truncated: false, dismissed: 0 }));
        expect(screen.queryByTestId('continuity-selection-dismissed')).toBeNull();
        const button = within(screen.getByTestId('selection-subject')).getByRole('button', { name: 'Dismiss the explanation for Ada <b>Locke</b>' });
        expect(await axe(container)).toHaveNoViolations();
        fireEvent.click(button);
        await waitFor(() => expect(screen.getByTestId('continuity-selection-dismissed')).toBeInTheDocument());
        expect(calls()[0]).toEqual({ url: '/api/w/ada/books/book_1/continuity/explanations/dismissals', method: 'POST', body: JSON.stringify({ subjectKey: 'CHARACTER:el_ada' }) });
        expect(screen.queryByTestId('selection-subject')).toBeNull();
        expect(screen.getByTestId('continuity-selection-dismissed')).toHaveTextContent('1 explanation dismissed');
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
        expect(within(section).queryByRole('button')).toBeNull();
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
