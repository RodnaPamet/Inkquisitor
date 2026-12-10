/**
 * The embedding calibration's report (7.4; D41, issue #89): it measures, it never guesses. A model that separates the
 * set gets the interval of thresholds that holds; one that does not gets no proposal; an empty class is not assessed
 * (rule 6); and the latency gate fails above its budget.
 */
import {
    calibrationSet,
    cosine,
    EMBED_QUERY_P95_BUDGET_MS,
    latencyVerdict,
    percentile,
    thresholdVerdict,
    TOP_K_RECALL_TARGET,
    topKReport,
} from '@/lib/ai/embeddings/calibration';
import { cosineThresholdsFor } from '@/lib/interview/dedupe-thresholds';

describe('the calibration set', () => {
    it('parses, and holds both labels in both target classes and retrieval cases with distractors', () => {
        const set = calibrationSet();
        for (const sameTarget of [true, false]) {
            for (const label of ['MATCH', 'DISTINCT'] as const) expect(set.pairs.some((p) => p.sameTarget === sameTarget && p.label === label)).toBe(true);
        }
        expect(set.retrieval.every((c) => c.relevant.length > 0 && c.distractors.length > 0)).toBe(true);
    });
});

describe('the threshold verdict', () => {
    it('separates: the interval runs from the highest near miss to the lowest paraphrase', () => {
        const v = thresholdVerdict([
            { label: 'MATCH', score: 0.93 },
            { label: 'MATCH', score: 0.97 },
            { label: 'DISTINCT', score: 0.81 },
            { label: 'DISTINCT', score: 0.88 },
        ]);
        expect(v).toMatchObject({ status: 'SEPARATES', interval: [0.88, 0.93] });
        if (v.status === 'SEPARATES') expect(v.midpoint).toBeCloseTo(0.905);
    });

    it('overlaps: no threshold is proposed, and the cost at the midpoint is counted', () => {
        const v = thresholdVerdict([
            { label: 'MATCH', score: 0.8 },
            { label: 'MATCH', score: 0.95 },
            { label: 'DISTINCT', score: 0.9 },
        ]);
        expect(v).toMatchObject({ status: 'OVERLAPS', missedAtMidpoint: 1, mergedAtMidpoint: 1 });
        expect(v).not.toHaveProperty('midpoint');
    });

    it('a class with no paraphrase or no near miss is not assessed, never "separates"', () => {
        expect(thresholdVerdict([{ label: 'MATCH', score: 0.99 }])).toEqual({ status: 'NOT_ASSESSED', matches: 1, distincts: 0 });
        expect(thresholdVerdict([])).toMatchObject({ status: 'NOT_ASSESSED' });
    });
});

describe('top-k and latency', () => {
    it('reports recall at each k and the smallest k reaching the target', () => {
        const r = topKReport([
            { ranked: ['x', 'a', 'y', 'b'], relevant: ['a', 'b'] },
            { ranked: ['c', 'z'], relevant: ['c'] },
        ]);
        expect(r.recallAt[1]).toBeCloseTo(1 / 3);
        expect(r.recallAt[2]).toBeCloseTo(2 / 3);
        expect(r.recallAt[4]).toBe(1);
        expect(r.smallestK).toBe(4);
        expect(TOP_K_RECALL_TARGET).toBeLessThanOrEqual(1);
        expect(topKReport([])).toEqual({ recallAt: {}, smallestK: null, cases: 0 });
    });

    it('gates on the p95 against the budget, and says NOT CHECKED with no sample', () => {
        expect(percentile([5, 1, 3, 2, 4], 50)).toBe(3);
        expect(latencyVerdict(Array.from({ length: 100 }, (_, i) => i))).toMatchObject({ status: 'PASS', p95: 94 });
        expect(latencyVerdict([...Array.from({ length: 90 }, () => 10), ...Array.from({ length: 10 }, () => EMBED_QUERY_P95_BUDGET_MS + 1)])).toMatchObject({ status: 'FAIL' });
        expect(latencyVerdict([])).toEqual({ status: 'NOT_CHECKED', samples: 0 });
    });

    it('cosine refuses vectors it cannot compare', () => {
        expect(cosine([1, 0], [1, 0])).toBe(1);
        expect(() => cosine([1], [1, 0])).toThrow('CALIBRATION_DIMENSIONS');
        expect(() => cosine([0, 0], [1, 0])).toThrow('CALIBRATION_ZERO_VECTOR');
    });
});

describe('nothing is calibrated by this change', () => {
    it('the production revision still reads the uncalibrated default until a reviewed row lands', () => {
        // The production model's revision is the deployment's (its TEI revision is a configured value); any revision
        // without a reviewed row or an operator entry reads the default and says so.
        expect(cosineThresholdsFor('nomic-embed-text-v1.5@any:d768:p00000000', undefined).source).toBe('UNCALIBRATED_DEFAULT');
    });
});
