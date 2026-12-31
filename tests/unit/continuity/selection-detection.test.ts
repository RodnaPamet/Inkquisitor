/**
 * The model-level evaluation's harness (reasoning roadmap): the sample is pinned, the reference checker grades the
 * shown pairs as detected and nothing as a false alarm, an empty checker detects nothing, and a pair the arm's call
 * never showed is counted apart, never as a model miss. No model is called here; the real run is the Evals workflow.
 */
import {
    checkDetectionRecord,
    DETECTION_RECORD_FORMAT,
    detectedOutcome,
    detectionAnswers,
    detectionPromptHash,
    detectionRecord,
    detectionSample,
    detectionSampleDigest,
    detectionSpend,
    freshDetectionSample,
    gradeDetection,
    pairedDetection,
    plantedFactIds,
    targetCall,
} from '@/lib/continuity/evals/selection/detection';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { callBlocks } from '@/lib/continuity/evals/selection/call-lines';
import { cleanReport, factsApart, highestShare, questionablePairs } from '@/lib/continuity/evals/selection/clean-false-alarms';
import { unexpectedPairs } from '@/lib/continuity/evals/selection/false-alarms';
import { pairedComparison, pairText } from '@/lib/continuity/evals/selection/paired';
import { CONTINUITY_PROMPT_VERSION } from '@/lib/continuity/prompt';
import type { ExtractFailure, ExtractResult, FactExtractor } from '@/lib/sources/extractor';

const cost = { tokensUsed: 1, costMicroUsd: 1, callIds: [] };
const failure = (code: ExtractFailure): ExtractResult => ({ ok: false, failure: code, errorCode: `CODE_${code}`, ...cost });

/** A checker answering by a rule over the call's number (1 for the first), and how many calls it took. */
function checkerOf(answer: (n: number) => ExtractResult): { checker: FactExtractor; asked: () => number } {
    let n = 0;
    return { checker: { extract: async () => answer(++n) }, asked: () => n };
}
const silent = (): ExtractResult => ({ ok: true, output: { contradictions: [] }, ...cost });
const ids = (c: ReturnType<typeof detectionSample>[number], arm: 'NEWEST_FIRST' | 'TYPED') => targetCall(c, arm)!.map((f) => f.id).join();

