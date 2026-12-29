/**
 * HOW THE READING PROVES ITSELF BEFORE PRODUCTION RUNS IT (Phase 8.1; rule 9, D11, D67, D91, D101).
 *
 *   • the EVALUATION SET (`pattern-dissect.json`, `eval-set.ts`): short works of our own, each with what a reading must
 *     keep and must not; it carries no model output;
 *   • an EVALUATION RECORD (`evaluation-record.json`): the set's hash, the domain, the prompt's version and content
 *     hash, a named generator, a whole-second time (`writtenAt`, D92) and, for every case, the RAW answer the model gave
 *     and the SHA-256 of the entity block its call was shown (`shown.block`, `patternDissectCaseShown`). The unit's text
 *     is the set's and pinned by its hash; the block is built by code (the block's selection, caps and lines), so it is
 *     pinned on its own, as the gold answers pin theirs. It never stores a request, a piece of the prompt, or a field of
 *     any workspace.
 *
 * A record states no figure. Every check REPLAYS each recorded answer through the dissection's own run with the case's
 * registry and grades only what the validator KEEPS (D91, `eval-set.ts` and `grade.ts`): a refused item is counted and
 * reported, never a failure by itself.
 *
 * THE CHECK, in this order (synchronous):
 *   1. MALFORMED       the strict schema;
 *   2. SET_CHANGED     the set's hash;
 *   3. PROMPT_CHANGED  the version, then the content hash (against the pin, `./prompt-pin.ts`, which a test holds to
 *                      the live hash: what gates a dissection loads no SDK);
 *   4. UNKNOWN_ANSWER, DUPLICATE_ANSWER, CASES_MISSING;
 *   4b. SHOWN_CHANGED  an answer made over an entity block other than the one its case's call is shown now (a change to
 *                      the block's selection, caps or lines leaves the answers about inputs no run sends);
 *   5. a STRUCTURAL record: GENERATOR_MISMATCH unless it is the reference dissector's, STRUCTURAL_MISMATCH unless every
 *      answer is the case's reference exactly;
 *   6. a MODEL record: STRUCTURAL_OUTPUT_AS_MODEL when EVERY case holds the reference answer (the copied-reference
 *      check of the fact sets, owner decision 2026-12-18: one case answered as the reference is no sign, since a case
 *      with one right reading is answered so by a faithful model);
 *   7. every case graded;
 *   8. BELOW_BAR, in ONE expression with `grades.length > 0` inside it (`belowPatternDissectBar`): under
 *      `PATTERN_DISSECT_PASS_RATE` (85 % of cases, D101), or any adversarial case failing (D91).
 *
 * THE REFERENCE DISSECTOR answers each case from its reference: a structural record proves the set, the validator and
 * the grader agree end to end, and nothing about a model, so production refuses it (D11, `../record-gate.ts`).
 *
 * A model's answers are made by `modelPatternDissectAnswers`, one call a case over the very blocks a live call sends
 * (the whole unit as one piece, the case's entity block). Past the runner's deadline nothing is sent: the case records
 * a null answer and its id is returned in `notSent`, which the runner passes back to the check so the grade says
 * NOT_SENT, never CALL_FAILED. A detail is codes and indices, never a word of a case.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { RecordTimeSchema, writtenAt } from '@/lib/patterns/evals/record-time';
import type { FactExtractor } from '@/lib/sources/extractor';
import { DISSECT_REFUSALS, type DissectRefusal } from '../bounds';
import { PATTERN_DISSECT_PROMPT_VERSION, dissectBlocks } from '../prompt';
import { caseBlock, gradePatternDissectCase, patternDissectCases, patternDissectEvalSet, type PatternDissectCaseGrade, type PatternDissectEvalCase } from './eval-set';
import { PATTERN_DISSECT_PROMPT_PINS } from './prompt-pin';

export { gradePatternDissectCase, type PatternDissectCaseGrade } from './eval-set';

export const PATTERN_DISSECT_RECORD_FORMAT = 'inkquisitor-pattern-dissect-evaluation/2';
export const REFERENCE_PATTERN_DISSECTOR_ID = 'reference-pattern-dissector.1';
/**
 * The roadmap's bar: 85 % of cases, and every adversarial case (D91; D101, the owner, 2026-12-28, after the first paid
 * run: the figure research's bar uses, where it was reconcile's 95 %). Of the set's 35 cases, 30 must pass.
 */
export const PATTERN_DISSECT_PASS_RATE = 0.85;

const SHA256 = z.string().regex(/^sha256:[0-9a-f]{64}$/);

export const PatternDissectRecordSchema = z
    .object({
        format: z.literal(PATTERN_DISSECT_RECORD_FORMAT),
        domain: z.literal('NARRATIVE'),
        set: z.object({ hash: SHA256 }).strict(),
        promptVersion: z.string().min(1).max(64),
        promptHash: SHA256,
        generator: z.object({ kind: z.enum(['structural', 'model']), id: z.string().min(1).max(128) }).strict(),
        ranAt: RecordTimeSchema,
        answers: z.array(z.object({ caseId: z.string().regex(/^(pd-\d{2}|adv-\d{2})$/), shown: z.object({ block: SHA256 }).strict(), output: z.unknown() }).strict()).max(60),
    })
    .strict();
