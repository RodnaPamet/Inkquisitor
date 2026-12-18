/**
 * "Why these facts were checked together" on the Continuity page (reasoning roadmap I4): the latest night's oversized
 * subjects, their counts and reasons worded from codes, and each witness pair as its facts stand now — a pair the
 * budget cut is marked cut, a fact gone says so, a cut list says so, and with no subject there is no section at all.
 * Read-only: a reader sees it as an editor does. Rendered on the page itself, so the wiring is held too.
 */
import { render, screen, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { Toaster } from 'sonner';

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/book_1/continuity',
    useSearchParams: () => new URLSearchParams(),
}));

import { ContinuityPage } from '@/components/continuity/ContinuityPage';
import { KeyboardShortcutProvider } from '@/lib/hooks/use-keyboard-shortcut';
import type { ContinuityPage as PageData, SelectionSubjectView } from '@/lib/continuity/api-client';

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
        { newFact: { id: 'f_new', statement: 'Ada throws the brass key into the sea.' }, oldFact: { id: 'f_old', statement: 'Ada hides the brass key in the well.' }, shown: true },
        { newFact: { id: 'f_new2', statement: 'Ada <script>sails</script> north.' }, oldFact: null, shown: false },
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
    const { container } = mount(page({ checkedAt: '2026-12-18T02:30:00.000Z', subjects: [SUBJECT], truncated: true }));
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

it('names an entry gone from the bible, and a reader sees the same explanation (no control to act on)', () => {
    mount(page({ checkedAt: null, subjects: [{ ...SUBJECT, elementName: null, pairsCut: false, reasons: ['NO_WITNESS'] }], truncated: false }), false);
    const section = screen.getByTestId('continuity-selection');
    expect(within(section).getByText('An entry no longer in the bible')).toBeInTheDocument();
    expect(within(section).getByTestId('selection-reason')).toHaveTextContent('No older fact shared a topic');
    expect(within(section).queryByRole('button')).toBeNull();
    expect(screen.queryByTestId('continuity-selection-truncated')).toBeNull();
});

it('shows no section when no subject was too large for one check', () => {
    mount(page({ checkedAt: null, subjects: [], truncated: false }));
    expect(screen.queryByTestId('continuity-selection')).toBeNull();
    expect(screen.getByTestId('continuity-nightly')).toBeInTheDocument();
});