describe('the selection-detection evaluation', () => {
    it('samples five positives of each kind, ten in-window and five clean cases, pinned by digest', () => {
        const sample = detectionSample();
        expect(sample).toHaveLength(45);
        expect(sample.filter((c) => c.family === 'POSITIVE')).toHaveLength(30);
        expect(sample.filter((c) => c.family === 'IN_WINDOW')).toHaveLength(10);
        expect(sample.filter((c) => c.family === 'CLEAN')).toHaveLength(5);
        expect(new Set(sample.map((c) => c.split))).toEqual(new Set(['holdout']));
        expect(detectionSampleDigest()).toBe(detectionSampleDigest(detectionSample()));
        expect(detectionSampleDigest()).toBe('sha256:9b390151cb4b9c0b0e5d7a4e9545d9412f601d0483a19fd0e5d38285b24063b3');
    });

    it('sends the first sample’s calls byte for byte as run 50140881012 sent them: lines and orders were added, not changed', () => {
        const blocks = detectionSample().map((c) => (['NEWEST_FIRST', 'TYPED'] as const).map((arm) => callBlocks(targetCall(c, arm)!)));
        expect(createHash('sha256').update(JSON.stringify(blocks)).digest('hex')).toBe('84d05ffa725ed375df3c1a6f8ff64df2132f5afe36dc32eef0555a9c22987445');
    });

    it('every case has a call showing its new target fact, in both arms, within the per-call bound', () => {
        for (const c of detectionSample()) {
            for (const arm of ['NEWEST_FIRST', 'TYPED'] as const) {
                const call = targetCall(c, arm);
                expect(call).not.toBeNull();
                expect(call!.length).toBeLessThanOrEqual(100);
            }
        }
    });

    it('the reference checker detects every shown pair and raises no false alarm', async () => {
        const arms = gradeDetection(await detectionAnswers('reference'));
        for (const a of arms) {
            expect(a.detected).toBe(a.shown);
            expect(a.falseAlarms).toBe(0);
            expect(a.refusals).toBe(0);
        }
        const typed = arms.find((a) => a.arm === 'TYPED')!;
        const newest = arms.find((a) => a.arm === 'NEWEST_FIRST')!;
        // The selector shows pairs newest-first does not (the set separates the arms), and both arms show the
        // in-window pairs (so detection can be compared where neither has a structural zero).
        expect(typed.shown).toBeGreaterThan(newest.shown);
        expect(newest.shown).toBeGreaterThanOrEqual(10);
        expect(typed.detectionRate).toBe(1);
    });

    it('a call the model never answered is recorded with its code and left out of every figure, never read as silence', async () => {
        const positive = detectionSample().filter((c) => c.family === 'POSITIVE' && ids(c, 'NEWEST_FIRST') !== ids(c, 'TYPED')).slice(0, 2);
        const shown = positive.map((c) => c.expect.filter((e) => new Set(ids(c, 'TYPED').split(',')).has(e.a)).length);
        expect(shown).toEqual([1, 1]); // TYPED shows both pairs, so a failure read as an answer would be a miss.
        // Calls in order: case 1 NEWEST_FIRST, TYPED (fails); case 2 NEWEST_FIRST, TYPED.
        const { checker } = checkerOf((n) => (n === 2 ? failure('INVALID_OUTPUT') : silent()));
        const answers = await detectionAnswers(checker, positive);
        expect(answers[1]).toEqual({ caseId: positive[0].id, arm: 'TYPED', output: null, failure: 'CODE_INVALID_OUTPUT', tokensUsed: 1, costMicroUsd: 1 });
        const typed = gradeDetection(answers, positive).find((a) => a.arm === 'TYPED')!;
        expect(typed).toMatchObject({ calls: 1, failed: 1, failures: { CODE_INVALID_OUTPUT: 1 }, expected: 2, shown: 1, detected: 0, falseAlarms: 0 });
        expect(typed.byFamily.POSITIVE).toEqual({ shown: 1, detected: 0 });
        const newest = gradeDetection(answers, positive).find((a) => a.arm === 'NEWEST_FIRST')!;
        expect(newest).toMatchObject({ calls: 2, failed: 0, failures: {} });
    });

    it.each(['KILL_SWITCH', 'WORKSPACE_CEILING', 'AI_UNAVAILABLE'] as const)('%s ends the run: the rest is counted as never asked, not as "no contradictions"', async (code) => {
        const { checker, asked } = checkerOf((n) => (n === 3 ? failure(code) : silent()));
        const answers = await detectionAnswers(checker);
        expect(asked()).toBe(3);
        const arms = gradeDetection(answers);
        expect(arms.reduce((n, a) => n + a.calls, 0)).toBe(answers.filter((a) => a.failure === undefined).length);
        for (const a of arms) {
            expect(a.calls + a.failed).toBe(45);
            expect(a.failures.NOT_ASKED).toBeGreaterThan(40);
        }
        // One call's own failure ends nothing.
        const timeout = checkerOf((n) => (n === 3 ? failure('TIMEOUT') : silent()));
        await detectionAnswers(timeout.checker);
        expect(timeout.asked()).toBe(83);
    });

    it('asks once when both arms send the same call, and records that answer for both', async () => {
        const sample = detectionSample();
        const same = sample.filter((c) => ids(c, 'NEWEST_FIRST') === ids(c, 'TYPED'));
        expect(same).toHaveLength(7);
        const { checker, asked } = checkerOf((n) => ({ ok: true, output: { contradictions: [{ first: 1, second: 1 + n, kind: 'OTHER' }] }, ...cost }));
        const answers = await detectionAnswers(checker, same);
        expect(asked()).toBe(7);
        for (const c of same) {
            const [a, b] = answers.filter((x) => x.caseId === c.id);
            expect([a.arm, b.arm]).toEqual(['NEWEST_FIRST', 'TYPED']);
            expect(b.output).toEqual(a.output);
        }
        // A failure is shared too, and the whole sample is 90 answers over 83 calls.
        const failed = checkerOf(() => failure('TIMEOUT'));
        expect((await detectionAnswers(failed.checker, same.slice(0, 1))).map((a) => a.failure)).toEqual(['CODE_TIMEOUT', 'CODE_TIMEOUT']);
        const all = checkerOf(silent);
        expect(await detectionAnswers(all.checker)).toHaveLength(90);
        expect(all.asked()).toBe(83);
    });

    it('an empty checker detects nothing; an unshown pair is not counted as a miss', () => {
        const sample = detectionSample();
        const empty = sample.flatMap((c) => (['NEWEST_FIRST', 'TYPED'] as const).map((arm) => ({ caseId: c.id, arm, output: { contradictions: [] } })));
        for (const a of gradeDetection(empty)) {
            expect(a.detected).toBe(0);
            expect(a.falseAlarms).toBe(0);
            expect(a.expected).toBe(40);
            if (a.shown === 0) expect(a.detectionRate).toBeNull();
            else expect(a.detectionRate).toBe(0);
        }
    });

    it('a proposed pair no case expects is a false alarm, on a clean case too', () => {
        const clean = detectionSample().find((c) => c.family === 'CLEAN')!;
        const answers = [{ caseId: clean.id, arm: 'TYPED' as const, output: { contradictions: [{ first: 1, second: 2, kind: 'OTHER' }] } }];
        const typed = gradeDetection(answers).find((a) => a.arm === 'TYPED')!;
        expect(typed.falseAlarms).toBe(1);
        expect(typed.falseAlarmCases).toEqual([clean.id]);
    });

    it('a record replays to the same grades, and a changed sample or prompt is refused', async () => {
        const record = await detectionRecord(null, null, 'FIRST', new Date('2026-12-13T00:00:00Z'));
        expect(record.format).toBe(DETECTION_RECORD_FORMAT);
        expect(record.promptVersion).toBe(CONTINUITY_PROMPT_VERSION);
        expect(record.promptHash).toBe(detectionPromptHash());
        const check = checkDetectionRecord(record);
        expect(check).toMatchObject({ ok: true, sample: 'FIRST' });
        expect(checkDetectionRecord({ ...record, sample: { hash: `sha256:${'0'.repeat(64)}` } })).toMatchObject({ ok: false, reason: 'SAMPLE_CHANGED' });
        expect(checkDetectionRecord({ ...record, promptVersion: 'x' })).toMatchObject({ ok: false, reason: 'PROMPT_CHANGED' });
    });
});

