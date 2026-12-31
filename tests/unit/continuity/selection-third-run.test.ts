/**
 * The THIRD sample's run, end to end and before its similarities exist: TYPED against SEMANTIC, asked, recorded, replayed and
 * judged. The third holdout itself is NOT here: `third-cases` is replaced by the fresh holdout, a set both arms have already
 * been run on, with its committed similarities, so nothing below says a word about the unseen set.
 */
jest.mock('@/lib/continuity/evals/selection/third-cases', () => {
    const actual = jest.requireActual('@/lib/continuity/evals/selection/third-cases');
    const fresh = jest.requireActual('@/lib/continuity/evals/selection/fresh-cases');
    const cases = fresh.freshCases();
    // The paid sample's 30, 6 and 6 in its order. The fresh holdout has too few cases with one or six new facts, so the rest are others.
    const few = new Set(actual.thirdPaidSample(cases).map((c: SelectionCase) => c.id));
    const fewFirst = (xs: SelectionCase[], n: number) => [...xs.filter((c) => few.has(c.id)), ...xs.filter((c) => !few.has(c.id))].slice(0, n);
    const of = (family: string) => cases.filter((c: SelectionCase) => c.family === family) as SelectionCase[];
    const kinds = [0, 1, 2, 3, 4, 5];
    const perKind = (family: string, n: number) => kinds.flatMap((k) => fewFirst(of(family).filter((_, i) => i % 6 === k), n));
    const sample = [...perKind('POSITIVE', 5), ...perKind('IN_WINDOW', 1), ...fewFirst(of('CLEAN'), 6)];
    return { ...actual, thirdCases: () => cases, thirdCasesDigest: fresh.freshCasesDigest, thirdPaidSample: () => sample };
});

