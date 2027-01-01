/** @jest-environment node */
/**
 * The third holdout's committed similarities (`selection-semantic/third-scores.json`), and what the free comparison said
 * with them before anything was paid. A changed case, statement or arm turns one of these figures: then the paid run's
 * record no longer speaks about what the code does.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { runArm } from '@/lib/continuity/evals/selection/arms';
import { differingCases } from '@/lib/continuity/evals/selection/clean-false-alarms';
import { compareArms } from '@/lib/continuity/evals/selection/paired';
import { checkDetectionRecord, DETECTION_SAMPLES, detectionSpend, semanticPair, type DetectionRecord } from '@/lib/continuity/evals/selection/detection';
import { unexpectedPairs } from '@/lib/continuity/evals/selection/false-alarms';
import { runSemanticArm, shuffledScores } from '@/lib/continuity/evals/selection/semantic';
import { thirdCases, thirdCasesDigest } from '@/lib/continuity/evals/selection/third-cases';
import { recentPairs, thirdReport, thirdStop, thirdSummary } from '@/lib/continuity/evals/selection/third-report';
import { readThirdScores, thirdRunPair } from '@/lib/continuity/evals/selection/third-scores';

const scores = readThirdScores()!;
const cases = thirdCases();

describe('the third holdout’s similarities', () => {
    it('were made for these cases with the production model, so the paid run may select by them', () => {
        expect(scores.casesDigest).toBe(thirdCasesDigest(cases));
        expect(thirdRunPair(scores)).toMatchObject({ pair: { arms: ['TYPED', 'SEMANTIC'] } });
        expect(scores.teiImage).toMatch(/@sha256:[0-9a-f]{64}$/);
    });

    it('show seven more older pairs than the live selector, and as many recent ones', () => {
        const typed = runArm('TYPED', cases);
        const semantic = runSemanticArm(cases, scores, 'THIRD');
        const figures = [typed, semantic].map((r) => ({ older: r.byFamily.POSITIVE.recovered, recent: r.byFamily.IN_WINDOW.recovered, displaced: r.displaced }));
        expect(figures).toEqual([{ older: 38, recent: 24, displaced: 3_319 }, { older: 45, recent: 24, displaced: 6_556 }]);
        const paired = compareArms(cases.filter((c) => c.family === 'POSITIVE'), semantic.perCase, typed.perCase, 'byBook');
        expect(paired).toMatchObject({ both: 38, onlyA: 7, onlyB: 0, neither: 15, interval: [0.05, 0.2] });
        expect(Object.fromEntries(Object.entries(semantic.byKind).map(([kind, k]) => [kind, k.recovered]))).toEqual({ SECRET: 10, LOCATION: 10, POSSESSION: 6, ABILITY: 7, TRAIT: 9, PARAPHRASE: 3 });
        const paid = new Set(DETECTION_SAMPLES.THIRD().map((c) => c.id));
        const inPaid = (r: typeof typed | typeof semantic, family: string) => r.perCase.filter((c) => paid.has(c.id) && c.family === family).reduce((n, c) => n + c.recovered, 0);
        expect([typed, semantic].map((r) => [inPaid(r, 'POSITIVE'), inPaid(r, 'IN_WINDOW')])).toEqual([[20, 6], [27, 6]]);
    });

    it('choose the same call as the live selector wherever 25 or 60 facts are new, and another one everywhere else', () => {
        const differing = new Set(differingCases(cases, semanticPair(scores)).map((c) => c.id));
        const fresh = (c: (typeof cases)[number]) => c.facts.filter((f) => f.subjectId === c.target && f.arrivedAt > c.coveredThrough).length;
        expect(cases.filter((c) => fresh(c) >= 25).map((c) => differing.has(c.id))).toEqual(Array(60).fill(false));
        expect(cases.filter((c) => fresh(c) < 25).map((c) => differing.has(c.id))).toEqual(Array(60).fill(true));
    });

    it('are part of the gain and not all of it: shuffled, they show more than the live selector and fewer than in their own order', () => {
        // Five of the twenty seeds the roadmap records (27 to 31 of the 36 paid pairs).
        const paid = DETECTION_SAMPLES.THIRD().filter((c) => c.family !== 'CLEAN');
        const shown = Array.from({ length: 5 }, (_, i) => runSemanticArm(paid, shuffledScores(scores, i + 1), 'THIRD')).map((r) => r.byFamily.POSITIVE.recovered + r.byFamily.IN_WINDOW.recovered);
        expect([Math.min(...shown), Math.max(...shown)]).toEqual([27, 30]);
    });

    it('choose the same pairs when a fact is embedded as the product stores it, the name before the statement', () => {
        const named = JSON.parse(readFileSync(path.join(__dirname, '../../fixtures/selection-semantic/third-scores-named.json'), 'utf8')) as { scores: Record<string, number[]> };
        const few = cases.filter((c) => named.scores[c.id]);
        expect(few).toHaveLength(60);
        const overlaid = Object.fromEntries(
            few.map((c) => {
                const own = [...named.scores[c.id]];
                const row = c.facts.map((f, i) => (f.subjectId === c.target ? own.shift()! : scores.scores[c.id][i]));
                expect(own).toEqual([]);
                return [c.id, row];
            }),
        );
        // Wherever 25 or 60 facts are new no similarity is used (above), so these sixty are all there is to change.
        const [alone, asStored] = [scores, { ...scores, scores: { ...scores.scores, ...overlaid } }].map((s) => runSemanticArm(few, s, 'THIRD'));
        expect(asStored.perCase.map((c) => [c.id, c.recovered])).toEqual(alone.perCase.map((c) => [c.id, c.recovered]));
        expect(asStored.displaced).not.toBe(alone.displaced);
    });

    it('let the paid run be made', () => {
        expect(thirdStop(cases, DETECTION_SAMPLES.THIRD(), semanticPair(scores))).toEqual({ recent: { cases: 30, typed: 24, semantic: 24 }, differing: 42, paid: 42, reasons: [] });
    });
});

describe('run 53071662312 over the third holdout (1 January 2027): what docs/reasoning/ROADMAP.md says of it, "The paid run"', () => {
    const file = readFileSync(path.join(__dirname, '../../fixtures/selection-detection/run-53071662312.json'));
    const record = JSON.parse(file.toString('utf8')) as DetectionRecord;
    const sample = DETECTION_SAMPLES.THIRD();
    const pair = semanticPair(scores);
    const report = thirdReport(record.answers, sample, pair, recentPairs(cases, scores));
    const [typed, semantic] = report.arms;
    const spend = detectionSpend(record.answers, sample, pair);

    it('is the record the job printed, selected by these similarities, every call answered', () => {
        expect(createHash('sha256').update(file).digest('hex')).toBe('7adcff65892be2cbb661033c7d50ea722e0061d682a6f92bea3a32d03fbf1850');
        expect(checkDetectionRecord(record, scores)).toMatchObject({ ok: true, sample: 'THIRD' });
        expect(spend).toEqual({ calls: 84, tokensUsed: 496_288, costMicroUsd: 1_726_421 });
        expect(report.arms.map((a) => [a.arm, a.calls, a.failed, a.refusals])).toEqual([['TYPED', 42, 0, 0], ['SEMANTIC', 42, 0, 0]]);
    });

    it('meets all three parts of the rule fixed before it', () => {
        expect(report.verdict).toEqual({ verdict: 'ADOPT', moreFound: 'HOLDS', recentKept: 'HOLDS', noMoreFalse: 'HOLDS' });
        expect(thirdSummary(report, true, spend)).toContain('sample THIRD: ADOPT, all three conditions hold');
        expect(report.detected).toMatchObject({ missing: 0, asRead: { cases: 36, both: 26, onlyA: 7, onlyB: 0, neither: 3 } });
        expect([report.detected.asRead.difference!, ...report.detected.asRead.interval!].map((n) => Number(n.toFixed(2)))).toEqual([0.19, 0.08, 0.33]);
        expect(report.recent).toEqual({ cases: 30, typed: 24, semantic: 24 });
        expect(report.clear).toMatchObject({ missing: 0, asRead: { cases: 42, difference: 0, interval: [0, 0] } });
        expect(report.planted).toEqual({ typed: 0, semantic: 0, pairs: [] });
    });

    it('finds every pair it is shown, in both arms, and flags nothing else', () => {
        expect([typed, semantic].map((a) => [a.shown, a.detected, a.byFamily])).toEqual([
            [26, 26, { POSITIVE: { shown: 20, detected: 20 }, IN_WINDOW: { shown: 6, detected: 6 } }],
            [33, 33, { POSITIVE: { shown: 27, detected: 27 }, IN_WINDOW: { shown: 6, detected: 6 } }],
        ]);
        expect([typed, semantic].map((a) => Object.entries(a.byKind).map(([kind, k]) => `${kind} ${k.detected}`))).toEqual([
            ['SECRET 5', 'LOCATION 5', 'POSSESSION 5', 'ABILITY 2', 'TRAIT 3', 'PARAPHRASE 0'],
            ['SECRET 5', 'LOCATION 5', 'POSSESSION 5', 'ABILITY 4', 'TRAIT 5', 'PARAPHRASE 3'],
        ]);
        expect(unexpectedPairs(record.answers, sample, pair)).toEqual([]);
        expect(report.clean.arms.map((a) => a.highestShare.toFixed(2))).toEqual(['0.07', '0.07']);
    });
});
