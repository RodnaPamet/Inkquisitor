/**
 * The THIRD sample's run, end to end and before its similarities exist: TYPED against SEMANTIC, asked, recorded, replayed and
 * judged. The third holdout itself is NOT here: `third-cases` is replaced by the fresh holdout, a set both arms have already
 * been run on, with its committed similarities, so nothing below says a word about the unseen set.
 */
jest.mock('@/lib/continuity/evals/selection/third-cases', () => {
    const actual = jest.requireActual('@/lib/continuity/evals/selection/third-cases');
    const fresh = jest.requireActual('@/lib/continuity/evals/selection/fresh-cases');
    const cases = fresh.freshCases();
    const sample = actual.thirdPaidSample(cases);
    return { ...actual, thirdCases: () => cases, thirdCasesDigest: fresh.freshCasesDigest, thirdPaidSample: () => sample };
});

import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
    armPairFor,
    checkDetectionRecord,
    DETECTION_SAMPLES,
    detectionAnswers,
    detectionCalls,
    detectionRecord,
    detectionSpend,
    gradeDetection,
    scoresDigest,
    semanticPair,
    targetCall,
    type DetectionRecord,
} from '@/lib/continuity/evals/selection/detection';
import { armFreeCostBound, detectionCost } from '@/lib/continuity/evals/selection/detection-cost';
import { errandOf, freshCases } from '@/lib/continuity/evals/selection/fresh-cases';
import type { SemanticScores } from '@/lib/continuity/evals/selection/semantic';
import { recentPairs, thirdReport } from '@/lib/continuity/evals/selection/third-report';
import { thirdPreCheck } from '@/lib/continuity/evals/selection/third-rule';
import { thirdRunPair } from '@/lib/continuity/evals/selection/third-scores';
import type { ExtractResult, FactExtractor } from '@/lib/sources/extractor';

const scores = JSON.parse(readFileSync(path.join(__dirname, '../../fixtures/selection-semantic/fresh-scores.json'), 'utf8')) as SemanticScores;
const sample = DETECTION_SAMPLES.THIRD();
const pair = semanticPair(scores);
const recent = recentPairs(freshCases(), scores);

describe('what a THIRD run selects by', () => {
    it('is the semantic arm against the live selector, and never the live selector under the other’s name', () => {
        expect(armPairFor('THIRD', scores).arms).toEqual(['TYPED', 'SEMANTIC']);
        expect(armPairFor('FRESH', scores)).toEqual({ arms: ['NEWEST_FIRST', 'TYPED'], scores: null });
        const c = sample[0];
        expect(() => targetCall(c, 'SEMANTIC')).toThrow('SEMANTIC_SCORES_MISSING');
        // One older fact with no score: the benchmark's arm would select as TYPED; here it is refused.
        const row = [...scores.scores[c.id]];
        row[c.facts.findIndex((f) => f.arrivedAt <= c.coveredThrough)] = -1;
        const holed = { ...scores, scores: { ...scores.scores, [c.id]: row } };
        expect(() => targetCall(c, 'SEMANTIC', holed)).toThrow(`SEMANTIC_SCORES_MISSING: case ${c.id}`);
        expect(() => armPairFor('THIRD', holed)).toThrow('SEMANTIC_SCORES_MISSING');
        for (const x of sample) {
            const [typed, semantic] = (['TYPED', 'SEMANTIC'] as const).map((arm) => new Set(targetCall(x, arm, scores)!.map((f) => f.id)));
            expect([x.id, semantic.size, [...semantic].some((id) => !typed.has(id))]).toEqual([x.id, typed.size, true]);
        }
    });

    it('is refused when it is not there, was made with another model, or for other cases', () => {
        expect(thirdRunPair(null)).toEqual({ refusal: expect.stringContaining('third-scores.json is not there') });
        expect(thirdRunPair({ ...scores, model: 'another' })).toEqual({ refusal: expect.stringContaining('(model)') });
        expect(thirdRunPair({ ...scores, casesDigest: '0'.repeat(64) })).toEqual({ refusal: expect.stringContaining('SEMANTIC_SCORES_STALE') });
        expect(thirdRunPair({ ...scores, statementsDigest: '0'.repeat(64) })).toEqual({ refusal: expect.stringContaining('SEMANTIC_SCORES_STALE') });
        expect(thirdRunPair(scores)).toMatchObject({ pair: { arms: ['TYPED', 'SEMANTIC'] } });
    });

    it('is asked of the model no call before: a run with no similarities ends before its first', async () => {
        let asked = 0;
        const checker: FactExtractor = { extract: async (): Promise<ExtractResult> => (asked++, { ok: true, output: { contradictions: [] }, tokensUsed: 1, costMicroUsd: 1, callIds: [] }) };
        await expect(detectionRecord(checker, 'm', 'THIRD')).rejects.toThrow('SEMANTIC_SCORES_MISSING');
        await expect(detectionRecord(checker, 'm', 'THIRD', new Date(), undefined, { ...scores, casesDigest: '0'.repeat(64) })).rejects.toThrow('SEMANTIC_SCORES_STALE');
        expect(asked).toBe(0);
    });

    it('costs no more than the price fixed without looking at any arm', () => {
        const [real, most] = [detectionCost(sample, undefined, pair), armFreeCostBound(sample, 2)];
        expect(real.calls).toBe(detectionCalls(sample, pair).length);
        expect(real.calls).toBeLessThanOrEqual(most.calls);
        expect(real.needed).toBeLessThanOrEqual(most.needed);
        expect(real.needed).toBeGreaterThan(0.9 * most.needed);
    });
});

