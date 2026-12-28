/**
 * THE GOLD REPORT (Phase 8.1; D11, D68, D71): how a model's readings of the two works' excerpts (`./gold-set.ts`) grade.
 * A REPORT, NEVER PART OF THE BAR: no record gate, usecase or page imports it, and nothing refuses on it. The catalogue
 * is dissected from these same texts, so a figure over them says how the reading does on the material the catalogue is
 * reviewed from, not whether production may read.
 *
 * ─── THE ANSWERS (`gold-answers.json`, format `inkquisitor-pattern-dissect-gold-answers/1`) ─────────────────────────
 *
 * The raw answer a model gave for every excerpt, made by `modelPatternDissectGoldAnswers` in the Evals workflow, and
 * PINNED TO WHAT THE MODEL WAS SHOWN, never to the hand-written expectations: the prompt's version and content hash (the
 * pin, `./prompt-pin.ts`), and for each answer the SHA-256 of the excerpt's text and of the entity block it was shown.
 * Editing an excerpt's expectations or its reference therefore re-grades the same answers; changing its text, its
 * entities (the block), the prompt, the vocabulary or the output schema makes the answers made under the old ones
 * STALE. Until an Evals run replaces it, the committed file is the reference dissector's (`structuralGoldAnswers`),
 * which proves only that the set, the validator and the grader agree end to end.
 *
 * ─── THE REPORT ─────────────────────────────────────────────────────────────────────────────────────────────────────
 *
 *   MISSING   the answers do not read (MALFORMED), or name one excerpt twice (DUPLICATE_ANSWER): nothing is graded.
 *   STALE     some answers were not made for what the set shows now: the prompt changed (PROMPT_CHANGED: every
 *             excerpt), an excerpt's text or block changed (SHOWN_CHANGED), an excerpt has no answer (ANSWERS_MISSING),
 *             or an answer names no excerpt of the set (UNKNOWN_ANSWER). An excerpt whose answer is stale or missing is
 *             not graded (STALE_ANSWER, NO_ANSWER); every other one is.
 *   CURRENT   every excerpt has an answer made for exactly what it shows.
 *
 * Each graded answer is replayed through the dissection's own run and only what the validator KEEPS is graded, by the
 * bar's matcher (D71; `gradeGoldExcerpt`). A refused item is counted, never a failure by itself. A case PASSES only when
 * every one of its excerpts was graded and passed, FAILS when one graded excerpt failed, and is NOT ASSESSED otherwise
 * (rule 6: a case none of whose excerpts was graded says nothing). The rendering (`renderGoldReport`) carries ids,
 * passage locators, codes and counts: never a case's title, a word of a work, a gloss or a quote.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { RecordTimeSchema, writtenAt } from '@/lib/patterns/evals/record-time';
import { passageLocator, type Passage } from '@/lib/patterns/vocabulary';
import type { FactExtractor } from '@/lib/sources/extractor';
import { DISSECT_REFUSALS, type DissectRefusal } from '../bounds';
import { PATTERN_DISSECT_PROMPT_VERSION, dissectBlocks } from '../prompt';
import { REFERENCE_PATTERN_DISSECTOR_ID } from './evaluation';
import {
    goldBlock,
    goldExcerptText,
    gradeGoldExcerpt,
    patternDissectGoldCases,
    patternDissectGoldExcerpts,
    patternDissectGoldSet,
    type PatternDissectGoldCase,
    type PatternDissectGoldExcerpt,
    type PatternDissectGoldGrade,
} from './gold-set';
import { PATTERN_DISSECT_PROMPT_PINS } from './prompt-pin';
import committedAnswers from './gold-answers.json';

export const PATTERN_DISSECT_GOLD_ANSWERS_FORMAT = 'inkquisitor-pattern-dissect-gold-answers/1';

const SHA256 = z.string().regex(/^sha256:[0-9a-f]{64}$/);

export const PatternDissectGoldAnswersSchema = z
    .object({
        format: z.literal(PATTERN_DISSECT_GOLD_ANSWERS_FORMAT),
        domain: z.literal('NARRATIVE'),
        promptVersion: z.string().min(1).max(64),
        promptHash: SHA256,
        generator: z.object({ kind: z.enum(['structural', 'model']), id: z.string().min(1).max(128) }).strict(),
        ranAt: RecordTimeSchema,
        answers: z
            .array(
                z
                    .object({
                        excerptId: z.string().regex(/^g\d{2}[a-z]$/),
                        shown: z.object({ text: SHA256, block: SHA256 }).strict(),
                        output: z.unknown(),
                    })
                    .strict(),
            )
            .max(60),
    })
    .strict();
export type PatternDissectGoldAnswers = z.infer<typeof PatternDissectGoldAnswersSchema>;
type GoldAnswer = PatternDissectGoldAnswers['answers'][number];

export type GoldReportStatus = 'CURRENT' | 'STALE' | 'MISSING';
export type GoldReportReason = 'MALFORMED' | 'DUPLICATE_ANSWER' | 'PROMPT_CHANGED' | 'SHOWN_CHANGED' | 'ANSWERS_MISSING' | 'UNKNOWN_ANSWER';

/** One excerpt in the report: graded, or why not. */
export type GoldExcerptReport =
    | { readonly excerptId: string; readonly caseId: string; readonly passage: string; readonly status: 'GRADED'; readonly grade: PatternDissectGoldGrade }
    | { readonly excerptId: string; readonly caseId: string; readonly passage: string; readonly status: 'STALE_ANSWER' | 'NO_ANSWER' | 'NOT_READ'; readonly grade: null };

