/**
 * DOES THE DEEP CHECK FLAG WHAT THE TYPED SELECTOR SHOWS? (reasoning roadmap: the model-level evaluation.) Pure.
 *
 * The selection benchmark (I0, I1) is model-free: it counts whether a seeded pair is shown together in one call. This
 * asks the next question of the real model, through the product's own step:
 *
 *   for each sampled holdout case, and each arm (NEWEST_FIRST, the shipped plan; TYPED, the selector):
 *     the call that shows the case's new target fact  →  continuityBlocks  →  CONTINUITY_PROMPT (deep tier, unchanged)
 *     → validateContinuityPairs over the shown ids  →  graded
 *
 *   detection     an expected pair the call SHOWED is proposed (a pair not shown is counted apart, never as a miss:
 *                 NEWEST_FIRST's zero on a pair it never shows is structural, not the model's)
 *   false alarms  a proposed pair no case expects (CLEAN cases expect none). An upper bound, and noisy: the synthetic
 *                 filler plants contradictions of its own (`false-alarms.ts`), and one call asked twice differs by tens.
 *                 Those that hold a PLANTED fact are counted apart: on the FRESH sample any two fillers can both be true,
 *                 but a filler may contradict the planted fact, so only the rest are clear false alarms there
 *
 * A CALL THE MODEL NEVER ANSWERED IS NOT AN ANSWER. It is recorded with its error code and no output, counted `failed`,
 * and left out of every other figure: not a miss, not a clean "no contradictions". A refusal no later call can escape
 * (the budget, the kill switch) ends the run, and what was never asked counts as failed too. When both arms send the
 * same call it is asked ONCE and both record that answer, so a difference between the arms is never the model's own
 * variation on one input. (Run 50140881012 predates both rules: its empty answers cannot be told from failures.)
 *
 * FOUR SAMPLES, told apart by the digest a record names. FIRST is of the first holdout, which selection had already used
 * (I1): run 50140881012 answered it. FRESH is of the fresh holdout (`fresh-cases.ts`), picked by the same fixed rule,
 * with the nine cases whose pair only LOOKS contradictory (`supplementary-cases.ts`): run 53020838526 answered it.
 * CLEAN60 is sixty cases that expect nothing, for one question: does TYPED raise more false flags than NEWEST_FIRST
 * (`clean-false-alarms.ts`, where the statistic and the verdict are fixed)?
 * THIRD is of the third holdout (`third-cases.ts`), and compares another pair of arms: TYPED with SEMANTIC. Its rule is in
 * `third-rule.ts`. What SEMANTIC sends depends on similarities that are committed apart, so a THIRD record names their
 * digest too, and nothing here plans, asks or replays that arm without them (`armPairFor`): a case with no usable score
 * throws, where the benchmark's own arm would quietly select as TYPED does.
 *
 * WHAT IT COST AND WHEN IT SAID NOTHING are recorded with each answer since 2026-12-24: tokens, price, and the calls
 * answered with no contradiction at all (`abstained`). A record made before that reads as "not recorded", never as zero.
 *
 * A record holds the raw answers and no figure; every report replays them, as the other evaluation records do. It is a
 * REPORT, never a production gate: the prompt is unchanged and its D11 record stands.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { combinedPromptHash, promptContentHash } from '@/lib/ai/prompt-hash';
import type { ExtractFailure, FactExtractor } from '@/lib/sources/extractor';
import { CONTINUITY_PROMPT, CONTINUITY_PROMPT_VERSION } from '../../prompt';
import { ContinuityOutputSchema } from '../../schema';
import { validateContinuityPairs } from '../../validate';
import { ARM_SELECTORS } from './arms';
import { callBlocks } from './call-lines';
import { splitCases, type PositiveKind, type SelectionCase, type SelectionFact } from './cases';
import { freshCases, moreCleanCases } from './fresh-cases';
import { pairedComparison, pairText, type PairedComparison } from './paired';
import { replayPass } from './pipeline';
import { assertScoresCurrent, assertScoresUsable, semanticSelector, type SemanticScores } from './semantic';
import { supplementaryCases } from './supplementary-cases';
import { thirdPaidSample } from './third-cases';

export const DETECTION_RECORD_FORMAT = 'inkquisitor-selection-detection/1';
export const REFERENCE_DETECTION_CHECKER_ID = 'reference-selection-detection.1';
export type DetectionArm = 'NEWEST_FIRST' | 'TYPED' | 'SEMANTIC';
/** The arms every sample but THIRD compares. */
export type ShippedArm = Exclude<DetectionArm, 'SEMANTIC'>;
export const DETECTION_ARMS: readonly [ShippedArm, ShippedArm] = ['NEWEST_FIRST', 'TYPED'];