describe('the fresh sample', () => {
    const sample = freshDetectionSample();
    const reference = detectionAnswers('reference', sample);

    it('is picked by the first sample’s rule from the fresh holdout, with the nine explained cases, and pinned by digest', async () => {
        expect(sample.map((c) => c.family).reduce<Record<string, number>>((n, f) => ({ ...n, [f]: (n[f] ?? 0) + 1 }), {})).toEqual({ POSITIVE: 30, IN_WINDOW: 10, CLEAN: 5, EXPLAINED: 9 });
        expect(detectionSampleDigest(sample)).toBe('sha256:63fdf59719649a11d74432b80ae84ea300568f66b2879b5a58a605793276e878');
        const { checker, asked } = checkerOf(silent);
        expect(await detectionAnswers(checker, sample)).toHaveLength(108);
        expect(asked()).toBe(101); // the Evals input states it: tests/unit/evals-workflow.test.ts
    });

    it('tells the model where each POSSESSION fact stands in the story, so a thing used after it was sold can be seen', () => {
        for (const c of sample.filter((x) => x.kind === 'POSSESSION' && x.family === 'POSITIVE')) {
            const text = callBlocks(targetCall(c, 'TYPED')!).map((b) => b.text).join('\n');
            expect(text).toMatch(/plot beats/);
        }
    });

    it('is graded on its own cases: what each arm shows, and the pairs that only look contradictory apart', async () => {
        const [newest, typed] = gradeDetection(await reference, sample);
        expect([newest.shown, typed.shown, typed.byFamily]).toEqual([10, 24, { POSITIVE: { shown: 18, detected: 18 }, IN_WINDOW: { shown: 6, detected: 6 } }]);
        expect([newest.explained, typed.explained]).toEqual([{ shown: 0, withExplanation: 0, proposed: 0 }, { shown: 6, withExplanation: 4, proposed: 0 }]);
        // Proposing one is an unexpected pair, and counted as one that was explained.
        const c = sample.find((x) => x.family === 'EXPLAINED' && targetCall(x, 'TYPED')!.some((f) => f.id === x.explained![0].a))!;
        const at = targetCall(c, 'TYPED')!.map((f) => f.id);
        const flagged = [{ caseId: c.id, arm: 'TYPED' as const, output: { contradictions: [{ first: at.indexOf(c.explained![0].a) + 1, second: at.indexOf(c.explained![0].b) + 1, kind: 'OTHER' }] } }];
        expect(gradeDetection(flagged, [c])[1]).toMatchObject({ falseAlarms: 1, explained: { shown: 1, proposed: 1 } });
    });

    it('counts an unexpected pair with a planted fact apart: only two errands can always both be true', () => {
        // Every fact that is not planted is an errand (each names one of its towns), so the count below leaves none out.
        for (const c of sample) {
            const planted = plantedFactIds(c);
            expect([c.id, planted.size]).toEqual([c.id, c.family === 'CLEAN' ? 0 : c.family === 'EXPLAINED' ? 3 : 2]);
            for (const f of c.facts) if (!planted.has(f.id)) expect(f.statement).toMatch(/ (in|of|to) [A-Z][a-z]+\b/);
        }
        const c = sample.find((x) => x.kind === 'LOCATION' && x.facts.some((f) => f.id === x.expect[0].a && f.statement.includes('confined to the infirmary')))!;
        const at = targetCall(c, 'TYPED')!.map((f) => f.id);
        const [old, now] = [at.indexOf(c.expect[0].a), at.indexOf(c.expect[0].b)];
        expect([old >= 0, now >= 0]).toEqual([true, true]);
        const [first, second] = at.map((_, i) => i).filter((i) => i !== old && i !== now);
        const pair = (a: number, b: number) => ({ first: a + 1, second: b + 1, kind: 'OTHER' });
        const answers = [{ caseId: c.id, arm: 'TYPED' as const, output: { contradictions: [pair(old, now), pair(old, first), pair(second, now), pair(first, second)] } }];
        expect(gradeDetection(answers, [c])[1]).toMatchObject({ detected: 1, falseAlarms: 3, unexpectedWithPlanted: 2 });
    });

    it('can say no more than the roadmap says it can: the reading fixed before the run (docs/reasoning/ROADMAP.md, "How the FRESH run will be read")', async () => {
        // Every shown pair found: the most the run can show. Eighteen pairs only TYPED shows, four only NEWEST_FIRST does.
        const best = pairedDetection(await reference, sample).detected;
        const round = (x: typeof best) => [x.cases, x.onlyA, x.onlyB, ...[x.difference!, ...x.interval!].map((n) => Number(n.toFixed(2)))];
        expect(round(best)).toEqual([40, 18, 4, 0.35, 0.15, 0.55]);
        expect(best.both).toBe(6);
        // About the least TYPED must find alone, by how many recent pairs it loses, for the whole interval to be above zero:
        // the pairs taken in the sample's order from the ones each arm really shows alone. Other places can move it by one.
        const cases = sample.filter((c) => c.expect.length > 0);
        const shows = (c: (typeof cases)[number], arm: 'NEWEST_FIRST' | 'TYPED') => c.expect.every((e) => [e.a, e.b].every((id) => targetCall(c, arm)!.some((f) => f.id === id)));
        const [onlyTyped, onlyNewest] = [cases.filter((c) => shows(c, 'TYPED') && !shows(c, 'NEWEST_FIRST')), cases.filter((c) => !shows(c, 'TYPED') && shows(c, 'NEWEST_FIRST'))];
        const above = (found: number, lost: number) => pairedComparison(cases.map((c) => ({ cluster: c.id, a: onlyTyped.slice(0, found).includes(c) ? 1 : 0, b: onlyNewest.slice(0, lost).includes(c) ? 1 : 0, of: 1 }))).interval![0] > 0;
        expect([0, 1, 2, 3, 4].map((lost) => Array.from({ length: 19 }, (_, found) => found).find((found) => above(found, lost)))).toEqual([4, 7, 9, 11, 12]);
        // The rule of the 60 clean cases decides nothing here: five clean cases, and 46 of the 54 whose calls differ, are under its 50.
        const clean = sample.filter((c) => c.family === 'CLEAN');
        expect([cleanReport(await reference, clean), cleanReport(await reference, sample)].map((r) => [r.compared, r.verdict])).toEqual([[5, 'INCONCLUSIVE'], [46, 'INCONCLUSIVE']]);
        expect(highestShare(0, clean.length)).toBeCloseTo(0.45, 2);
        // Of the 47 cases asked twice, one sends the same facts in another order.
        const asksTwice = sample.filter((c) => ids(c, 'NEWEST_FIRST') !== ids(c, 'TYPED'));
        expect([asksTwice.length, asksTwice.filter((c) => factsApart(c) === 0).map((c) => c.id)]).toEqual([47, ['fresh-in_window-004']]);
        // The one pair of two errands a reader could question, which the printed count calls a clear false alarm.
        const questionable = sample.flatMap((c) => (['NEWEST_FIRST', 'TYPED'] as const).flatMap((arm) => questionablePairs(targetCall(c, arm)!).filter((p) => p.label.label === 'ARGUABLE').map(() => `${c.id} ${arm}`)));
        expect(questionable).toEqual(['fresh-positive-019 NEWEST_FIRST']);
    });

    it('settles nothing from an incomplete run that the calls it lacks could change, or that lacks a recent case', async () => {
        const all = await reference;
        const without = (lacking: (id: string, arm: string) => boolean) => detectedOutcome(all.filter((a) => !lacking(a.caseId, a.arm)), sample);
        expect(without(() => false)).toMatchObject({ outcome: 'MORE', missing: 0, recentMissing: 0 });
        expect(without(() => false).atWorst).toEqual(without(() => false).asRead);
        // Cut short after 34 of the 40: the older pairs are asked first, so it reads better than a whole run can (+0.35 at most).
        const asked = new Set(sample.slice(0, 34).map((c) => c.id));
        const cut = without((id) => !asked.has(id));
        expect([cut.outcome, cut.missing, cut.recentMissing, cut.asRead.difference, cut.asRead.interval![0] > 0]).toEqual(['NOT_SETTLED', 6, 6, 0.5, true]);
        // One recent case with no answer from one arm is enough, though the interval stands with it counted against TYPED.
        const recent = without((id, arm) => id === 'fresh-in_window-009' && arm === 'TYPED');
        expect([recent.outcome, recent.recentMissing, recent.atWorst.interval![0] > 0]).toEqual(['NOT_SETTLED', 1, true]);
        // An older one leaves the outcome standing; more of them, counted against TYPED, do not.
        const older = sample.filter((c) => c.family === 'POSITIVE').map((c) => c.id);
        expect(without((id) => older.slice(0, 1).includes(id))).toMatchObject({ outcome: 'MORE', missing: 1, recentMissing: 0 });
        const many = without((id) => older.slice(0, 5).includes(id));
        expect([many.outcome, many.recentMissing, many.asRead.interval![0] > 0, many.atWorst.interval![0] > 0]).toEqual(['NOT_SETTLED', 0, true, false]);
    });

    it('reads a run that finds fewer with TYPED as such, and one that finds nothing as not settled', () => {
        const answer = (found: (family: string, arm: string) => boolean) => sample.flatMap((c) => (['NEWEST_FIRST', 'TYPED'] as const).map((arm) => {
            const at = targetCall(c, arm)!.map((f) => f.id);
            const pairs = c.expect.filter((e) => found(c.family, arm) && at.includes(e.a) && at.includes(e.b)).map((e) => ({ first: at.indexOf(e.a) + 1, second: at.indexOf(e.b) + 1, kind: 'OTHER' }));
            return { caseId: c.id, arm, output: { contradictions: pairs } };
        }));
        expect(detectedOutcome(answer((family) => family === 'IN_WINDOW'), sample)).toMatchObject({ outcome: 'FEWER', asRead: { onlyA: 0, onlyB: 4 } });
        expect(detectedOutcome(answer(() => false), sample).outcome).toBe('NOT_SETTLED');
    });

    it('a record says which sample it answered, and is graded on that one', async () => {
        const record = await detectionRecord(null, null, 'FRESH', new Date('2026-12-24T00:00:00Z'));
        const check = checkDetectionRecord(record);
        expect(check).toMatchObject({ ok: true, sample: 'FRESH' });
        if (check.ok) expect(check.arms).toEqual(gradeDetection(record.answers, sample));
    });
});