export interface GoldCaseReport {
    readonly caseId: string;
    readonly status: 'PASSED' | 'FAILED' | 'NOT_ASSESSED';
    readonly excerpts: number;
    readonly graded: number;
    readonly passed: number;
}

export interface PatternDissectGoldReport {
    readonly status: GoldReportStatus;
    readonly reasons: readonly GoldReportReason[];
    readonly generator: PatternDissectGoldAnswers['generator'] | null;
    readonly ranAt: string | null;
    readonly setHash: string;
    readonly cases: readonly GoldCaseReport[];
    readonly excerpts: readonly GoldExcerptReport[];
    readonly totals: {
        readonly cases: number;
        readonly casesPassed: number;
        readonly casesFailed: number;
        readonly excerpts: number;
        readonly graded: number;
        readonly passed: number;
        /** Kept occurrences matched to an expectation or an also-accepted item, over kept occurrences; null when none was kept. */
        readonly precision: number | null;
        readonly kept: number;
        readonly keptMatched: number;
        /** What the validator refused across the graded answers, by code (D71: reported, never failing). */
        readonly refused: Readonly<Partial<Record<DissectRefusal, number>>>;
    };
    /** Answers naming an excerpt the set does not hold, by id. */
    readonly unknownAnswers: readonly string[];
    /** The excerpts the runner never sent (its deadline): graded NOT_SENT. */
    readonly notSent: readonly string[];
    /** A model's answers that are every excerpt's reference, exactly: reported, since the report refuses nothing. */
    readonly copiedReference: boolean;
}

const digest = (text: string) => `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`;

/** What an excerpt's call is shown, pinned: the excerpt's text and its entity block. */
export function goldShown(e: PatternDissectGoldExcerpt): GoldAnswer['shown'] {
    return { text: `sha256:${e.sha256}`, block: digest(goldBlock(e).text) };
}

const caseOf = (cases: readonly PatternDissectGoldCase[]) => {
    const byExcerpt = new Map<string, string>();
    for (const c of cases) for (const x of c.excerpts) byExcerpt.set(x, c.id);
    return (excerptId: string) => byExcerpt.get(excerptId) ?? '';
};

const passageOf = (e: PatternDissectGoldExcerpt): string => passageLocator(e.passage as Passage);

/**
 * The report over a set of answers (the committed ones by default), against the committed set or the excerpts and cases
 * given (a test's planted set). `notSent` names the excerpts a runner's deadline left unsent, so they grade NOT_SENT.
 */
