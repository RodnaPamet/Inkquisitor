/**
 * What the selection benchmark measures besides pairs (reasoning roadmap, "Measure the whole cost"): the paired interval,
 * the work of planning against the newest-first plan, and the production price of a call. Counted, never timed.
 */
import { runArms } from '@/lib/continuity/evals/selection/arms';
import { compareArms, pairedComparison, type PairedValue } from '@/lib/continuity/evals/selection/paired';
import { halvingLength, REAL_COSTING } from '@/lib/continuity/evals/selection/real-cost';
import { planWork } from '@/lib/continuity/evals/selection/work';
import { replayPass } from '@/lib/continuity/evals/selection/pipeline';
import { splitCases } from '@/lib/continuity/evals/selection/cases';

describe('the paired interval', () => {
    const values = (n: number, a: (i: number) => number, b: (i: number) => number, cluster = (i: number) => `c${i}`): PairedValue[] => Array.from({ length: n }, (_, i) => ({ cluster: cluster(i), a: a(i), b: b(i), of: 1 }));

    it('counts each case once, by which arm scored it', () => {
        expect(pairedComparison([...values(3, () => 1, () => 1), ...values(2, () => 1, () => 0), ...values(1, () => 0, () => 1), ...values(4, () => 0, () => 0)])).toMatchObject({ cases: 10, both: 3, onlyA: 2, onlyB: 1, neither: 4 });
    });

    it('holds zero where the arms are even, not where one always wins, and is the same on every run', () => {
        const even = pairedComparison(values(40, (i) => i % 2, (i) => (i + 1) % 2));
        expect(even.difference).toBe(0);
        expect(even.interval![0]).toBeLessThan(0);
        expect(even.interval![1]).toBeGreaterThan(0);
        expect(pairedComparison(values(40, () => 1, () => 0)).interval).toEqual([1, 1]);
        expect(pairedComparison(values(40, (i) => i % 2, (i) => (i + 1) % 2))).toEqual(even);
    });

    it('resamples whole clusters: twenty copies of one text are one observation, not twenty', () => {
        const a = (i: number) => (i < 20 ? 1 : 0);
        const alone = pairedComparison(values(40, a, () => 0));
        const copies = pairedComparison(values(40, a, () => 0, (i) => (i < 20 ? 'one text' : `c${i}`)));
        expect(copies.difference).toBe(alone.difference);
        expect(copies.clusters).toBe(21);
        const width = (x: typeof alone) => x.interval![1] - x.interval![0];
        expect(width(copies)).toBeGreaterThan(2 * width(alone));
    });

    it('by text counts the texts, by book the books: the published interval of the typed selector over the same-predicate arm', () => {
        const cases = splitCases('holdout');
        const positive = cases.filter((c) => c.family === 'POSITIVE');
        const [typed, same] = runArms(['TYPED', 'SAME_PREDICATE'], cases);
        const row = (cluster: 'byBook' | 'byText') => {
            const p = compareArms(positive, typed.perCase, same.perCase, cluster);
            return [p.onlyA, p.onlyB, p.cases, p.clusters, ...p.interval!.map((n) => Number(n.toFixed(2)))];
        };
        // docs/reasoning/ROADMAP.md, I1: sixty cases written from 36 pairs of sentences.
        expect(row('byBook')).toEqual([34, 0, 60, 60, 0.45, 0.68]);
        expect(row('byText')).toEqual([34, 0, 60, 36, 0.38, 0.78]);
    });

    it('says nothing of nothing: no case to score is not a difference of zero', () => {
        expect(pairedComparison([{ cluster: 'c', a: 0, b: 0, of: 0 }])).toMatchObject({ cases: 0, difference: null, interval: null });
    });
});

describe('the work of planning one entry of 4,000 facts, against the newest-first plan of the same entry', () => {
    it('reads every statement once, and judges a pair only where two facts share a word and a related predicate', () => {
        const row = (fresh: number) => [planWork('NEWEST_FIRST', 4_000, fresh), planWork('TYPED', 4_000, fresh)].map((w) => [w.arrivalReads, w.statementReads, w.pairsJudged]);
        expect(row(1)).toEqual([[7_998, 0, 0], [28_351, 4_000, 533]]);
        expect(row(60)).toEqual([[7_998, 0, 0], [263_138, 4_000, 31_984]]);
        // All new: a first pass over the largest entry a read can return. An exhaustive comparison would judge 7,998,000.
        expect(row(4_000)).toEqual([[7_998, 0, 0], [6_131_456, 4_000, 1_124_320]]);
    });

    it('grows with the entry when little is new, and with its square only when all of it is', () => {
        const pairs = (facts: number, fresh: number) => planWork('TYPED', facts, fresh).pairsJudged;
        expect(pairs(4_000, 60) / pairs(2_000, 60)).toBeLessThan(2.2);
        expect(pairs(4_000, 4_000) / pairs(2_000, 2_000)).toBeGreaterThan(3.5);
    });
});

describe('the production price of a call', () => {
    it('a full call of the first set’s short facts fits, and one of facts of 123 characters is halved', () => {
        const replays = splitCases('dev').map((c) => replayPass(c, { costing: REAL_COSTING }));
        const calls = replays.flatMap((r) => r.nightly.flatMap((n) => n.calls));
        expect(calls.filter((c) => c.facts === 100).length).toBeGreaterThan(50);
        expect(Math.max(...calls.map((c) => c.worstCase))).toBeLessThanOrEqual(REAL_COSTING.budget);
        expect(replays.reduce((n, r) => n + r.factsSent, 0)).toBe(6_759);
        expect(halvingLength(100)).toBe(123);
    });
});