/** The two arms of a comparison, the one in question second, and the similarities when that is SEMANTIC. */
export interface ArmPair {
    readonly arms: readonly [DetectionArm, DetectionArm];
    readonly scores: SemanticScores | null;
}
export const SHIPPED_PAIR: ArmPair = { arms: DETECTION_ARMS, scores: null };
export const semanticPair = (scores: SemanticScores): ArmPair & { readonly scores: SemanticScores } => ({ arms: ['TYPED', 'SEMANTIC'], scores });
export const POSITIVES_PER_KIND = 5;
export const IN_WINDOW_CASES = 10;
export const CLEAN_CASES = 5;

const KINDS: readonly PositiveKind[] = ['SECRET', 'LOCATION', 'POSSESSION', 'ABILITY', 'TRAIT', 'PARAPHRASE'];

/**
 * The fixed sample, in id order: the first five holdout POSITIVE cases of each kind (the pair the selector recovers),
 * the first ten IN_WINDOW (a pair BOTH arms show, so detection is compared where neither arm has a structural zero),
 * and the first five CLEAN (no pair: anything proposed is a false alarm).
 */
export function detectionSample(): SelectionCase[] {
    return sampleOf(splitCases('holdout'));
}

/** The fresh holdout's sample by the same rule, and the cases whose pair only looks contradictory. */
export function freshDetectionSample(): SelectionCase[] {
    return [...sampleOf(freshCases()), ...supplementaryCases().filter((c) => c.family === 'EXPLAINED')];
}

/**
 * The fresh holdout's thirty CLEAN cases, all of them, and thirty more of its generator. NOT the first holdout's thirty: its
 * filler contradicts itself (24 of those thirty calls hold a REAL contradiction, all thirty an arguable one), so a flag
 * there proves nothing, and its arms' calls differ by three facts at most. Five of these are the FRESH sample's too.
 */
export function cleanDetectionSample(): SelectionCase[] {
    return [...freshCases().filter((c) => c.family === 'CLEAN'), ...moreCleanCases()];
}

export type DetectionSampleName = 'FIRST' | 'FRESH' | 'CLEAN60' | 'THIRD';
export const DETECTION_SAMPLES: Readonly<Record<DetectionSampleName, () => SelectionCase[]>> = { FIRST: detectionSample, FRESH: freshDetectionSample, CLEAN60: cleanDetectionSample, THIRD: () => thirdPaidSample() };

/** The arms a sample compares. THIRD without similarities, or with ones made for other cases, throws: nothing may be asked. */
export function armPairFor(name: DetectionSampleName, scores: SemanticScores | null): ArmPair {
    if (name !== 'THIRD') return SHIPPED_PAIR;
    if (!scores) throw new Error('SEMANTIC_SCORES_MISSING: the THIRD sample compares the semantic arm, and its similarities are not there');
    const sample = DETECTION_SAMPLES.THIRD();
    assertScoresCurrent(scores, sample, 'THIRD');
    for (const c of sample) assertScoresUsable(c, scores);
    return semanticPair(scores);
}

/** The digest a record names its similarities by. */
export function scoresDigest(scores: SemanticScores): string {
    return `sha256:${createHash('sha256').update(JSON.stringify(scores)).digest('hex')}`;
}