import { readFileSync } from 'node:fs';
import type { SelectionCase } from '@/lib/continuity/evals/selection/cases';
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
import { differingCases } from '@/lib/continuity/evals/selection/clean-false-alarms';
import { armFreeCostBound, detectionCost } from '@/lib/continuity/evals/selection/detection-cost';
import { errandOf, freshCases } from '@/lib/continuity/evals/selection/fresh-cases';
import type { SemanticScores } from '@/lib/continuity/evals/selection/semantic';
import { notesKey, plantedFlags, readThirdLabels, thirdLabelRows, thirdLabelSheet } from '@/lib/continuity/evals/selection/third-labels';
import { recentPairs, thirdReport, thirdStop, thirdStopLine, thirdSummary } from '@/lib/continuity/evals/selection/third-report';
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
        let differing = 0;
        for (const x of sample) {
            const [typed, semantic] = (['TYPED', 'SEMANTIC'] as const).map((arm) => new Set(targetCall(x, arm, scores)!.map((f) => f.id)));
            expect([x.id, semantic.size]).toEqual([x.id, typed.size]);
            if ([...semantic].some((id) => !typed.has(id))) differing++;
        }
        expect(differing).toBe(differingCases(sample, pair).length);
        expect([sample.length, differing]).toEqual([42, 37]);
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
        const answers = await detectionAnswers('reference', sample, undefined, pair);
        const r = thirdReport(answers, sample, pair, recent);
        expect(r.verdict).toEqual({ verdict: 'ADOPT', moreFound: 'HOLDS', recentKept: 'HOLDS', noMoreFalse: 'HOLDS' });
        const [typed, semantic] = r.arms;
        expect([typed.arm, semantic.arm]).toEqual(['TYPED', 'SEMANTIC']);
        // (a) is SEMANTIC: what it alone found is the gain, not the loss.
        expect(r.detected.asRead.onlyA - r.detected.asRead.onlyB).toBe(semantic.detected - typed.detected);
        expect(semantic.detected).toBeGreaterThan(typed.detected);
        expect(r.clean).toMatchObject({ cases: 42, differing: 37, compared: 37 });
        expect(detectionSpend(answers, sample, pair)).toBeNull();
    });

    it('does not when the arm flags errands the live selector does not, wherever in the sample they are', async () => {
        const answers = await detectionAnswers('reference', sample, undefined, pair);
        const verdict = (arm: 'TYPED' | 'SEMANTIC', cases: number) => thirdReport(flagged(answers, arm, cases), sample, pair, recent).verdict;
        expect(verdict('SEMANTIC', 1)).toMatchObject({ verdict: 'NOT', moreFound: 'HOLDS', noMoreFalse: 'NOT_SETTLED' });
        expect(verdict('SEMANTIC', 6)).toMatchObject({ verdict: 'NOT', noMoreFalse: 'DOES_NOT_HOLD' });
        expect(verdict('TYPED', 6)).toMatchObject({ verdict: 'ADOPT', noMoreFalse: 'HOLDS' });
    });

    it('does not when the model finds nothing', () => {
        const silent = sample.flatMap((c) => pair.arms.map((arm) => ({ caseId: c.id, arm, output: { contradictions: [] } })));
        expect(thirdReport(silent, sample, pair, recent).verdict).toEqual({ verdict: 'NOT', moreFound: 'DOES_NOT_HOLD', recentKept: 'HOLDS', noMoreFalse: 'HOLDS' });
    });

    it('never adopts on a run cut short, however good the answers so far: 30, 35 and 36 cases, or one failed call', async () => {
        const answers = await detectionAnswers('reference', sample, undefined, pair);
        const first = (n: number) => thirdReport(answers.filter((a) => sample.findIndex((c) => c.id === a.caseId) < n), sample, pair, recent);
        // The order of the paid sample: 30 older pairs, 6 recent ones, 6 clean cases.
        expect([30, 35, 36, 42].map((n) => first(n).verdict)).toEqual([
            { verdict: 'NOT', moreFound: 'NOT_SETTLED', recentKept: 'HOLDS', noMoreFalse: 'NOT_SETTLED' },
            { verdict: 'NOT', moreFound: 'NOT_SETTLED', recentKept: 'HOLDS', noMoreFalse: 'NOT_SETTLED' },
            { verdict: 'NOT', moreFound: 'HOLDS', recentKept: 'HOLDS', noMoreFalse: 'NOT_SETTLED' },
            { verdict: 'ADOPT', moreFound: 'HOLDS', recentKept: 'HOLDS', noMoreFalse: 'HOLDS' },
        ]);
        expect(first(30).detected).toMatchObject({ missing: 6, missingNeeded: 6 });
        expect(first(36).clear).toMatchObject({ missing: 6, missingNeeded: 6 });
        const failing = (at: number, arm: 'TYPED' | 'SEMANTIC') => thirdReport(answers.map((a) => (a.caseId === sample[at].id && a.arm === arm ? { ...a, output: null, failure: 'TIMEOUT' } : a)), sample, pair, recent);
        for (const arm of pair.arms as readonly ['TYPED', 'SEMANTIC']) {
            // An older case: the pairs found stand even so, and the flag it might have raised does not.
            expect(failing(0, arm).verdict).toEqual({ verdict: 'NOT', moreFound: 'HOLDS', recentKept: 'HOLDS', noMoreFalse: 'NOT_SETTLED' });
            expect(failing(0, arm).clear.atWorst.cases).toBe(37);
            expect(failing(33, arm).verdict).toMatchObject({ verdict: 'NOT', moreFound: 'NOT_SETTLED' });
            expect(failing(40, arm).verdict).toMatchObject({ verdict: 'NOT', moreFound: 'HOLDS', noMoreFalse: 'NOT_SETTLED' });
        }
        expect(thirdSummary(failing(0, 'TYPED'), true, null)).toMatch(/^INCOMPLETE, .*NOT adopted.*1 cases NOT answered in both, and with each counted against SEMANTIC/);
    });
});

