/**
 * A contradiction card on the Continuity page (reasoning roadmap I4.1, KC2): what the model found is worded as possible
 * and what a rule found is not; a pair whose times cannot settle it says why; each fact says when it holds and opens the
 * page it came from, or says that page is gone. And the nightly card names what the fixed rules and the draft's bound
 * left out, and never reads as a complete check over them.
 */
import { render, screen, within } from '@testing-library/react';
import { axe } from 'jest-axe';

jest.mock('next-intl', () => jest.requireActual<typeof import('../helpers/next-intl-plural')>('../helpers/next-intl-plural').pluralNextIntl());

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/book_1/continuity',
    useSearchParams: () => new URLSearchParams(),
}));

import { ContinuityPage } from '@/components/continuity/ContinuityPage';
import { KeyboardShortcutProvider } from '@/lib/hooks/use-keyboard-shortcut';
import type { ContinuityPage as PageData } from '@/lib/continuity/api-client';
import type { FactProposalView, ProposalFactView } from '@/lib/sources/api-client';

function fact(over: Partial<ProposalFactView> = {}): ProposalFactView {
    return {
        id: 'f_1',
        subjectName: 'Ada',
        predicate: 'LOCATION',
        statement: 'Ada is at Harrow Weir.',
        quote: 'Ada is at Harrow Weir',
        storyTimeFrom: null,
        storyTimeTo: null,
        live: true,
        at: null,
        origin: { kind: 'ELEMENT', elementId: 'el_ada', elementName: 'Ada', versionNumber: 2 },
        ...over,
    };
}

function proposal(over: Partial<FactProposalView> = {}): FactProposalView {
    return { id: 'p_1', reason: 'CONTRADICTED', basis: 'DEEP', kind: 'WHEREABOUTS', timeDoubt: null, createdAt: '2026-12-24T02:30:00.000Z', older: fact(), newer: fact({ id: 'f_2', statement: 'Ada is in the capital.' }), ...over };
}

function mount(items: FactProposalView[], nightly: Partial<PageData['nightly']> = {}, medium: 'BOOK' | 'GAME' = 'BOOK') {
    const page: PageData = {
        assessed: true,
        liveFacts: 12,
        unknownKindEntries: 0,
        contradictions: { items, pending: items.length, truncated: false },
        noLongerStated: { items: [], pending: 0, truncated: false },
        threads: { items: [], truncated: false, linksCut: false },
        threadProposals: { items: [], pending: 0, truncated: false },
        decideLater: { items: [], truncated: false },
        stale: { items: [], truncated: false },
        nightly: {
            lastRunAt: '2026-12-24T02:30:00.000Z',
            outcome: 'OK',
            subjectsCovered: 1,
            subjectsRemaining: 0,
            factsRead: 12,
            coveredThrough: '2026-12-24T02:15:00.000Z',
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
            ...nightly,
        },
        backfill: { total: 0, read: 0, notRead: 0, waiting: 0 },
        draft: {
            reading: { scenesWithText: 0, scenesRead: 0, scenesWaiting: 0, scenesPassedOver: 0, lastRunAt: null, lastOutcome: null },
            mismatches: { items: [], open: 0, truncated: false },
            linkProposals: { items: [], pending: 0, truncated: false },
            recentlyResolved: { items: [], days: 30, truncated: false },
        },
        settings: { deepReadsDraft: false },
        selection: { checkedAt: null, subjects: [], truncated: false, dismissed: 0 },
    };
    return render(
        <KeyboardShortcutProvider>
            <ContinuityPage workspaceSlug="ada" book={{ id: 'book_1', title: 'The Salt Roads', medium }} initial={page} canEdit />
        </KeyboardShortcutProvider>,
    );
}

it.each([
    ['DEEP', 'Possibly in two places at once'],
    ['MODEL', 'Possibly in two places at once'],
    ['RULE', 'In two places at once'],
] as const)('a finding of basis %s reads "%s"', (basis, heading) => {
    mount([proposal({ basis })]);
    expect(within(screen.getByTestId('continuity-contradiction')).getByRole('heading', { name: heading })).toBeInTheDocument();
});

it.each([
    ['NO_TIME', 'Possibly a detail that differs at the same time'],
    [null, 'A detail differs at the same time'],
] as const)('a rule’s finding whose times read %s is headed "%s": the heading never says what the line below denies', (timeDoubt, heading) => {
    mount([proposal({ basis: 'RULE', kind: 'VALUE', timeDoubt })]);
    const card = screen.getByTestId('continuity-contradiction');
    expect(within(card).getByRole('heading', { name: heading })).toBeInTheDocument();
    expect(within(card).queryAllByTestId('contradiction-time-doubt')).toHaveLength(timeDoubt ? 1 : 0);
});