function sampleOf(cases: readonly SelectionCase[]): SelectionCase[] {
    const holdout = [...cases].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const positives = KINDS.flatMap((k) => holdout.filter((c) => c.family === 'POSITIVE' && c.kind === k).slice(0, POSITIVES_PER_KIND));
    const inWindow = holdout.filter((c) => c.family === 'IN_WINDOW').slice(0, IN_WINDOW_CASES);
    const clean = holdout.filter((c) => c.family === 'CLEAN').slice(0, CLEAN_CASES);
    return [...positives, ...inWindow, ...clean];
}

export function detectionSampleDigest(sample: readonly SelectionCase[] = detectionSample()): string {
    return `sha256:${createHash('sha256').update(JSON.stringify(sample)).digest('hex')}`;
}

/** The call that shows the case's newest target fact (its trigger), under the arm. Null: no call showed it. */
export function targetCall(c: SelectionCase, arm: DetectionArm, scores: SemanticScores | null = null): SelectionFact[] | null {
    const by = arm === 'SEMANTIC' ? (scores ?? NO_SCORES) : NO_SCORES;
    const calls = targetCalls.get(by) ?? new WeakMap<SelectionCase, Map<DetectionArm, SelectionFact[] | null>>();
    targetCalls.set(by, calls);
    const made = calls.get(c) ?? new Map<DetectionArm, SelectionFact[] | null>();
    calls.set(c, made);
    if (!made.has(arm)) made.set(arm, planTargetCall(c, arm, scores));
    return made.get(arm)!;
}

/** A case's call is asked for by the run, the grader, the spend and the pairing: planned once, SEMANTIC's once a fixture. */
const NO_SCORES = {};
const targetCalls = new WeakMap<object, WeakMap<SelectionCase, Map<DetectionArm, SelectionFact[] | null>>>();

/** Every different call a run over the sample makes: a case whose arms send the same one is asked once. */
export function detectionCalls(sample: readonly SelectionCase[], pair: ArmPair = SHIPPED_PAIR): SelectionFact[][] {
    return sample.flatMap((c) => {
        const byFacts = new Map<string, SelectionFact[]>();
        for (const arm of pair.arms) {
            const call = targetCall(c, arm, pair.scores);
            if (call) byFacts.set(call.map((f) => f.id).join(' '), call);
        }
        return [...byFacts.values()];
    });
}

function selectorOf(arm: DetectionArm, c: SelectionCase, scores: SemanticScores | null) {
    if (arm !== 'SEMANTIC') return ARM_SELECTORS[arm];
    if (!scores) throw new Error('SEMANTIC_SCORES_MISSING: no similarities to select by');
    assertScoresUsable(c, scores);
    return (x: SelectionCase) => semanticSelector(x, scores);
}

function planTargetCall(c: SelectionCase, arm: DetectionArm, scores: SemanticScores | null): SelectionFact[] | null {
    // The third holdout is unseen until its similarities are there: not even the arms that need none are planned on it.
    if (c.split === 'third' && !scores) throw new Error('SEMANTIC_SCORES_MISSING: no arm is run on the third holdout without its similarities');
    const sel = selectorOf(arm, c, scores);
    const replay = replayPass(c, sel ? { selectOversized: sel } : {});
    const target = c.facts.filter((f) => f.subjectId === c.target);
    const trigger = target.reduce((a, b) => (b.arrivedAt > a.arrivedAt ? b : a));
    const byId = new Map(c.facts.map((f) => [f.id, f] as const));
    const call = replay.calls.find((ids) => ids.includes(trigger.id));
    return call ? call.map((id) => byId.get(id)!) : null;
}

export function detectionPromptHash(): string {
    return combinedPromptHash([promptContentHash(CONTINUITY_PROMPT, ContinuityOutputSchema)]);
}

const SHA256 = z.string().regex(/^sha256:[0-9a-f]{64}$/);