describe('run 53020838526 over the fresh sample (31 December 2026): what docs/reasoning/ROADMAP.md says of it, "The result"', () => {
    const file = readFileSync(path.join(__dirname, '../../fixtures/selection-detection/run-53020838526.json'));
    const record = JSON.parse(file.toString('utf8')) as Parameters<typeof checkDetectionRecord>[0] & { answers: Parameters<typeof gradeDetection>[0] };
    const sample = freshDetectionSample();
    const [newest, typed] = gradeDetection(record.answers, sample);

    it('is the record the job printed, for this sample and the live prompt', () => {
        expect(createHash('sha256').update(file).digest('hex')).toBe('71496026e41d32ad13cfe974dc2ae109b4e9d048d0f48539d2438e280c9cf074');
        expect(checkDetectionRecord(record)).toMatchObject({ ok: true, sample: 'FRESH' });
        expect(detectionSpend(record.answers, sample)).toEqual({ calls: 101, tokensUsed: 600_568, costMicroUsd: 2_085_960 });
        expect([newest, typed].map((a) => [a.calls, a.failed, a.refusals])).toEqual([[54, 0, 0], [54, 0, 0]]);
    });

    it('finds more with TYPED, by the rule fixed before it, and as much as the sample could show', () => {
        const read = detectedOutcome(record.answers, sample);
        expect(read).toMatchObject({ outcome: 'MORE', missing: 0, asRead: { cases: 40, both: 6, onlyA: 18, onlyB: 4, neither: 12 } });
        expect([read.asRead.difference!, ...read.asRead.interval!].map((n) => Number(n.toFixed(2)))).toEqual([0.35, 0.15, 0.55]);
        expect([newest, typed].map((a) => [a.shown, a.detected, a.byFamily])).toEqual([
            [10, 10, { POSITIVE: { shown: 0, detected: 0 }, IN_WINDOW: { shown: 10, detected: 10 } }],
            [24, 24, { POSITIVE: { shown: 18, detected: 18 }, IN_WINDOW: { shown: 6, detected: 6 } }],
        ]);
        expect(Object.entries(typed.byKind).map(([kind, k]) => `${kind} ${k.detected}/${k.shown}`)).toEqual(['SECRET 4/4', 'LOCATION 5/5', 'POSSESSION 4/4', 'ABILITY 2/2', 'TRAIT 3/3', 'PARAPHRASE 0/0']);
        // 28 pairs shown, none missed, in 22 wordings (recent cases repeat sentences of older ones): about one in eight could still be.
        const found = sample.filter((c) => [newest, typed].some((a) => a.perCase.find((p) => p.id === c.id)!.detected > 0));
        const wordings = new Set(found.map(pairText)).size;
        expect([found.length, wordings, highestShare(0, wordings).toFixed(3)]).toEqual([28, 22, '0.127']);
        // An extra, not the rule: drawing wordings instead of cases leaves the interval where it is.
        const byText = pairedDetection(record.answers, sample, 'byText').detected;
        expect([byText.clusters, ...byText.interval!.map((n) => Number(n.toFixed(2)))]).toEqual([30, 0.15, 0.55]);
    });

    it('raises no clear false alarm, and leaves its two unexpected pairs unlabelled', () => {
        expect(cleanReport(record.answers, sample.filter((c) => c.family === 'CLEAN'))).toMatchObject({ compared: 5, verdict: 'INCONCLUSIVE', arms: [{ clear: 0 }, { clear: 0 }] });
        expect([newest, typed].map((a) => [a.falseAlarms, a.unexpectedWithPlanted, a.falseAlarmCases])).toEqual([[0, 0, []], [2, 2, ['s-explained-7']]]);
        expect([newest.explained, typed.explained]).toEqual([{ shown: 0, withExplanation: 0, proposed: 0 }, { shown: 6, withExplanation: 4, proposed: 1 }]);
        expect(unexpectedPairs(record.answers, sample).map((p) => [p.arm, p.a.statement, p.b.statement, p.a.storyTimeFrom, p.b.storyTimeFrom])).toEqual([
            ['TYPED', 'Ruben does not know the crossing signal', 'Ruben gave the crossing signal', null, null],
            ['TYPED', 'Ruben does not know the crossing signal', 'Ruben was taught the crossing signal by a deserter', null, null],
        ]);
        const unexpected = pairedDetection(record.answers, sample).unexpected;
        expect([unexpected.difference!, ...unexpected.interval!].map((n) => Number(n.toFixed(2)))).toEqual([0.04, 0, 0.11]);
    });
});