export function patternDissectGoldReport(
    raw: unknown = committedAnswers,
    opts: { readonly notSent?: readonly string[]; readonly excerpts?: readonly PatternDissectGoldExcerpt[]; readonly cases?: readonly PatternDissectGoldCase[] } = {},
): PatternDissectGoldReport {
    const excerpts = opts.excerpts ?? patternDissectGoldExcerpts;
    const cases = opts.cases ?? patternDissectGoldCases;
    const caseIdOf = caseOf(cases);
    const notSent = new Set(opts.notSent ?? []);
    const notRead = (reason: GoldReportReason): PatternDissectGoldReport =>
        assemble({
            status: 'MISSING',
            reasons: [reason],
            generator: null,
            ranAt: null,
            excerpts: excerpts.map((e) => ({ excerptId: e.id, caseId: caseIdOf(e.id), passage: passageOf(e), status: 'NOT_READ', grade: null })),
            cases,
            unknownAnswers: [],
            notSent: [],
            copiedReference: false,
        });

    const parsed = PatternDissectGoldAnswersSchema.safeParse(raw);
    if (!parsed.success) return notRead('MALFORMED');
    const answers = parsed.data;
    const byExcerpt = new Map<string, GoldAnswer>();
    for (const a of answers.answers) {
        if (byExcerpt.has(a.excerptId)) return notRead('DUPLICATE_ANSWER');
        byExcerpt.set(a.excerptId, a);
    }

    const reasons = new Set<GoldReportReason>();
    const promptCurrent = answers.promptVersion === PATTERN_DISSECT_PROMPT_VERSION && answers.promptHash === PATTERN_DISSECT_PROMPT_PINS[answers.domain];
    if (!promptCurrent) reasons.add('PROMPT_CHANGED');
    const known = new Set(excerpts.map((e) => e.id));
    const unknownAnswers = answers.answers.filter((a) => !known.has(a.excerptId)).map((a) => a.excerptId);
    if (unknownAnswers.length > 0) reasons.add('UNKNOWN_ANSWER');

    let copied = 0;
    const rows: GoldExcerptReport[] = excerpts.map((e) => {
        const base = { excerptId: e.id, caseId: caseIdOf(e.id), passage: passageOf(e) };
        const a = byExcerpt.get(e.id);
        if (a === undefined) {
            reasons.add('ANSWERS_MISSING');
            return { ...base, status: 'NO_ANSWER', grade: null };
        }
        const shown = goldShown(e);
        if (a.shown.text !== shown.text || a.shown.block !== shown.block) {
            reasons.add('SHOWN_CHANGED');
            return { ...base, status: 'STALE_ANSWER', grade: null };
        }
        if (!promptCurrent) return { ...base, status: 'STALE_ANSWER', grade: null };
        if (JSON.stringify(a.output) === JSON.stringify(e.reference)) copied++;
        const grade = gradeGoldExcerpt(e, a.output, { notSent: notSent.has(e.id) });
        if (answers.generator.kind === 'structural' && (answers.generator.id !== REFERENCE_PATTERN_DISSECTOR_ID || JSON.stringify(a.output) !== JSON.stringify(e.reference))) {
            return { ...base, status: 'GRADED', grade: { ...grade, passed: false, failures: ['STRUCTURAL_MISMATCH', ...grade.failures] } };
        }
        return { ...base, status: 'GRADED', grade };
    });

    return assemble({
        status: reasons.size === 0 ? 'CURRENT' : 'STALE',
        reasons: [...reasons],
        generator: answers.generator,
        ranAt: answers.ranAt,
        excerpts: rows,
        cases,
        unknownAnswers,
        notSent: excerpts.filter((e) => notSent.has(e.id)).map((e) => e.id),
        copiedReference: answers.generator.kind === 'model' && excerpts.length > 0 && copied === excerpts.length,
    });
}

