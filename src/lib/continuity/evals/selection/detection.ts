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
 *   false alarms  a proposed pair no case expects (CLEAN cases expect none)
 *
 * A record holds the raw answers and no figure; every report replays them, as the other evaluation records do. It is a
 * REPORT, never a production gate: the prompt is unchanged and its D11 record stands. The holdout was run once for
 * selection (I1); using it here tunes nothing, because the selector is frozen and only the model is measured.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { combinedPromptHash, promptContentHash } from '@/lib/ai/prompt-hash';
import type { FactExtractor } from '@/lib/sources/extractor';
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
        answers: z.array(z.object({ caseId: z.string().min(1).max(80), arm: z.enum(['NEWEST_FIRST', 'TYPED']), output: z.unknown() }).strict()).max(200),
    })
    .strict();
export type DetectionRecord = z.infer<typeof DetectionRecordSchema>;

/** The reference checker: names exactly the case's expected pairs that the call shows (proves set, wiring and grader). */
export function referenceDetectionOutput(c: SelectionCase, shown: readonly SelectionFact[]): unknown {
    const index = new Map(shown.map((f, i) => [f.id, i + 1] as const));
    const contradictions = c.expect.filter((e) => index.has(e.a) && index.has(e.b)).map((e) => ({ first: index.get(e.a)!, second: index.get(e.b)!, kind: 'OTHER' }));
    return { contradictions };
}

export async function detectionAnswers(checker: FactExtractor | 'reference', sample: readonly SelectionCase[] = detectionSample()): Promise<DetectionRecord['answers']> {
    const answers: DetectionRecord['answers'] = [];
    for (const c of sample) {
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
            const r = await checker.extract({ data: continuityBlocks({ facts: callLines(shown), orders: [] }), bookId: null });
            answers.push({ caseId: c.id, arm, output: r.ok ? r.output : { contradictions: [] } });
        }
    }
    return answers;
}

export interface ArmDetection {
    readonly arm: DetectionArm;
    readonly calls: number;
    /** Expected pairs over the sample (POSITIVE and IN_WINDOW cases). */
    readonly expected: number;
    /** Expected pairs the arm's call showed together. */
    readonly shown: number;
    /** Shown expected pairs the model proposed. */
    readonly detected: number;
    /** detected / shown; null when nothing was shown (not assessed). */
    readonly detectionRate: number | null;
    /** Proposed pairs no case expects, and the cases they fell in. */
    readonly falseAlarms: number;
    readonly falseAlarmCases: readonly string[];
    readonly refusals: number;
}

const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function gradeDetection(answers: DetectionRecord['answers'], sample: readonly SelectionCase[] = detectionSample()): ArmDetection[] {
    return DETECTION_ARMS.map((arm) => {
        let calls = 0;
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
            calls++;
            const ids = shown.map((f) => f.id);
            const inCall = new Set(ids);
            const want = new Set(c.expect.filter((e) => inCall.has(e.a) && inCall.has(e.b)).map((e) => key(e.a, e.b)));
            shownN += want.size;
            const answer = answers.find((a) => a.caseId === c.id && a.arm === arm);
            const v = validateContinuityPairs(answer?.output ?? { contradictions: [] }, ids);
            refusals += Object.values(v.refusals).reduce((n, x) => n + (x ?? 0), 0);
            const got = new Set(v.pairs.map((p) => key(p.a, p.b)));
            for (const k of want) if (got.has(k)) detected++;
            const wrong = [...got].filter((k) => !c.expect.some((e) => key(e.a, e.b) === k)).length;
            if (wrong > 0) {
                falseAlarms += wrong;
                falseAlarmCases.push(c.id);
            }
        }
        return { arm, calls, expected, shown: shownN, detected, detectionRate: shownN > 0 ? detected / shownN : null, falseAlarms, falseAlarmCases, refusals };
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