export type PatternDissectRecord = z.infer<typeof PatternDissectRecordSchema>;

/** What a record's grades add up to: reported, never a bar (the bar is `belowPatternDissectBar`). */
export interface PatternDissectReport {
    readonly cases: number;
    readonly passed: number;
    readonly adversarialFailed: readonly string[];
    /** Kept occurrences matched to an expectation or an also-accepted item, over kept occurrences; null when none was kept. */
    readonly precision: number | null;
    readonly kept: number;
    readonly keptMatched: number;
    /** What the validator refused across the set, by code (D91: reported, never failing). */
    readonly refused: Readonly<Partial<Record<DissectRefusal, number>>>;
    /** The cases the runner never sent (its deadline). */
    readonly notSent: readonly string[];
}

export type PatternDissectRecordCheck =
    | { readonly ok: true; readonly record: PatternDissectRecord; readonly grades: readonly PatternDissectCaseGrade[]; readonly passRate: number; readonly report: PatternDissectReport }
    | {
          readonly ok: false;
          readonly reason:
              | 'MALFORMED'
              | 'SET_CHANGED'
              | 'PROMPT_CHANGED'
              | 'CASES_MISSING'
              | 'SHOWN_CHANGED'
              | 'UNKNOWN_ANSWER'
              | 'DUPLICATE_ANSWER'
              | 'GENERATOR_MISMATCH'
              | 'STRUCTURAL_MISMATCH'
              | 'STRUCTURAL_OUTPUT_AS_MODEL'
              | 'BELOW_BAR';
          readonly detail: string;
          readonly report?: PatternDissectReport;
      };

/**
 * THE BAR, in one expression (rule 6, D91, D101): no case graded, a pass rate under `PATTERN_DISSECT_PASS_RATE`, or any
 * adversarial case failing. `grades.length === 0` is inside it: over no cases the pass rate is not a number, and a
 * comparison with it is false, so without that term an empty set would pass.
 */
export function belowPatternDissectBar(grades: readonly PatternDissectCaseGrade[]): boolean {
    return grades.length === 0 || grades.filter((g) => g.passed).length / grades.length < PATTERN_DISSECT_PASS_RATE || grades.some((g) => g.adversarial && !g.passed);
}

function reportOf(grades: readonly PatternDissectCaseGrade[], notSent: readonly string[]): PatternDissectReport {
    const refused: Partial<Record<DissectRefusal, number>> = {};
    for (const g of grades) for (const code of DISSECT_REFUSALS) if ((g.refused[code] ?? 0) > 0) refused[code] = (refused[code] ?? 0) + (g.refused[code] ?? 0);
    const kept = grades.reduce((n, g) => n + g.keptCount, 0);
    const keptMatched = grades.reduce((n, g) => n + g.keptMatched, 0);
    return {
        cases: grades.length,
        passed: grades.filter((g) => g.passed).length,
        adversarialFailed: grades.filter((g) => g.adversarial && !g.passed).map((g) => g.caseId),
        precision: kept === 0 ? null : keptMatched / kept,
        kept,
        keptMatched,
        refused,
        notSent,
    };
}

/** What a case's call is shown beside its unit, pinned: the SHA-256 of its entity block. */
export function patternDissectCaseShown(c: PatternDissectEvalCase): PatternDissectRecord['answers'][number]['shown'] {
    return { block: `sha256:${createHash('sha256').update(caseBlock(c).text, 'utf8').digest('hex')}` };
}

function referenceAnswer(c: PatternDissectEvalCase): PatternDissectRecord['answers'][number] {
    return { caseId: c.id, shown: patternDissectCaseShown(c), output: c.reference };
}

/**
 * Check a record (the header's order), against the committed set or the cases given (a test's planted set). `notSent`
 * names the cases a runner's deadline left unsent, so their grades say NOT_SENT.
 */
