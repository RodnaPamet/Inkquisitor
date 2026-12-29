/**
 * ZERO IS NEVER COMPLETE (Phase 4.H-a, roadmap 4.H item 7; rule 6), on the two
 * pages a fact set is read on: an empty fact set reads "not assessed", never a
 * clean bill; and the Continuity page never says "every new fact checked" of a pass
 * that read a cut set of facts or passed subjects over (#62 items 1 and 3).
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Toaster } from 'sonner';

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/book_1/continuity',
    useSearchParams: () => new URLSearchParams(),
}));

import { ContinuityPage } from '@/components/continuity/ContinuityPage';
import { FactsReview } from '@/components/sources/FactsReview';
import { KeyboardShortcutProvider } from '@/lib/hooks/use-keyboard-shortcut';
import type { ContinuityPage as PageData } from '@/lib/continuity/api-client';
import type { FactsPage } from '@/lib/sources/api-client';
import { mockFetch } from '../helpers/bible-ui';

const BOOK = { id: 'book_1', title: 'The Salt Roads', medium: 'BOOK' as const };

function continuity(over: Partial<PageData> = {}, nightly: Partial<PageData['nightly']> = {}): PageData {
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
            lastRunAt: '2026-11-26T02:30:00.000Z',
            outcome: 'OK',
            subjectsCovered: 3,
            subjectsRemaining: 0,
            factsRead: 12,
            coveredThrough: '2026-11-26T02:15:00.000Z',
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
        ...over,
    };
}

function mountContinuity(page: PageData) {
    return render(
        <KeyboardShortcutProvider>
            <ContinuityPage workspaceSlug="ada" book={BOOK} initial={page} canEdit />
            <Toaster />
        </KeyboardShortcutProvider>,
    );
}

beforeEach(() => mockFetch({}));

describe('the Continuity page', () => {
    it('a book whose fact set is empty reads "not assessed", never a clean bill', () => {
        mountContinuity(continuity({ assessed: false, liveFacts: 0 }, { lastRunAt: null, outcome: null, coveredThrough: null, complete: false, factsRead: 0, subjectsCovered: 0 }));
        expect(screen.getByTestId('continuity-status')).toHaveTextContent('Not assessed yet');
        expect(screen.queryByText(/every (new )?fact checked/)).toBeNull();
    });

    it('a complete pass, nothing cut or passed over, says every NEW fact was checked, no more (K2)', () => {
        mountContinuity(continuity());
        // An oversized entry's older facts are not all read again each pass, so the page does not claim they were.
        expect(screen.getByTestId('continuity-nightly')).toHaveTextContent('every new fact checked');
        expect(screen.queryByTestId('continuity-nightly-new-unchecked')).toBeNull();
        expect(screen.queryByTestId('continuity-nightly-cut')).toBeNull();
    });

    it('a pass over a cut set of facts names the cut and never says every fact was checked (#62 item 1)', () => {
        // The last run was lost and read nothing; the sentence is about the run that was cut.
        mountContinuity(continuity({ liveFacts: 4_100 }, { factsRead: 0, factsCut: true, factsCutRead: 4_000, complete: false }));
        expect(screen.getByTestId('continuity-nightly')).toHaveTextContent('the pass finished, but not every fact was checked');
        expect(screen.getByTestId('continuity-nightly')).not.toHaveTextContent(/every (new )?fact checked/);
        expect(screen.getByTestId('continuity-nightly-cut')).toHaveTextContent('only the newest 4000 were read');
        // The header's count is of other facts (it leaves out a source's), so it is not set against this one.
        expect(screen.getByTestId('continuity-nightly-cut')).not.toHaveTextContent('4100');
    });

    it('a cut read of the draft’s facts is said too, and never every fact checked (2026-12-24)', () => {
        mountContinuity(continuity({}, { draftFactsCut: true, complete: false }));
        expect(screen.getByTestId('continuity-nightly')).toHaveTextContent('not every fact was checked');
        expect(screen.getByTestId('continuity-nightly-draft-cut')).toHaveTextContent('the oldest were not checked against the bible');
        expect(screen.queryByTestId('continuity-nightly-cut')).toBeNull();
    });

    it('new facts no check held are counted, and the pass is never complete over them (K2)', () => {
        mountContinuity(continuity({}, { newFactsUnchecked: 7, complete: false }));
        expect(screen.getByTestId('continuity-nightly')).toHaveTextContent('not every fact was checked');
        expect(screen.getByTestId('continuity-nightly')).not.toHaveTextContent(/every (new )?fact checked/);
        // Beside the outcome, not in an entry's explanation, which the author may dismiss.
        expect(screen.queryByTestId('continuity-selection')).toBeNull();
        expect(screen.getByTestId('continuity-nightly-new-unchecked')).toHaveTextContent('so the check is not complete');
        // An entry passed over before counts as new as a whole when it is retried, so some of those counted may be old facts an
        // earlier pass read: neither "new" nor "not checked" is known of each of them, and neither is said.
        expect(screen.getByTestId('continuity-nightly-new-unchecked')).toHaveTextContent('may not have been checked: an entry had more facts to check than its check had room for');
        expect(screen.getByTestId('continuity-nightly-new-unchecked')).not.toHaveTextContent(/new fact/);
    });

    it('subjects passed over and still outstanding are counted, and the check is never complete while they are (D32)', () => {
        mountContinuity(continuity({}, { passedOverOutstanding: 3, complete: false }));
        expect(screen.getByTestId('continuity-nightly')).toHaveTextContent('not every fact was checked');
        expect(screen.getByTestId('continuity-nightly-outstanding')).toHaveTextContent('still to be checked');
    });

    it('entries saved before facts were read: their background reading is shown as "N of M read", and nothing over zero (D31, D32)', () => {
        mountContinuity(continuity({ backfill: { total: 40, read: 12, notRead: 1, waiting: 27 } }));
        expect(screen.getByTestId('continuity-backfill')).toHaveTextContent('12 of 40 read so far');
        expect(screen.getByTestId('continuity-backfill')).toHaveTextContent('could not be read');
    });

    it('5.H-b (issue #69 item 3): once nothing is left to read, the line says the reading finished, never "so far, in the background"', () => {
        mountContinuity(continuity({ backfill: { total: 40, read: 40, notRead: 0, waiting: 0 } }));
        expect(screen.getByTestId('continuity-backfill')).toHaveTextContent('40 of 40 read. Nothing is left to read.');
        expect(screen.getByTestId('continuity-backfill')).not.toHaveTextContent('so far');
        mountContinuity(continuity({ backfill: { total: 40, read: 39, notRead: 1, waiting: 0 } }));
        expect(screen.getAllByTestId('continuity-backfill').at(-1)).toHaveTextContent('could not be read');
    });

    it('5.H-b (issue #75 item 3): a cut read of the threads’ links is named', () => {
        const page = continuity();
        mountContinuity({ ...page, threads: { ...page.threads, linksCut: true } });
        expect(screen.getByTestId('thread-links-cut')).toHaveTextContent('no thread is marked as an unpaid setup');
    });

    it('a book with no such entries says nothing about them (rule 6: no claim over zero)', () => {
        mountContinuity(continuity());
        expect(screen.queryByTestId('continuity-backfill')).toBeNull();
    });

    it('a pass that passed subjects over says so (#62 item 3)', () => {
        mountContinuity(continuity({}, { parkedSubjects: 2, complete: false }));
        expect(screen.getByTestId('continuity-nightly')).toHaveTextContent('not every fact was checked');
        expect(screen.getByTestId('continuity-nightly-parked')).toBeInTheDocument();
        // #122: a page the model declined is passed over too, so the reasons name it.
        expect(screen.getByTestId('continuity-nightly-parked')).toHaveTextContent(/declined by the AI/);
    });
});

describe('the Facts page', () => {
    it('an empty fact set reads "not assessed"', () => {
        const page: FactsPage = { facts: [], counts: { PENDING: 0, CONFIRMED: 0, REJECTED: 0 }, offered: { ids: [], issuedAt: 0, token: '' }, nextCursor: null, sources: [], unknownKindEntries: 0 };
        render(
            <KeyboardShortcutProvider>
                <FactsReview workspaceSlug="ada" book={BOOK} initial={page} canEdit />
                <Toaster />
            </KeyboardShortcutProvider>,
        );
        expect(screen.getByText('Not assessed')).toBeInTheDocument();
    });
});

describe('the Continuity page’s settings (D35 addendum A)', () => {
    it('the deep check’s reading of the draft is off by default; an editor turns it on (one PUT), with a sentence saying it reads the draft and spends the same nightly budget', async () => {
        const { requests } = mockFetch({
            'PUT /api/w/ada/books/book_1/continuity/settings': { json: { deepReadsDraft: true } },
            'GET /api/w/ada/books/book_1/continuity': { json: continuity({ settings: { deepReadsDraft: true } }) },
        });
        mountContinuity(continuity());
        const box = screen.getByRole('checkbox', { name: /The nightly deep check reads the draft too/ });
        expect(box).not.toBeChecked();
        expect(screen.getByText(/also reads what the manuscript's scenes claim[^.]*\. It uses the same nightly budget/)).toBeInTheDocument();
        await act(async () => {
            fireEvent.click(box);
        });
        await waitFor(() => expect(requests.filter((r) => r.method === 'PUT').map((r) => r.body)).toEqual([{ deepReadsDraft: true }]));
        await waitFor(() => expect(screen.getByRole('checkbox', { name: /The nightly deep check reads the draft too/ })).toBeChecked());
    });

    it('a reader reads the setting and cannot change it', () => {
        mockFetch({});
        render(
            <KeyboardShortcutProvider>
                <ContinuityPage workspaceSlug="ada" book={BOOK} initial={continuity({ settings: { deepReadsDraft: true } })} canEdit={false} />
                <Toaster />
            </KeyboardShortcutProvider>,
        );
        expect(screen.queryByRole('checkbox', { name: /reads the draft too/ })).toBeNull();
        expect(screen.getByTestId('continuity-deep-reads-draft-state')).toHaveTextContent('on');
    });
});

describe('entries of a kind this version does not know (12.2)', () => {
    const LINE = 'Entries of a kind this version does not know: 4';

    it('the Continuity page says how many it left out', () => {
        mountContinuity(continuity({ unknownKindEntries: 4 }));
        expect(screen.getByTestId('unknown-kinds')).toHaveTextContent(LINE);
    });

    it('the Facts page says how many it left out', () => {
        const page: FactsPage = { facts: [], counts: { PENDING: 0, CONFIRMED: 0, REJECTED: 0 }, offered: { ids: [], issuedAt: 0, token: '' }, nextCursor: null, sources: [], unknownKindEntries: 4 };
        render(
            <KeyboardShortcutProvider>
                <FactsReview workspaceSlug="ada" book={BOOK} initial={page} canEdit />
                <Toaster />
            </KeyboardShortcutProvider>,
        );
        expect(screen.getByTestId('unknown-kinds')).toHaveTextContent(LINE);
    });
});
