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
 *                 filler plants contradictions of its own (`false-alarms.ts`), and one call asked twice differs by tens
 *
 * A CALL THE MODEL NEVER ANSWERED IS NOT AN ANSWER. It is recorded with its error code and no output, counted `failed`,
 * and left out of every other figure: not a miss, not a clean "no contradictions". A refusal no later call can escape
 * (the budget, the kill switch) ends the run, and what was never asked counts as failed too. When both arms send the
 * same call it is asked ONCE and both record that answer, so a difference between the arms is never the model's own
 * variation on one input. (Run 50140881012 predates both rules: its empty answers cannot be told from failures.)
 *
 * A record holds the raw answers and no figure; every report replays them, as the other evaluation records do. It is a
 * REPORT, never a production gate: the prompt is unchanged and its D11 record stands. The holdout was run once for
 * selection (I1); using it here tunes nothing, because the selector is frozen and only the model is measured.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { combinedPromptHash, promptContentHash } from '@/lib/ai/prompt-hash';
import type { ExtractFailure, FactExtractor } from '@/lib/sources/extractor';
import { CONTINUITY_PROMPT, CONTINUITY_PROMPT_VERSION, continuityBlocks, type CheckedFactLine } from '../../prompt';
import { ContinuityOutputSchema } from '../../schema';
import { validateContinuityPairs } from '../../validate';
import { ARM_SELECTORS } from './arms';
import { splitCases, type PositiveKind, type SelectionCase, type SelectionFact } from './cases';
import { replayPass } from './pipeline';

export const DETECTION_RECORD_FORMAT = 'inkquisitor-selection-detection/1';
export const REFERENCE_DETECTION_CHECKER_ID = 'reference-selection-detection.1';
export type DetectionArm = 'NEWEST_FIRST' | 'TYPED';
export const DETECTION_ARMS: readonly DetectionArm[] = ['NEWEST_FIRST', 'TYPED'];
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
    const holdout = [...splitCases('holdout')].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const positives = KINDS.flatMap((k) => holdout.filter((c) => c.family === 'POSITIVE' && c.kind === k).slice(0, POSITIVES_PER_KIND));
    const inWindow = holdout.filter((c) => c.family === 'IN_WINDOW').slice(0, IN_WINDOW_CASES);
    const clean = holdout.filter((c) => c.family === 'CLEAN').slice(0, CLEAN_CASES);
    return [...positives, ...inWindow, ...clean];
}

export function detectionSampleDigest(sample: readonly SelectionCase[] = detectionSample()): string {
    return `sha256:${createHash('sha256').update(JSON.stringify(sample)).digest('hex')}`;
}

/** The call that shows the case's newest target fact (its trigger), under the arm. Null: no call showed it. */
export function targetCall(c: SelectionCase, arm: DetectionArm): SelectionFact[] | null {
    const sel = ARM_SELECTORS[arm];
    const replay = replayPass(c, sel ? { selectOversized: sel } : {});
    const target = c.facts.filter((f) => f.subjectId === c.target);
    const trigger = target.reduce((a, b) => (b.arrivedAt > a.arrivedAt ? b : a));
    const byId = new Map(c.facts.map((f) => [f.id, f] as const));
    const call = replay.calls.find((ids) => ids.includes(trigger.id));
    return call ? call.map((id) => byId.get(id)!) : null;
}

/** Every statement begins with its subject's name (the case builder's shape): the name the production line carries. */
const subjectNameOf = (f: SelectionFact): string => f.statement.split(' ')[0];

export function callLines(facts: readonly SelectionFact[]): CheckedFactLine[] {
    return facts.map((f) => ({ predicate: f.predicate, subjectName: subjectNameOf(f), statement: f.statement, storyTimeFrom: f.storyTimeFrom, storyTimeTo: f.storyTimeTo, at: null }));
}

export function detectionPromptHash(): string {
    return combinedPromptHash([promptContentHash(CONTINUITY_PROMPT, ContinuityOutputSchema)]);
}

const SHA256 = z.string().regex(/^sha256:[0-9a-f]{64}$/);