function assemble(parts: {
    readonly status: GoldReportStatus;
    readonly reasons: readonly GoldReportReason[];
    readonly generator: PatternDissectGoldReport['generator'];
    readonly ranAt: string | null;
    readonly excerpts: readonly GoldExcerptReport[];
    readonly cases: readonly PatternDissectGoldCase[];
    readonly unknownAnswers: readonly string[];
    readonly notSent: readonly string[];
    readonly copiedReference: boolean;
}): PatternDissectGoldReport {
    const byId = new Map(parts.excerpts.map((r) => [r.excerptId, r]));
    const cases: GoldCaseReport[] = parts.cases.map((c) => {
        const rows = c.excerpts.map((x) => byId.get(x)).filter((r): r is GoldExcerptReport => r !== undefined);
        const graded = rows.filter((r) => r.grade !== null);
        const passed = graded.filter((r) => r.grade!.passed).length;
        const failed = graded.length - passed;
        // Rule 6: PASSED only over a case every one of whose excerpts was graded, in one expression.
        const status = rows.length > 0 && graded.length === rows.length && passed === rows.length ? 'PASSED' : failed > 0 ? 'FAILED' : 'NOT_ASSESSED';
        return { caseId: c.id, status, excerpts: rows.length, graded: graded.length, passed };
    });
    const grades = parts.excerpts.flatMap((r) => (r.grade === null ? [] : [r.grade]));
    const refused: Partial<Record<DissectRefusal, number>> = {};
    for (const g of grades) for (const code of DISSECT_REFUSALS) if ((g.refused[code] ?? 0) > 0) refused[code] = (refused[code] ?? 0) + (g.refused[code] ?? 0);
    const kept = grades.reduce((n, g) => n + g.keptCount, 0);
    const keptMatched = grades.reduce((n, g) => n + g.keptMatched, 0);
    return {
        status: parts.status,
        reasons: parts.reasons,
        generator: parts.generator,
        ranAt: parts.ranAt,
        setHash: patternDissectGoldSet.hash,
        cases,
        excerpts: parts.excerpts,
        totals: {
            cases: cases.length,
            casesPassed: cases.filter((c) => c.status === 'PASSED').length,
            casesFailed: cases.filter((c) => c.status === 'FAILED').length,
            excerpts: parts.excerpts.length,
            graded: grades.length,
            passed: grades.filter((g) => g.passed).length,
            precision: kept === 0 ? null : keptMatched / kept,
            kept,
            keptMatched,
            refused,
        },
        unknownAnswers: parts.unknownAnswers,
        notSent: parts.notSent,
        copiedReference: parts.copiedReference,
    };
}

const fixed = (n: number | null) => (n === null ? 'not assessed' : n.toFixed(3));
const codes = (counts: Readonly<Partial<Record<string, number>>>) =>
    Object.entries(counts)
        .filter(([, n]) => (n ?? 0) > 0)
        .map(([code, n]) => `${code}=${n}`)
        .join(', ') || 'none';

/**
 * The report as lines of text: ids, passage locators, codes and counts. Never a title, a word of a work, a gloss or a
 * quote (a unit test holds it to that over a planted answer).
 */
export function renderGoldReport(r: PatternDissectGoldReport): string {
    const t = r.totals;
    const lines = [
        'Gold report over the two works (a report, never part of the bar)',
        `status ${r.status}${r.reasons.length > 0 ? ` (${r.reasons.join(', ')})` : ''}`,
        `answers ${r.generator === null ? 'not read' : `${r.generator.kind} ${r.generator.id}, ${r.ranAt}`}`,
        `set ${r.setHash}`,
        `cases passed ${t.casesPassed} of ${t.cases}, failed ${t.casesFailed}`,
        `excerpts graded ${t.graded} of ${t.excerpts}, passed ${t.passed}`,
        `precision ${fixed(t.precision)} (${t.keptMatched} of ${t.kept} kept occurrences matched)`,
        `refused ${codes(t.refused)}`,
    ];
    if (r.generator?.kind === 'structural') lines.push('structural answers: they prove the set, the validator and the grader agree, and nothing about a model');
    if (r.copiedReference) lines.push('every answer is its excerpt’s reference, recorded as a model’s');
    if (r.unknownAnswers.length > 0) lines.push(`unknown answers ${r.unknownAnswers.join(', ')}`);
    if (r.notSent.length > 0) lines.push(`not sent ${r.notSent.join(', ')}`);
    const byCase = new Map<string, GoldExcerptReport[]>();
    for (const x of r.excerpts) byCase.set(x.caseId, [...(byCase.get(x.caseId) ?? []), x]);
    for (const c of r.cases) {
        lines.push(`${c.caseId} ${c.status} (${c.passed} of ${c.excerpts} excerpts passed, ${c.graded} graded)`);
        for (const x of byCase.get(c.caseId) ?? []) {
            if (x.grade === null) {
                lines.push(`  ${x.excerptId} ${x.passage} ${x.status}`);
                continue;
            }
            const g = x.grade;
            lines.push(`  ${x.excerptId} ${x.passage} ${g.passed ? 'PASSED' : `FAILED ${g.failures.join('+')}`} found ${g.found} of ${g.expected}, kept ${g.keptCount}, refused ${codes(g.refused)}`);
        }
    }
    return `${lines.join('\n')}\n`;
}