export const DetectionRecordSchema = z
    .object({
        format: z.literal(DETECTION_RECORD_FORMAT),
        /** `scores`: the similarities a THIRD run selected by. No other sample has any. */
        sample: z.object({ hash: SHA256, scores: SHA256.optional() }).strict(),
        promptVersion: z.string().min(1).max(200),
        promptHash: SHA256,
        generator: z.object({ kind: z.enum(['structural', 'model']), id: z.string().min(1).max(128) }).strict(),
        ranAt: z.iso.datetime(),
        answers: z
            .array(
                z
                    .object({
                        caseId: z.string().min(1).max(80),
                        arm: z.enum(['NEWEST_FIRST', 'TYPED', 'SEMANTIC']),
                        output: z.unknown(),
                        /** The error code of a call that gave no answer (its `output` is null). Absent: the model answered. */
                        failure: z.string().min(1).max(80).optional(),
                        /** What the call used and cost, a failed one's too. Absent: the run did not keep it. */
                        tokensUsed: z.number().int().min(0).optional(),
                        costMicroUsd: z.number().min(0).optional(),
                        /** Asked twice (a THIRD run asks a call with no answer once more). Its tokens and cost are both askings'. */
                        askedAgain: z.literal(true).optional(),
                    })
                    .strict(),
            )
            .max(200),
    })
    .strict();
export type DetectionRecord = z.infer<typeof DetectionRecordSchema>;

/** The reference checker: names exactly the case's expected pairs that the call shows (proves set, wiring and grader). */
export function referenceDetectionOutput(c: SelectionCase, shown: readonly SelectionFact[]): unknown {
    const index = new Map(shown.map((f, i) => [f.id, i + 1] as const));
    const contradictions = c.expect.filter((e) => index.has(e.a) && index.has(e.b)).map((e) => ({ first: index.get(e.a)!, second: index.get(e.b)!, kind: 'OTHER' }));
    return { contradictions };
}

/** Failures every later call would meet too: the run stops rather than paying for, or recording, the rest. */
const RUN_ENDING: ReadonlySet<ExtractFailure> = new Set<ExtractFailure>(['KILL_SWITCH', 'WORKSPACE_CEILING', 'AI_UNAVAILABLE']);

type RawAnswer = Omit<DetectionRecord['answers'][number], 'caseId' | 'arm'>;

/**
 * `progress` is told the answers so far after every case, so a run that is cut short keeps what it paid for. `askAgain`: when every
 * case was asked, each call with no answer is asked once more, whichever arm's it is (`third-rule.ts`; no other sample's rule says so).
 */
export async function detectionAnswers(checker: FactExtractor | 'reference', sample: readonly SelectionCase[] = detectionSample(), progress?: (soFar: DetectionRecord['answers']) => void, pair: ArmPair = SHIPPED_PAIR, askAgain = false): Promise<DetectionRecord['answers']> {
    const answers: DetectionRecord['answers'] = [];
    let ended = false;
    for (const c of sample) {
        const asked = new Map<string, RawAnswer>();
        for (const arm of pair.arms) {
            const shown = targetCall(c, arm, pair.scores);
            if (!shown) {
                answers.push({ caseId: c.id, arm, output: null });
                continue;
            }
            if (checker === 'reference') {
                answers.push({ caseId: c.id, arm, output: referenceDetectionOutput(c, shown) });
                continue;
            }
            const call = shown.map((f) => f.id).join(' ');
            if (!asked.has(call) && !ended) {
                const r = await checker.extract({ data: callBlocks(shown), bookId: null });
                asked.set(call, { ...(r.ok ? { output: r.output } : { output: null, failure: r.errorCode }), tokensUsed: r.tokensUsed, costMicroUsd: r.costMicroUsd });
                if (!r.ok) ended = RUN_ENDING.has(r.failure);
            }
            const answer = asked.get(call);
            if (answer) answers.push({ caseId: c.id, arm, ...answer });
        }
        progress?.(answers);
        if (ended) break;
    }
    if (checker === 'reference' || !askAgain) return answers;
    const callOf = new Map(sample.flatMap((c) => pair.arms.map((arm) => [`${c.id} ${arm}`, targetCall(c, arm, pair.scores) ?? []] as const)));
    const sent = (a: { caseId: string; arm: DetectionArm }) => callOf.get(`${a.caseId} ${a.arm}`)!.map((f) => f.id).join(' ');
    for (const first of answers.filter((a) => a.failure !== undefined)) {
        if (ended) break;
        // The same call sent for both arms was asked once, and is once more.
        const same = answers.filter((a) => a.failure !== undefined && !a.askedAgain && a.caseId === first.caseId && sent(a) === sent(first));
        if (same.length === 0) continue;
        const r = await checker.extract({ data: callBlocks(callOf.get(`${first.caseId} ${first.arm}`)!), bookId: null });
        // Refused unsent (the budget, the month): the first asking stands.
        if (!r.ok && RUN_ENDING.has(r.failure)) {
            ended = true;
            break;
        }
        for (const a of same) {
            a.tokensUsed = (a.tokensUsed ?? 0) + r.tokensUsed;
            a.costMicroUsd = (a.costMicroUsd ?? 0) + r.costMicroUsd;
            a.askedAgain = true;
            if (r.ok) {
                a.output = r.output;
                delete a.failure;
            } else a.failure = r.errorCode;
        }
        progress?.(answers);
    }
    return answers;
}