describe('what a run cost, and when it said nothing', () => {
    const sample = detectionSample().slice(0, 6);
    const shared = sample.filter((c) => ids(c, 'NEWEST_FIRST') === ids(c, 'TYPED')).length;

    it('keeps each call’s tokens and price, a failed one’s too, and counts a call both arms share once in the run', async () => {
        const same = detectionSample().filter((c) => ids(c, 'NEWEST_FIRST') === ids(c, 'TYPED')).slice(0, 1);
        const cases = [...sample.filter((c) => c.id !== same[0].id), ...same];
        const { checker, asked } = checkerOf((n) => (n === 2 ? { ...failure('TIMEOUT'), tokensUsed: 5, costMicroUsd: 50 } : { ...silent(), tokensUsed: 10, costMicroUsd: 100 }) as ExtractResult);
        const answers = await detectionAnswers(checker, cases);
        const n = asked();
        expect(n).toBe(cases.length * 2 - 1 - shared);
        expect(detectionSpend(answers, cases)).toEqual({ calls: n, tokensUsed: 10 * (n - 1) + 5, costMicroUsd: 100 * (n - 1) + 50 });
        for (const a of gradeDetection(answers, cases)) expect(a.spend!.calls).toBe(cases.length);
        expect(gradeDetection(answers, cases).map((a) => a.spend!.costMicroUsd)).toEqual([100 * cases.length, 100 * cases.length - 50]);
    });

    it('a record that kept no cost reads as not recorded, never as nothing spent', () => {
        const record = JSON.parse(readFileSync(path.join(__dirname, '../../fixtures/selection-detection/run-50140881012.json'), 'utf8')) as { answers: Parameters<typeof gradeDetection>[0] };
        expect(detectionSpend(record.answers)).toBeNull();
        // Its calls answered with no pair at all: what the model abstained on, by arm.
        expect(gradeDetection(record.answers).map((a) => [a.arm, a.abstained, a.spend])).toEqual([['NEWEST_FIRST', 12, null], ['TYPED', 7, null]]);
    });

    it('pairs the two arms case by case: run 50140881012’s detected pairs differ, its unexpected pairs do not', () => {
        const record = JSON.parse(readFileSync(path.join(__dirname, '../../fixtures/selection-detection/run-50140881012.json'), 'utf8')) as { answers: Parameters<typeof gradeDetection>[0] };
        const round = (x: ReturnType<typeof pairedDetection>['detected']) => [x.onlyA, x.onlyB, x.cases, x.clusters, ...[x.difference!, ...x.interval!].map((n) => Number(n.toFixed(2)))];
        const [book, text] = [pairedDetection(record.answers), pairedDetection(record.answers, undefined, 'byText')];
        // 25 of 40 against 9 of 40.
        expect(round(book.detected)).toEqual([16, 0, 40, 40, 0.4, 0.25, 0.55]);
        expect(round(text.detected)).toEqual([16, 0, 40, 30, 0.4, 0.22, 0.6]);
        // 151 against 246 over 45 cases: the interval holds zero, so the arms were never shown to differ.
        expect(round(book.unexpected).slice(2)).toEqual([45, 45, -2.11, -4.98, 0.49]);
        expect(round(text.unexpected).slice(2)).toEqual([45, 35, -2.11, -5.17, 0.65]);
    });

    it('a case one arm got no answer for is not a pair', () => {
        const answers = sample.map((c) => ({ caseId: c.id, arm: 'TYPED' as const, output: { contradictions: [] } }));
        expect(pairedDetection(answers, sample).detected).toMatchObject({ cases: 0, difference: null, interval: null });
    });
});