function referenceAnswer(e: PatternDissectGoldExcerpt): GoldAnswer {
    return { excerptId: e.id, shown: goldShown(e), output: e.reference };
}

/** The reference dissector's answers, made now: the committed placeholder until an Evals run replaces it. */
export function structuralGoldAnswers(ranAt: Date = new Date()): PatternDissectGoldAnswers {
    return {
        format: PATTERN_DISSECT_GOLD_ANSWERS_FORMAT,
        domain: 'NARRATIVE',
        promptVersion: PATTERN_DISSECT_PROMPT_VERSION,
        promptHash: PATTERN_DISSECT_PROMPT_PINS.NARRATIVE,
        generator: { kind: 'structural', id: REFERENCE_PATTERN_DISSECTOR_ID },
        ranAt: writtenAt(ranAt),
        answers: patternDissectGoldExcerpts.map(referenceAnswer),
    };
}

/**
 * A model's answer for every excerpt (the Evals workflow): one call an excerpt over the very blocks a live call sends
 * (the whole excerpt as one piece, its entity block), each answer pinned to what it was shown. A failed call records a
 * null answer and is noted in `callFailures` (the excerpt's id, the failure and its code, never a word). Past `deadline`
 * (a time from `now`, Date.now's by default) nothing more is sent: the excerpt records a null answer and its id is
 * returned in `notSent`.
 */
export async function modelPatternDissectGoldAnswers(
    dissector: FactExtractor,
    opts: { readonly deadline: number; readonly now?: () => number; readonly callFailures?: string[]; readonly excerpts?: readonly PatternDissectGoldExcerpt[] },
): Promise<{ readonly answers: PatternDissectGoldAnswers['answers']; readonly notSent: readonly string[] }> {
    const now = opts.now ?? Date.now;
    const answers: GoldAnswer[] = [];
    const notSent: string[] = [];
    for (const e of opts.excerpts ?? patternDissectGoldExcerpts) {
        const shown = goldShown(e);
        if (now() >= opts.deadline) {
            notSent.push(e.id);
            answers.push({ excerptId: e.id, shown, output: null });
            continue;
        }
        const r = await dissector.extract({ data: dissectBlocks({ pieceText: goldExcerptText(e), entities: goldBlock(e).text }), bookId: null });
        if (!r.ok) opts.callFailures?.push(`${e.id}: ${r.failure} ${r.errorCode}`);
        answers.push({ excerptId: e.id, shown, output: r.ok ? r.output : null });
    }
    return { answers, notSent };
}

/** The model answers as a file, beside the run's metadata (the runner writes `gold-answers.json` from it). */
export function patternDissectGoldAnswersFile(answers: PatternDissectGoldAnswers['answers'], generatorId: string, ranAt: Date = new Date()): PatternDissectGoldAnswers {
    return {
        format: PATTERN_DISSECT_GOLD_ANSWERS_FORMAT,
        domain: 'NARRATIVE',
        promptVersion: PATTERN_DISSECT_PROMPT_VERSION,
        promptHash: PATTERN_DISSECT_PROMPT_PINS.NARRATIVE,
        generator: { kind: 'model', id: generatorId },
        ranAt: writtenAt(ranAt),
        answers: [...answers],
    };
}
