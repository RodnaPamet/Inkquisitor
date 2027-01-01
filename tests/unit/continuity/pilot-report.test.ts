/** The nightly check's pilot report (reasoning roadmap I5.1; package KC2): counts by book, pass and size, and nothing over nothing. */
import { pilotReport, pilotReportLines, type ReportRun } from '@/lib/continuity/pilot-report';

let n = 0;
const run = (bookKey: string, outcome: string, factsRead: number, over: Partial<ReportRun> = {}): ReportRun => {
    n++;
    return { bookKey, runId: `run-${n}`, outcome, createdAt: new Date(1_700_000_000_000 + n * 1_000), factsRead, subjectsCovered: 2, callsMade: 1, costMicroUsd: 100, metrics: {}, ...over };
};
const report = (runs: ReportRun[], proposals: Array<{ runId: string; status: string; count: number }> = [], dismissals = new Map<string, number>()) => pilotReport({ runs, proposals, dismissals, truncated: false });

describe('the pilot report', () => {
    it('counts nights to finish a pass, its cost and its cuts; a night with no work belongs to no pass', () => {
        const r = report([
            run('a', 'PAGED', 900, { metrics: { subjectFactsCut: 40, selection: { witnessPairsShown: 3 } } }),
            run('a', 'NIGHTLY_CAP', 950, { metrics: { ruleGroupCut: 5 } }),
            run('a', 'OK', 950, { metrics: { subjectFactsCut: 10, ruleGroupCut: 5, factsCut: true, draftFactsCut: 2 } }),
            run('a', 'NOTHING_NEW', 950, { callsMade: 0, costMicroUsd: 0 }),
            run('a', 'BOOK_READ_ONLY', 0, { callsMade: 0, costMicroUsd: 0 }),
            run('a', 'PAGED', 960),
        ]);
        expect(r.books).toHaveLength(1);
        expect(r.books[0].skippedNights).toBe(2);
        const [first, second] = r.books[0].passes;
        expect(first).toMatchObject({ nights: 3, finished: true, band: '401-1500', facts: 950, calls: 3, costMicroUsd: 300, witnessPairs: 3, stops: { PAGED: 1, NIGHTLY_CAP: 1 }, cuts: { read: true, entryFacts: 50, ruleFacts: 5, draftFacts: 2 } });
        expect(second).toMatchObject({ nights: 1, finished: false });
        // An unfinished pass never shortens the median.
        expect(r.bands).toEqual([expect.objectContaining({ band: '401-1500', passes: 2, finished: 1, medianNights: 3, medianCostMicroUsd: 300, cutShare: { read: 0.5, entry: 0.5, rules: 0.5, draft: 0.5 } })]);
    });

    it('says how the calls of entries past one call were filled, by the codes the check writes and no other', () => {
        const r = report([
            run('a', 'PAGED', 900, { callsMade: 2, metrics: { selection: { witnessPairsShown: 3, fill: { BY_MEANING: 1, DRAFT_FACTS: 1 } } } }),
            run('a', 'OK', 900, { metrics: { selection: { witnessPairsShown: 0, fill: { BY_MEANING: 1, 'Ada’s secret': 4, READ_FAILED: -1 } } } }),
            // A night from before: no such count, and none is invented.
            run('b', 'OK', 900, { metrics: { selection: { witnessPairsShown: 2 } } }),
        ]);
        expect(r.books.map((b) => b.passes[0].fills)).toEqual([{ BY_MEANING: 2, DRAFT_FACTS: 1 }, {}]);
        expect(r.totals.fills).toEqual({ BY_MEANING: 2, DRAFT_FACTS: 1 });
        const text = pilotReportLines(r).join('\n');
        expect(text).toContain('Calls of entries past one call, by how their rest was filled: BY_MEANING 2, DRAFT_FACTS 1.');
        expect(text).toContain('rest filled none');
        expect(text).not.toContain('secret');
    });

    it('counts the pairs and the cut entries of nights that made a call: a night stopped before its first sent none of its plan', () => {
        const planned = { subjectFactsCut: 200, selection: { witnessPairsShown: 40 } };
        const capped = () => run('a', 'NIGHTLY_CAP', 300, { callsMade: 0, costMicroUsd: 0, metrics: planned });
        const [pass] = report([capped(), capped(), run('a', 'OK', 300, { metrics: planned })]).books[0].passes;
        // The two capped nights are still nights the pass took: the author waited for them.
        expect(pass).toMatchObject({ nights: 3, calls: 1, witnessPairs: 40, cuts: { entryFacts: 200 }, stops: { NIGHTLY_CAP: 2 } });
    });

    it('usefulness is over DECIDED proposals only: open ones and settled ones are neither useful nor useless', () => {
        const a = run('a', 'OK', 50);
        const r = report([a], [{ runId: a.runId, status: 'PENDING', count: 5 }, { runId: a.runId, status: 'KEPT', count: 1 }, { runId: a.runId, status: 'INVALIDATED', count: 2 }, { runId: a.runId, status: 'REJECTED', count: 1 }, { runId: a.runId, status: 'BIBLE_GONE', count: 4 }, { runId: a.runId, status: 'SETTLED_WITH_ANOTHER', count: 7 }], new Map([['a', 2]]));
        expect(r.totals.usefulShare).toBe(0.75);
        expect(r.totals.dismissals).toBe(2);
    });

    it.each(['BOOK_READ_ONLY', 'BOOK_DELETED', 'NO_ACTOR'])('a night stopped %s after it paid for a call is a night of its pass, with its cost and its proposals', (outcome) => {
        const [stopped, done] = [run('a', outcome, 50, { costMicroUsd: 300 }), run('a', 'OK', 50, { costMicroUsd: 300 })];
        const r = report([stopped, done], [{ runId: stopped.runId, status: 'PENDING', count: 4 }]);
        expect(r.books[0]).toMatchObject({ skippedNights: 0, passes: [{ nights: 2, finished: true, calls: 2, costMicroUsd: 600, proposals: { PENDING: 4 }, stops: { [outcome]: 1 } }] });
        expect(r.totals.costMicroUsd).toBe(600);
    });

    it('"Fix the draft" is an answer, that the contradiction is real; a mismatch that settled before anybody answered is not', () => {
        const a = run('a', 'OK', 50);
        const r = report([a], [{ runId: a.runId, status: 'FIX_PENDING', count: 6 }, { runId: a.runId, status: 'FIXED', count: 3 }, { runId: a.runId, status: 'REJECTED', count: 1 }, { runId: a.runId, status: 'DRAFT_CHANGED', count: 5 }]);
        expect(r.totals.usefulShare).toBe(0.9);
        expect(report([a], [{ runId: a.runId, status: 'DRAFT_CHANGED', count: 5 }]).totals.usefulShare).toBeNull();
    });

    it('nothing decided, no finished pass and no book at all are NOT ASSESSED, never 0 % or 100 %', () => {
        const a = run('a', 'PAGED', 50);
        const r = report([a], [{ runId: a.runId, status: 'PENDING', count: 1 }]);
        expect(r.bands[0]).toMatchObject({ usefulShare: null, medianNights: null, medianCostMicroUsd: null });
        expect(pilotReportLines(r).join('\n')).toMatch(/useful not assessed/);
        expect(pilotReportLines(report([]))).toEqual(['No book has a finished run: not assessed.']);
    });

    it('carries no id: neither the report nor its lines name a book, a run or a workspace', () => {
        const a = run('book-secret-id', 'OK', 50);
        const r = report([a], [{ runId: a.runId, status: 'KEPT', count: 1 }]);
        expect(JSON.stringify(r) + pilotReportLines(r).join('\n')).not.toMatch(/book-secret-id|run-\d/);
    });
});