describe('flagged pairs with a planted fact', () => {
    /** The reference checker's answers, and in `cases` of them (from the `from`th) the case's new planted fact flagged against an errand. */
    const against = (answers: DetectionRecord['answers'], arm: 'TYPED' | 'SEMANTIC', cases: number, from = 0): DetectionRecord['answers'] =>
        answers.map((a) => {
            const at = sample.findIndex((c) => c.id === a.caseId);
            if (a.arm !== arm || at < from || at >= from + cases) return a;
            const c = sample[at];
            const call = targetCall(c, arm, scores)!;
            const errand = call.findIndex((f) => f.subjectId === c.target && errandOf(f.statement) !== null) + 1;
            const planted = call.findIndex((f) => f.id === c.expect[0].b) + 1;
            return { ...a, output: { contradictions: [...(a.output as { contradictions: unknown[] }).contradictions, { first: planted, second: errand, kind: 'OTHER' }] } };
        });
    const labelAll = (sheet: string, answer: (i: number) => string) => sheet.split('\n').map((line, i) => (i === 0 || line === '' ? line : line.replace(/,,$/, `,${answer(i)},`))).join('\n');

    it('withholds the verdict while there is any, whichever arm raised it, until every one is labelled without its arm', async () => {
        const reference = await detectionAnswers('reference', sample, undefined, pair);
        const answers = against(against(reference, 'SEMANTIC', 8), 'TYPED', 1);
        const waiting = thirdReport(answers, sample, pair, recent);
        expect(waiting.verdict).toEqual({ verdict: 'WITHHELD', moreFound: 'HOLDS', recentKept: 'HOLDS', noMoreFalse: 'LABELS_NEEDED' });
        expect(waiting.planted).toMatchObject({ typed: 1, semantic: 8 });
        const text = thirdSummary(waiting, true, null);
        expect(text).toContain('WITHHELD, not adopted until a person has labelled');
        expect(text).toContain('flagged with a planted fact: TYPED 1, SEMANTIC 8, not labelled');
        // The pairs are listed, and the list does not say whose they are.
        const listed = text.slice(text.indexOf('whoever raised them:')).split('\n').slice(1);
        expect(listed).toHaveLength(waiting.planted.pairs.length);
        expect(listed.join()).not.toMatch(/TYPED|SEMANTIC/);
        // The live selector's alone are waited for too: nobody knows yet that they are false.
        expect(thirdReport(against(reference, 'TYPED', 3), sample, pair, recent).verdict.verdict).toBe('WITHHELD');

        const rows = thirdLabelRows(plantedFlags(answers, sample, pair));
        const judged = (answer: (i: number) => string) => {
            const read = readThirdLabels(labelAll(thirdLabelSheet(rows), answer), rows);
            if ('problems' in read) throw new Error(read.problems.join());
            return thirdReport(answers, sample, pair, recent, read.labels);
        };
        expect(judged(() => 'contradiction').verdict).toMatchObject({ verdict: 'ADOPT', noMoreFalse: 'HOLDS' });
        const arguable = judged(() => 'arguable');
        expect(arguable.verdict.verdict).toBe('ADOPT');
        expect(thirdSummary(arguable, true, null)).toContain(`labelled contradiction 0, not 0, arguable ${rows.length}`);
        // Clear false alarms now: several more cases flagged than TYPED, by both sorts together.
        const wrong = judged(() => 'Not');
        expect(wrong.verdict).toMatchObject({ verdict: 'NOT', noMoreFalse: 'DOES_NOT_HOLD' });
        expect(wrong.clear.asRead.onlyA).toBeGreaterThanOrEqual(4);
        expect(() => thirdReport(answers, sample, pair, recent, new Map())).toThrow('THIRD_LABELS_INCOMPLETE');
    });

    it('is not deceived by equal counts: six real contradictions from TYPED do not hide six false ones from SEMANTIC', async () => {
        const answers = against(against(await detectionAnswers('reference', sample, undefined, pair), 'TYPED', 6), 'SEMANTIC', 6, 6);
        const flags = plantedFlags(answers, sample, pair);
        const by = (arm: string) => new Set(flags.filter((f) => f.arm === arm).map(notesKey));
        expect([by('TYPED').size, by('SEMANTIC').size, new Set(flags.map(notesKey)).size]).toEqual([6, 6, 12]);
        expect(thirdReport(answers, sample, pair, recent)).toMatchObject({ verdict: { verdict: 'WITHHELD' }, planted: { typed: 6, semantic: 6 } });
        const labels = (of: (key: string) => 'contradiction' | 'not') => new Map(flags.map((f) => [notesKey(f), of(notesKey(f))]));
        expect(thirdReport(answers, sample, pair, recent, labels((k) => (by('TYPED').has(k) ? 'contradiction' : 'not'))).verdict).toMatchObject({ verdict: 'NOT', moreFound: 'HOLDS', recentKept: 'HOLDS' });
        // The other way round SEMANTIC raised none that is false.
        expect(thirdReport(answers, sample, pair, recent, labels((k) => (by('TYPED').has(k) ? 'not' : 'contradiction'))).verdict.verdict).toBe('ADOPT');
    });

    it('makes a sheet that says nothing of the arms, the same whichever arm raised a pair, and reads back only its own, complete', async () => {
        const reference = await detectionAnswers('reference', sample, undefined, pair);
        const flags = plantedFlags(against(reference, 'SEMANTIC', 8), sample, pair);
        const rows = thirdLabelRows(flags);
        const sheet = thirdLabelSheet(rows);
        expect(sheet).not.toMatch(/TYPED|SEMANTIC|fresh-|third-|positive/);
        expect(sheet.split('\n')[0]).toBe('number,first note,second note,answer,comment');
        // Another arm's name on the same pairs, in another order, and each of them twice: the same sheet.
        const other = [...flags, ...flags].reverse().map((f) => ({ ...f, arm: 'TYPED' as const, a: f.b, b: f.a }));
        expect(thirdLabelSheet(thirdLabelRows(other))).toBe(sheet);
        expect(rows.some((r) => r.notes[0] > r.notes[1]) && rows.some((r) => r.notes[0] < r.notes[1])).toBe(true);

        const problems = (text: string) => { const r = readThirdLabels(text, rows); return 'problems' in r ? r.problems : []; };
        expect(problems(labelAll(sheet, () => 'arguable'))).toEqual([]);
        expect(problems(sheet)).toHaveLength(rows.length);
        expect(problems(labelAll(sheet, (i) => (i === 1 ? 'maybe' : 'not')))).toEqual([expect.stringContaining('"maybe" is not contradiction, not or arguable')]);
        expect(problems(labelAll(thirdLabelSheet(rows.slice(1)), () => 'not'))).toEqual([`${rows[0].id}: missing`]);
        const swapped = rows.map((r, i) => (i === 0 ? { ...r, notes: rows[1].notes } : r));
        expect(problems(labelAll(thirdLabelSheet(swapped), () => 'not'))).toEqual([`${rows[0].id}: not the notes of this run's sheet`]);
    });
});