it.each([
    ['NO_TIME', 'Neither fact says when in the story it holds, so both may be true at different times.'],
    ['ONE_TIME', 'Only one of these facts says when in the story it holds, so both may be true at different times.'],
    ['NOT_COMPARABLE', 'The times these two facts give cannot be put in one order, so they may not meet at all.'],
] as const)('times that cannot settle it say so: %s', (timeDoubt, text) => {
    mount([proposal({ timeDoubt })]);
    expect(screen.getByTestId('contradiction-time-doubt')).toHaveTextContent(text);
});

it('says nothing of the times when they settle it, and shows each fact’s place in the story', async () => {
    const at = (order: 'PLOT_BEAT' | 'TIMELINE_EVENT', position: number, elementName: string) => ({ elementId: 'el_x', order, position, elementName });
    const { container } = mount([proposal({ older: fact({ storyTimeFrom: 'midsummer', at: at('TIMELINE_EVENT', 2, 'The fair') }), newer: fact({ id: 'f_2', at: at('PLOT_BEAT', 4, 'The <i>flood</i>') }) })]);
    expect(screen.queryByTestId('contradiction-time-doubt')).toBeNull();
    const facts = screen.getAllByTestId('continuity-fact');
    expect(facts[0]).toHaveTextContent('Ada · when: midsummer · at timeline event 2: The fair');
    expect(facts[1]).toHaveTextContent('Ada · at plot beat 4: The <i>flood</i>');
    expect(facts[1].querySelector('i')).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
});

it('each fact opens where it came from, and says so when that is gone', () => {
    mount([
        proposal({ older: fact({ origin: { kind: 'RELATION', elementId: 'el_bo', label: 'Bo — mentor of — Ada' } }), newer: fact({ id: 'f_2', origin: { kind: 'SOURCE', filename: 'notes.docx', version: 1 } }) }),
        proposal({ id: 'p_2', older: fact(), newer: fact({ id: 'f_2', origin: { kind: 'ELEMENT', elementId: null, elementName: null, versionNumber: null } }) }),
        proposal({ id: 'p_3', older: fact({ origin: { kind: 'SOURCE', filename: null, version: null } }), newer: fact({ id: 'f_2', origin: { kind: 'AUTHOR' } }) }),
    ]);
    const origins = screen.getAllByTestId('continuity-fact-origin').map((o) => [o.textContent, within(o).queryByRole('link')?.getAttribute('href') ?? null]);
    expect(origins).toEqual([
        ['From your bible: Bo — mentor of — Ada', '/w/ada/books/book_1/elements/el_bo'],
        ['From notes.docx (version 1)', '/w/ada/books/book_1/sources'],
        ['From your bible: Ada (version 2)', '/w/ada/books/book_1/elements/el_ada'],
        ['From an entry that is no longer in the book', null],
        ['From an entry that is no longer in the book', null],
        ['Your explanation', null],
    ]);
});

it('names what the fixed rules and the draft’s bound left out, and never says every new fact was checked', () => {
    mount([], { ruleGroupCut: 6, draftSubjectFactsCut: 1, complete: false });
    expect(screen.getByTestId('continuity-nightly-rule-cut')).toHaveTextContent('6 older facts were not compared by the fixed rules: an entry holds more facts than they compare in one night, so the check is not complete.');
    expect(screen.getByTestId('continuity-nightly-draft-subject-cut')).toHaveTextContent('1 older fact from your manuscript may not have been checked against the bible');
    expect(screen.getByTestId('continuity-nightly')).toHaveTextContent('the pass finished, but not every fact was checked');
});

it('a game has no draft read against its bible, and no setting for it (12.1): the rest of the page is a book\'s', () => {
    const { unmount } = mount([proposal()], {}, 'GAME');
    expect(screen.getByTestId('continuity-contradiction')).toBeInTheDocument();
    expect([screen.queryByRole('checkbox', { name: /draft/i }), screen.queryByRole('heading', { name: /draft/i })]).toEqual([null, null]);
    unmount();
    mount([proposal()]);
    expect([screen.queryByRole('checkbox', { name: /draft/i }), screen.queryAllByRole('heading', { name: /draft/i })[0]]).not.toContain(null);
});