describe('a THIRD record', () => {
    it('names its similarities, is replayed with them, and is refused with others or with none', async () => {
        const record = await detectionRecord(null, null, 'THIRD', new Date('2026-12-31T00:00:00Z'), undefined, scores);
        expect(record.sample.scores).toBe(scoresDigest(scores));
        expect(record.answers.map((a) => a.arm)).toEqual(sample.flatMap(() => ['TYPED', 'SEMANTIC']));
        const check = checkDetectionRecord(record, scores);
        expect(check).toMatchObject({ ok: true, sample: 'THIRD' });
        if (check.ok) expect(check.arms).toEqual(gradeDetection(record.answers, sample, pair));
        for (const other of [null, { ...scores, revision: 'another' }]) expect(checkDetectionRecord(record, other)).toMatchObject({ ok: false, reason: 'SCORES_CHANGED' });
        expect(checkDetectionRecord({ ...record, sample: { hash: record.sample.hash } }, scores)).toMatchObject({ ok: false, reason: 'SCORES_CHANGED' });
        // A record of another sample has none, and needs none.
        const fresh = await detectionRecord(null, null, 'FRESH');
        expect(fresh.sample).toEqual({ hash: fresh.sample.hash });
        expect(checkDetectionRecord(fresh, scores)).toMatchObject({ ok: true, sample: 'FRESH' });
    });
});

describe('the report', () => {
    /** The reference checker's answers with `flags` pairs of two errands added to an arm's answer in its first cases. */
    const flagged = (answers: DetectionRecord['answers'], arm: 'TYPED' | 'SEMANTIC', cases: number): DetectionRecord['answers'] =>
        answers.map((a) => {
            const at = sample.findIndex((c) => c.id === a.caseId);
            if (a.arm !== arm || at >= cases) return a;
            const call = targetCall(sample[at], arm, scores)!;
            const [first, second] = call.map((f, i) => (errandOf(f.statement) ? i + 1 : 0)).filter((i) => i > 0);
            return { ...a, output: { contradictions: [...(a.output as { contradictions: unknown[] }).contradictions, { first, second, kind: 'OTHER' }] } };
        });

    it('adopts where a perfect reader finds more older pairs by it and one recent pair of thirty is lost', async () => {
        expect(recent).toEqual({ cases: 30, typed: 23, semantic: 22 });
        expect(thirdPreCheck(recent)).toBe('PAY');
        const answers = await detectionAnswers('reference', sample, undefined, pair);
        const r = thirdReport(answers, sample, pair, recent);
        expect(r.verdict).toEqual({ verdict: 'ADOPT', moreFound: 'HOLDS', recentKept: 'HOLDS', noMoreFalse: 'HOLDS' });
        const [typed, semantic] = r.arms;
        expect([typed.arm, semantic.arm]).toEqual(['TYPED', 'SEMANTIC']);
        // (a) is SEMANTIC: what it alone found is the gain, not the loss.
        expect(r.detected.onlyA - r.detected.onlyB).toBe(semantic.detected - typed.detected);
        expect(semantic.detected).toBeGreaterThan(typed.detected);
        expect(r.clean).toMatchObject({ cases: sample.length, differing: sample.length, compared: sample.length });
        expect(detectionSpend(answers, sample, pair)).toBeNull();
    });

    it('does not when the arm flags errands the live selector does not, wherever in the sample they are', async () => {
        const answers = await detectionAnswers('reference', sample, undefined, pair);
        const verdict = (arm: 'TYPED' | 'SEMANTIC', cases: number) => thirdReport(flagged(answers, arm, cases), sample, pair, recent).verdict;
        expect(verdict('SEMANTIC', 1)).toMatchObject({ verdict: 'NOT', moreFound: 'HOLDS', noMoreFalse: 'NOT_SETTLED' });
        expect(verdict('SEMANTIC', 6)).toMatchObject({ verdict: 'NOT', noMoreFalse: 'DOES_NOT_HOLD' });
        expect(verdict('TYPED', 6)).toMatchObject({ verdict: 'ADOPT', noMoreFalse: 'HOLDS' });
    });

    it('does not when the model finds nothing, or answers too little', async () => {
        const silent = sample.flatMap((c) => pair.arms.map((arm) => ({ caseId: c.id, arm, output: { contradictions: [] } })));
        expect(thirdReport(silent, sample, pair, recent).verdict).toEqual({ verdict: 'NOT', moreFound: 'DOES_NOT_HOLD', recentKept: 'HOLDS', noMoreFalse: 'HOLDS' });
        const answers = await detectionAnswers('reference', sample, undefined, pair);
        const half = answers.filter((a) => sample.findIndex((c) => c.id === a.caseId) < sample.length / 2);
        expect(thirdReport(half, sample, pair, recent).verdict).toMatchObject({ verdict: 'NOT', moreFound: 'NOT_SETTLED', noMoreFalse: 'NOT_SETTLED' });
    });
});