describe('before paying', () => {
    it('ends the script before a model is set up: the pre-check is read, and acted on, first', () => {
        const script = readFileSync(path.join(__dirname, '../../../scripts/evaluate-packs.ts'), 'utf8');
        const main = script.slice(script.indexOf('async function main()'));
        const acts = main.search(/if \(thirdScores && args\.generator === 'model'\) \{\s+const stop = thirdStop\(thirdCases\(\), DETECTION_SAMPLES\.THIRD\(\), semanticPair\(thirdScores\)\);\s+if \(stop\.reasons\.length > 0\) fail\(thirdStopLine\(stop\), 2\);/);
        expect(acts).toBeGreaterThan(0);
        expect(main.indexOf('await modelGenerator(')).toBeGreaterThan(acts);
    });

    it('stops when the arms make too few different calls, and says how many differ', () => {
        const pay = thirdStop(freshCases(), sample, pair);
        expect(pay).toEqual({ recent, differing: 37, paid: 42, reasons: [] });
        expect(thirdStopLine(pay)).toContain("the two arms' calls differ in 37 of the 42 paid cases. The paid run may be made");
        // Similarities all alike: SEMANTIC has nothing to choose by but what TYPED has.
        const flat = { ...scores, scores: Object.fromEntries(Object.entries(scores.scores).map(([id, row]) => [id, row.map((x) => (x < 0 ? x : 0))])) };
        const stop = thirdStop(freshCases(), sample, semanticPair(flat));
        expect(stop.differing).toBeLessThan(35);
        expect(thirdStopLine(stop)).toMatch(/STOP, no answer of a model could lead to adoption .*only \d+ of the 42 paid cases have calls that differ, and 35 must be answered\. Nothing is paid$/);
    });
});

describe('a call with no answer', () => {
    /** Answers nothing found; the calls named by `failing` (1 for the first) fail as told. */
    const asking = (failing: Readonly<Record<number, 'TIMEOUT' | 'WORKSPACE_CEILING'>>) => {
        const sent: string[] = [];
        const checker: FactExtractor = {
            extract: async ({ data }): Promise<ExtractResult> => {
                sent.push(data.map((b) => b.text).join('\n'));
                const failure = failing[sent.length];
                const cost = { tokensUsed: 10, costMicroUsd: 100, callIds: [] };
                return failure ? { ok: false, failure, errorCode: failure, ...cost } : { ok: true, output: { contradictions: [] }, ...cost };
            },
        };
        return { checker, sent };
    };
    const calls = detectionCalls(sample, pair).length;

    it('is asked once more at the end of a THIRD run, whichever arm it is, and its cost is both askings’', async () => {
        // The first case's two calls: TYPED's, then SEMANTIC's. The second time TYPED's fails again.
        const { checker, sent } = asking({ 1: 'TIMEOUT', 2: 'TIMEOUT', [calls + 1]: 'TIMEOUT' });
        const record = await detectionRecord(checker, 'm', 'THIRD', new Date(), undefined, scores);
        expect(sent).toHaveLength(calls + 2);
        expect(sent.slice(calls)).toEqual(sent.slice(0, 2));
        expect(record.answers.slice(0, 2)).toEqual([
            { caseId: sample[0].id, arm: 'TYPED', output: null, failure: 'TIMEOUT', tokensUsed: 20, costMicroUsd: 200, askedAgain: true },
            { caseId: sample[0].id, arm: 'SEMANTIC', output: { contradictions: [] }, tokensUsed: 20, costMicroUsd: 200, askedAgain: true },
        ]);
        expect(record.answers.filter((a) => a.askedAgain)).toHaveLength(2);
        expect(detectionSpend(record.answers, sample, pair)).toEqual({ calls: calls + 2, tokensUsed: 10 * (calls + 2), costMicroUsd: 100 * (calls + 2) });
        expect(checkDetectionRecord(JSON.parse(JSON.stringify(record)), scores)).toMatchObject({ ok: true });
    });

    it('is asked once more for both arms at once when they sent the same call', async () => {
        const shared = sample.findIndex((c) => detectionCalls([c], pair).length === 1);
        const at = detectionCalls(sample.slice(0, shared), pair).length + 1;
        const { checker, sent } = asking({ [at]: 'TIMEOUT' });
        const record = await detectionRecord(checker, 'm', 'THIRD', new Date(), undefined, scores);
        expect(sent).toHaveLength(calls + 1);
        expect(record.answers.filter((a) => a.askedAgain).map((a) => [a.caseId, a.arm, a.failure])).toEqual([[sample[shared].id, 'TYPED', undefined], [sample[shared].id, 'SEMANTIC', undefined]]);
    });

    it('is not asked again once the budget has ended the run, before the end or at the second asking, nor in another sample', async () => {
        const early = asking({ 1: 'TIMEOUT', 5: 'WORKSPACE_CEILING' });
        await detectionRecord(early.checker, 'm', 'THIRD', new Date(), undefined, scores);
        expect(early.sent).toHaveLength(5);
        const late = asking({ 1: 'TIMEOUT', 2: 'TIMEOUT', [calls + 1]: 'WORKSPACE_CEILING' });
        const record = await detectionRecord(late.checker, 'm', 'THIRD', new Date(), undefined, scores);
        expect(late.sent).toHaveLength(calls + 1);
        expect(record.answers.slice(0, 2).map((a) => [a.failure, a.askedAgain])).toEqual([['TIMEOUT', undefined], ['TIMEOUT', undefined]]);
        const fresh = asking({ 1: 'TIMEOUT' });
        await detectionRecord(fresh.checker, 'm', 'FRESH');
        expect(fresh.sent).toHaveLength(detectionCalls(DETECTION_SAMPLES.FRESH()).length);
    });
});