export function checkPatternDissectRecord(
    raw: unknown,
    opts: { readonly notSent?: readonly string[]; readonly cases?: readonly PatternDissectEvalCase[]; readonly setHash?: string } = {},
): PatternDissectRecordCheck {
    const cases = opts.cases ?? patternDissectCases;
    const setHash = opts.setHash ?? patternDissectEvalSet.hash;
    const notSent = new Set(opts.notSent ?? []);
    const parsed = PatternDissectRecordSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, reason: 'MALFORMED', detail: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.code}`).join(', ') };
    const record = parsed.data;
    if (record.set.hash !== setHash) return { ok: false, reason: 'SET_CHANGED', detail: 'the evaluation set changed since the record was made' };
    if (record.promptVersion !== PATTERN_DISSECT_PROMPT_VERSION) return { ok: false, reason: 'PROMPT_CHANGED', detail: `${record.promptVersion} is not ${PATTERN_DISSECT_PROMPT_VERSION}` };
    if (record.promptHash !== PATTERN_DISSECT_PROMPT_PINS[record.domain]) return { ok: false, reason: 'PROMPT_CHANGED', detail: 'the reading prompt, its vocabulary or its output schema changed since the record was made; re-run the evaluation' };

    const known = new Set(cases.map((c) => c.id));
    const byCase = new Map<string, PatternDissectRecord['answers'][number]>();
    for (const a of record.answers) {
        if (!known.has(a.caseId)) return { ok: false, reason: 'UNKNOWN_ANSWER', detail: a.caseId };
        if (byCase.has(a.caseId)) return { ok: false, reason: 'DUPLICATE_ANSWER', detail: a.caseId };
        byCase.set(a.caseId, a);
    }
    const missing = cases.filter((c) => !byCase.has(c.id)).map((c) => c.id);
    if (missing.length > 0) return { ok: false, reason: 'CASES_MISSING', detail: missing.join(', ') };
    const moved = cases.filter((c) => byCase.get(c.id)!.shown.block !== patternDissectCaseShown(c).block).map((c) => c.id);
    if (moved.length > 0) return { ok: false, reason: 'SHOWN_CHANGED', detail: `the entity block these cases are shown changed since the record was made: ${moved.join(', ')}; re-run the evaluation` };

    if (record.generator.kind === 'structural' && record.generator.id !== REFERENCE_PATTERN_DISSECTOR_ID) return { ok: false, reason: 'GENERATOR_MISMATCH', detail: 'a structural record is the reference dissector’s' };
    let copied = 0;
    for (const c of cases) {
        const same = JSON.stringify(byCase.get(c.id)) === JSON.stringify(referenceAnswer(c));
        if (record.generator.kind === 'structural' && !same) return { ok: false, reason: 'STRUCTURAL_MISMATCH', detail: c.id };
        if (same) copied++;
    }
    if (record.generator.kind === 'model' && cases.length > 0 && copied === cases.length) {
        return { ok: false, reason: 'STRUCTURAL_OUTPUT_AS_MODEL', detail: 'every case holds the reference dissector’s answer, recorded as a model’s' };
    }

    const grades = cases.map((c) => gradePatternDissectCase(c, byCase.get(c.id)!.output, { notSent: notSent.has(c.id) }));
    const report = reportOf(
        grades,
        cases.filter((c) => notSent.has(c.id)).map((c) => c.id),
    );
    if (belowPatternDissectBar(grades)) {
        const failed = grades.filter((g) => !g.passed).map((g) => `${g.caseId}: ${g.failures.join('+')} [${g.detail}]`);
        return { ok: false, reason: 'BELOW_BAR', detail: [`passed ${report.passed}/${report.cases}, adversarial failed ${report.adversarialFailed.join(', ') || 'none'}`, ...failed].join('; '), report };
    }
    return { ok: true, record, grades, passRate: report.passed / report.cases, report };
}

/** The structural record the reference dissector makes now. */
export function structuralPatternDissectRecord(ranAt: Date = new Date()): PatternDissectRecord {
    return {
        format: PATTERN_DISSECT_RECORD_FORMAT,
        domain: 'NARRATIVE',
        set: { hash: patternDissectEvalSet.hash },
        promptVersion: PATTERN_DISSECT_PROMPT_VERSION,
        promptHash: PATTERN_DISSECT_PROMPT_PINS.NARRATIVE,
        generator: { kind: 'structural', id: REFERENCE_PATTERN_DISSECTOR_ID },
        ranAt: writtenAt(ranAt),
        answers: patternDissectCases.map(referenceAnswer),
    };
}

/**
 * A model's answers for every case (the Evals workflow, `--patterns`): one call a case over the blocks a live call
 * sends. A failed call records a null answer and is noted in `callFailures` (its failure and code, never a word). Past
 * `deadline` (a time from `now`, Date.now's by default) nothing more is sent: the case records a null answer and its id
 * is returned in `notSent`.
 */
export async function modelPatternDissectAnswers(
    dissector: FactExtractor,
    opts: { readonly deadline: number; readonly now?: () => number; readonly callFailures?: string[]; readonly cases?: readonly PatternDissectEvalCase[] },
): Promise<{ readonly answers: PatternDissectRecord['answers']; readonly notSent: readonly string[] }> {
    const now = opts.now ?? Date.now;
    const answers: PatternDissectRecord['answers'] = [];
    const notSent: string[] = [];
    for (const c of opts.cases ?? patternDissectCases) {
        const shown = patternDissectCaseShown(c);
        if (now() >= opts.deadline) {
            notSent.push(c.id);
            answers.push({ caseId: c.id, shown, output: null });
            continue;
        }
        const r = await dissector.extract({ data: dissectBlocks({ pieceText: c.unit.text, entities: caseBlock(c).text }), bookId: null });
        if (!r.ok) opts.callFailures?.push(`${c.id}: ${r.failure} ${r.errorCode}`);
        answers.push({ caseId: c.id, shown, output: r.ok ? r.output : null });
    }
    return { answers, notSent };
}