/** The code a call that was never asked is counted under. */
export const NOT_ASKED = 'NOT_ASKED';

/** What the model answered an arm's call for a case, or why there is no answer. */
export function answerOf(answers: DetectionRecord['answers'], caseId: string, arm: DetectionArm): { readonly output: unknown } | { readonly failure: string } {
    const a = answers.find((x) => x.caseId === caseId && x.arm === arm);
    if (!a) return { failure: NOT_ASKED };
    return a.failure === undefined ? { output: a.output } : { failure: a.failure };
}

export interface ShownDetected {
    /** Expected pairs an answered call showed together, and how many of them the model proposed. */
    readonly shown: number;
    readonly detected: number;
}

export interface ArmDetection {
    readonly arm: DetectionArm;
    /** Calls the model ANSWERED; every figure below but `expected` is over these alone. */
    readonly calls: number;
    /** Calls with no answer (failed, or never asked), and why. Above zero, the report is incomplete. */
    readonly failed: number;
    readonly failures: Readonly<Record<string, number>>;
    /** Expected pairs over the sample (POSITIVE and IN_WINDOW cases). */
    readonly expected: number;
    /** Expected pairs the arm's call showed together. */
    readonly shown: number;
    /** Shown expected pairs the model proposed. */
    readonly detected: number;
    /** detected / shown; null when nothing was shown (not assessed). */
    readonly detectionRate: number | null;
    /** The same two counts by the POSITIVE cases' contradiction kind, and by family. */
    readonly byKind: Readonly<Record<PositiveKind, ShownDetected>>;
    readonly byFamily: Readonly<Record<'POSITIVE' | 'IN_WINDOW', ShownDetected>>;
    /** Proposed pairs no case expects, and the cases they fell in. */
    readonly falseAlarms: number;
    readonly falseAlarmCases: readonly string[];
    /** Of `falseAlarms`, the pairs with a planted fact in them (`plantedFactIds`): nobody labelled them, and some may be right. */
    readonly unexpectedWithPlanted: number;
    readonly refusals: number;
    /** Answered calls in which the model proposed nothing at all. */
    readonly abstained: number;
    /** What the arm's calls used and cost, failed ones included; null when any of them does not say. */
    readonly spend: DetectionSpend | null;
    /** Pairs that only look contradictory: shown together, shown with the fact that explains them, and proposed. */
    readonly explained: { readonly shown: number; readonly withExplanation: number; readonly proposed: number };
    /** Case by case, over the cases with an answer: what `pairedDetection` compares. */
    readonly perCase: ReadonlyArray<{ readonly id: string; readonly detected: number; readonly unexpected: number }>;
}

export interface DetectionSpend {
    readonly calls: number;
    readonly tokensUsed: number;
    readonly costMicroUsd: number;
}