export const DetectionRecordSchema = z
    .object({
        format: z.literal(DETECTION_RECORD_FORMAT),
        sample: z.object({ hash: SHA256 }).strict(),
        promptVersion: z.string().min(1).max(200),
        promptHash: SHA256,
        generator: z.object({ kind: z.enum(['structural', 'model']), id: z.string().min(1).max(128) }).strict(),
        ranAt: z.iso.datetime(),
        answers: z
            .array(
                z
                    .object({
                        caseId: z.string().min(1).max(80),
                        arm: z.enum(['NEWEST_FIRST', 'TYPED']),
                        output: z.unknown(),
                        /** The error code of a call that gave no answer (its `output` is null). Absent: the model answered. */
                        failure: z.string().min(1).max(80).optional(),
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

type RawAnswer = Pick<DetectionRecord['answers'][number], 'output' | 'failure'>;

export async function detectionAnswers(checker: FactExtractor | 'reference', sample: readonly SelectionCase[] = detectionSample()): Promise<DetectionRecord['answers']> {
    const answers: DetectionRecord['answers'] = [];
    let ended = false;
    for (const c of sample) {
        const asked = new Map<string, RawAnswer>();
        for (const arm of DETECTION_ARMS) {
            const shown = targetCall(c, arm);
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
                const r = await checker.extract({ data: continuityBlocks({ facts: callLines(shown), orders: [] }), bookId: null });
                asked.set(call, r.ok ? { output: r.output } : { output: null, failure: r.errorCode });
                if (!r.ok) ended = RUN_ENDING.has(r.failure);
            }
            const answer = asked.get(call);
            if (answer) answers.push({ caseId: c.id, arm, ...answer });
        }
        if (ended) break;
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
    readonly refusals: number;
}

const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function gradeDetection(answers: DetectionRecord['answers'], sample: readonly SelectionCase[] = detectionSample()): ArmDetection[] {
    return DETECTION_ARMS.map((arm) => {
        let calls = 0;
        const failures: Record<string, number> = {};
        const none = () => ({ shown: 0, detected: 0 });
        const byKind = Object.fromEntries(KINDS.map((k) => [k, none()])) as Record<PositiveKind, { shown: number; detected: number }>;
        const byFamily = { POSITIVE: none(), IN_WINDOW: none() };
        let expected = 0;
        let shownN = 0;
        let detected = 0;
        let falseAlarms = 0;
        let refusals = 0;
        const falseAlarmCases: string[] = [];
        for (const c of sample) {
            expected += c.expect.length;
            const shown = targetCall(c, arm);
            if (!shown) continue;
            const answer = answerOf(answers, c.id, arm);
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
            const found = [...want].filter((k) => got.has(k)).length;
            shownN += want.size;
            detected += found;
            for (const group of [c.kind ? byKind[c.kind] : null, c.family === 'CLEAN' ? null : byFamily[c.family]]) {
                if (!group) continue;
                group.shown += want.size;
                group.detected += found;
            }
            const wrong = [...got].filter((k) => !c.expect.some((e) => key(e.a, e.b) === k)).length;
            if (wrong > 0) {
                falseAlarms += wrong;
                falseAlarmCases.push(c.id);
            }
        }
        const failed = Object.values(failures).reduce((n, x) => n + x, 0);
        return { arm, calls, failed, failures, expected, shown: shownN, detected, detectionRate: shownN > 0 ? detected / shownN : null, byKind, byFamily, falseAlarms, falseAlarmCases, refusals };
    });
}

export type DetectionRecordCheck = { ok: true; arms: ArmDetection[] } | { ok: false; reason: 'MALFORMED' | 'SAMPLE_CHANGED' | 'PROMPT_CHANGED'; detail: string };

export function checkDetectionRecord(raw: unknown): DetectionRecordCheck {
    const parsed = DetectionRecordSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, reason: 'MALFORMED', detail: parsed.error.issues.map((i) => i.path.join('.')).join(', ') };
    const r = parsed.data;
    if (r.sample.hash !== detectionSampleDigest()) return { ok: false, reason: 'SAMPLE_CHANGED', detail: 'the sampled cases changed since the record was made' };
    if (r.promptVersion !== CONTINUITY_PROMPT_VERSION || r.promptHash !== detectionPromptHash()) return { ok: false, reason: 'PROMPT_CHANGED', detail: 'the continuity prompt changed since the record was made' };
    return { ok: true, arms: gradeDetection(r.answers) };
}

export async function detectionRecord(checker: FactExtractor | null, checkerId: string | null, ranAt: Date = new Date()): Promise<DetectionRecord> {
    return {
        format: DETECTION_RECORD_FORMAT,
        sample: { hash: detectionSampleDigest() },
        promptVersion: CONTINUITY_PROMPT_VERSION,
        promptHash: detectionPromptHash(),
        generator: checker ? { kind: 'model', id: checkerId ?? 'model' } : { kind: 'structural', id: REFERENCE_DETECTION_CHECKER_ID },
        ranAt: ranAt.toISOString(),
        answers: await detectionAnswers(checker ?? 'reference'),
    };
}