function spendOf(answers: ReadonlyArray<DetectionRecord['answers'][number]>): DetectionSpend | null {
    if (answers.length === 0 || answers.some((a) => a.tokensUsed === undefined || a.costMicroUsd === undefined)) return null;
    return { calls: answers.reduce((n, a) => n + (a.askedAgain ? 2 : 1), 0), tokensUsed: answers.reduce((n, a) => n + a.tokensUsed!, 0), costMicroUsd: answers.reduce((n, a) => n + a.costMicroUsd!, 0) };
}

/** What the whole run used and cost: a call both arms share was made once, so it is counted once. */
export function detectionSpend(answers: DetectionRecord['answers'], sample: readonly SelectionCase[] = detectionSample(), pair: ArmPair = SHIPPED_PAIR): DetectionSpend | null {
    const made = sample.flatMap((c) => {
        const calls = new Set<string>();
        return pair.arms.flatMap((arm) => {
            const call = targetCall(c, arm, pair.scores)?.map((f) => f.id).join(' ');
            const a = answers.find((x) => x.caseId === c.id && x.arm === arm);
            if (!call || !a || calls.has(call)) return [];
            calls.add(call);
            return [a];
        });
    });
    return spendOf(made);
}

const isPositiveKind = (k: SelectionCase['kind']): k is PositiveKind => (KINDS as readonly unknown[]).includes(k);

const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** The facts written for the case, not drawn as filler: its expected pair, or its apparent one and what explains it. */
export function plantedFactIds(c: SelectionCase): ReadonlySet<string> {
    return new Set([...c.expect.flatMap((e) => [e.a, e.b]), ...(c.explained ?? []).flatMap((e) => [e.a, e.b, e.by])]);
}

export function gradeDetection(answers: DetectionRecord['answers'], sample: readonly SelectionCase[] = detectionSample(), pair: ArmPair = SHIPPED_PAIR): ArmDetection[] {
    return pair.arms.map((arm) => {
        let calls = 0;
        const failures: Record<string, number> = {};
        const none = () => ({ shown: 0, detected: 0 });
        const byKind = Object.fromEntries(KINDS.map((k) => [k, none()])) as Record<PositiveKind, { shown: number; detected: number }>;
        const byFamily = { POSITIVE: none(), IN_WINDOW: none() };
        let expected = 0;
        let shownN = 0;
        let detected = 0;
        let falseAlarms = 0;
        let unexpectedWithPlanted = 0;
        let refusals = 0;
        const falseAlarmCases: string[] = [];
        let abstained = 0;
        const explained = { shown: 0, withExplanation: 0, proposed: 0 };
        const perCase: Array<{ id: string; detected: number; unexpected: number }> = [];
        const paid: DetectionRecord['answers'] = [];
        for (const c of sample) {
            expected += c.expect.length;
            const shown = targetCall(c, arm, pair.scores);
            if (!shown) continue;
            const answer = answerOf(answers, c.id, arm);
            const raw = answers.find((x) => x.caseId === c.id && x.arm === arm);
            if (raw) paid.push(raw);
            if ('failure' in answer) {
                failures[answer.failure] = (failures[answer.failure] ?? 0) + 1;
                continue;
            }
            calls++;
            const ids = shown.map((f) => f.id);
            const inCall = new Set(ids);
            const want = new Set(c.expect.filter((e) => inCall.has(e.a) && inCall.has(e.b)).map((e) => key(e.a, e.b)));
            const v = validateContinuityPairs(answer.output, ids);
            refusals += Object.values(v.refusals).reduce((n, x) => n + (x ?? 0), 0);
            const got = new Set(v.pairs.map((p) => key(p.a, p.b)));
            if (got.size === 0) abstained++;
            for (const e of (c.explained ?? []).filter((x) => inCall.has(x.a) && inCall.has(x.b))) {
                explained.shown++;
                if (inCall.has(e.by)) explained.withExplanation++;
                if (got.has(key(e.a, e.b))) explained.proposed++;
            }
            const found = [...want].filter((k) => got.has(k)).length;
            shownN += want.size;
            detected += found;
            for (const group of [isPositiveKind(c.kind) ? byKind[c.kind] : null, c.family === 'POSITIVE' || c.family === 'IN_WINDOW' ? byFamily[c.family] : null]) {
                if (!group) continue;
                group.shown += want.size;
                group.detected += found;
            }
            const unexpected = v.pairs.filter((p) => !c.expect.some((e) => key(e.a, e.b) === key(p.a, p.b)));
            const wrong = unexpected.length;
            const planted = plantedFactIds(c);
            unexpectedWithPlanted += unexpected.filter((p) => planted.has(p.a) || planted.has(p.b)).length;
            perCase.push({ id: c.id, detected: found, unexpected: wrong });
            if (wrong > 0) {
                falseAlarms += wrong;
                falseAlarmCases.push(c.id);
            }
        }
        const failed = Object.values(failures).reduce((n, x) => n + x, 0);
        return { arm, calls, failed, failures, expected, shown: shownN, detected, detectionRate: shownN > 0 ? detected / shownN : null, byKind, byFamily, falseAlarms, falseAlarmCases, unexpectedWithPlanted, refusals, abstained, spend: spendOf(paid), explained, perCase };
    });
}

/**
 * The pair's second arm against its first (TYPED against NEWEST_FIRST, SEMANTIC against TYPED), case by case, over the cases both answered: the expected pairs detected (a pair an arm
 * never showed is not detected), and the unexpected pairs proposed, as a mean a case. The interval holds the choice of
 * cases, not the model's own variation from run to run (`paired.ts`).
 */
export function pairedDetection(answers: DetectionRecord['answers'], sample: readonly SelectionCase[] = detectionSample(), cluster: 'byBook' | 'byText' = 'byBook', pair: ArmPair = SHIPPED_PAIR): { detected: PairedComparison; unexpected: PairedComparison } {
    const arms = gradeDetection(answers, sample, pair);
    const of = (arm: DetectionArm) => new Map(arms.find((a) => a.arm === arm)!.perCase.map((p) => [p.id, p] as const));
    const [second, first] = [of(pair.arms[1]), of(pair.arms[0])];
    const both = sample.filter((c) => second.has(c.id) && first.has(c.id));
    const name = (c: SelectionCase) => (cluster === 'byText' ? pairText(c) : c.id);
    return {
        detected: pairedComparison(both.map((c) => ({ cluster: name(c), a: second.get(c.id)!.detected, b: first.get(c.id)!.detected, of: c.expect.length }))),
        unexpected: pairedComparison(both.map((c) => ({ cluster: name(c), a: second.get(c.id)!.unexpected, b: first.get(c.id)!.unexpected, of: 1 }))),
    };
}

export type DetectedOutcome = 'MORE' | 'FEWER' | 'NOT_SETTLED';

/**
 * What the detected pairs settle, by the rule fixed before the FRESH run (docs/reasoning/ROADMAP.md, "How the FRESH run
 * will be read"): MORE when the whole interval is above zero, FEWER when it is below, NOT_SETTLED otherwise. A run with
 * calls that got no answer is settled only if the outcome stands with every case not answered in both arms counted
 * against TYPED (found by NEWEST_FIRST, missed by TYPED), and every IN_WINDOW case was answered in both: a run that is
 * cut short has asked the POSITIVE cases, where TYPED leads, and not yet the recent ones, where it can only lose.
 * Another pair of arms is read the same way, its second arm in TYPED's place (`third-report.ts`).
 */
export function detectedOutcome(answers: DetectionRecord['answers'], sample: readonly SelectionCase[], pair: ArmPair = SHIPPED_PAIR, cluster: 'byBook' | 'byText' = 'byBook'): { outcome: DetectedOutcome; missing: number; recentMissing: number; asRead: PairedComparison; atWorst: PairedComparison } {
    const arms = gradeDetection(answers, sample, pair);
    const of = (arm: DetectionArm) => new Map(arms.find((a) => a.arm === arm)!.perCase.map((p) => [p.id, p.detected] as const));
    const [second, first] = [of(pair.arms[1]), of(pair.arms[0])];
    const expecting = sample.filter((c) => c.expect.length > 0);
    const missing = expecting.filter((c) => !second.has(c.id) || !first.has(c.id));
    const lost = new Set(missing.map((c) => c.id));
    const asRead = pairedDetection(answers, sample, cluster, pair).detected;
    const atWorst = pairedComparison(expecting.map((c) => ({ cluster: cluster === 'byText' ? pairText(c) : c.id, a: lost.has(c.id) ? 0 : second.get(c.id)!, b: lost.has(c.id) ? c.expect.length : first.get(c.id)!, of: c.expect.length })));
    const recentMissing = missing.filter((c) => c.family === 'IN_WINDOW').length;
    const read = (x: PairedComparison): DetectedOutcome => (x.interval === null ? 'NOT_SETTLED' : x.interval[0] > 0 ? 'MORE' : x.interval[1] < 0 ? 'FEWER' : 'NOT_SETTLED');
    return { outcome: recentMissing === 0 && read(asRead) === read(atWorst) ? read(asRead) : 'NOT_SETTLED', missing: missing.length, recentMissing, asRead, atWorst };
}

export type DetectionRecordCheck =
    | { ok: true; sample: DetectionSampleName; arms: ArmDetection[] }
    | { ok: false; reason: 'MALFORMED' | 'SAMPLE_CHANGED' | 'PROMPT_CHANGED' | 'SCORES_CHANGED'; detail: string };

/** `scores`: the committed similarities, which a THIRD record is replayed with and must name. */
export function checkDetectionRecord(raw: unknown, scores: SemanticScores | null = null): DetectionRecordCheck {
    const parsed = DetectionRecordSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, reason: 'MALFORMED', detail: parsed.error.issues.map((i) => i.path.join('.')).join(', ') };
    const r = parsed.data;
    const name = (Object.keys(DETECTION_SAMPLES) as DetectionSampleName[]).find((n) => detectionSampleDigest(DETECTION_SAMPLES[n]()) === r.sample.hash);
    if (!name) return { ok: false, reason: 'SAMPLE_CHANGED', detail: 'the sampled cases changed since the record was made' };
    if (r.promptVersion !== CONTINUITY_PROMPT_VERSION || r.promptHash !== detectionPromptHash()) return { ok: false, reason: 'PROMPT_CHANGED', detail: 'the continuity prompt changed since the record was made' };
    // Null when they are wanted and not there: no record names that.
    const selectedBy = name === 'THIRD' ? scores && scoresDigest(scores) : undefined;
    if (r.sample.scores !== selectedBy) return { ok: false, reason: 'SCORES_CHANGED', detail: 'the similarities the run selected by are not the ones at hand' };
    return { ok: true, sample: name, arms: gradeDetection(r.answers, DETECTION_SAMPLES[name](), armPairFor(name, scores)) };
}

export async function detectionRecord(checker: FactExtractor | null, checkerId: string | null, name: DetectionSampleName, ranAt: Date = new Date(), save?: (soFar: DetectionRecord) => void, scores: SemanticScores | null = null): Promise<DetectionRecord> {
    const pair = armPairFor(name, scores);
    const sample = DETECTION_SAMPLES[name]();
    const record: DetectionRecord = {
        format: DETECTION_RECORD_FORMAT,
        sample: { hash: detectionSampleDigest(sample), ...(pair.scores ? { scores: scoresDigest(pair.scores) } : {}) },
        promptVersion: CONTINUITY_PROMPT_VERSION,
        promptHash: detectionPromptHash(),
        generator: checker ? { kind: 'model', id: checkerId ?? 'model' } : { kind: 'structural', id: REFERENCE_DETECTION_CHECKER_ID },
        ranAt: ranAt.toISOString(),
        answers: [],
    };
    const answers = await detectionAnswers(checker ?? 'reference', sample, save && ((soFar) => save({ ...record, answers: soFar })), pair, name === 'THIRD');
    return { ...record, answers };
}
