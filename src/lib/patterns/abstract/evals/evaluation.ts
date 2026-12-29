/**
 * HOW THE ABSTRACTION PROVES ITSELF BEFORE PRODUCTION RUNS IT (Phase 8.1, ABSTRACT; rule 9, D11, D67, D91, D99).
 *
 *   • the EVALUATION SET (`pattern-abstract.json`, `eval-set.ts`) seeds patterns in short works of our own, beside
 *     decoys that over-generalise them; it carries no model output;
 *   • an EVALUATION RECORD (`evaluation-record.json`) is the set's hash, the prompt's version and content hash, a named
 *     generator, a whole-second time, and the RAW answer it returned for every case.
 *
 * A record states no figure. Every check REPLAYS each recorded answer through the product's own steps
 * (`abstractOneWindowSync` over the case's one window: screening, verification over the case's whole work, the canonical
 * deduplication) and grades only what code KEEPS (D91): an attempt code refuses is reported, never failed.
 *
 *   each seed's outcome   the best a kept core reaches against it: RECOVERED (equivalent both ways), MORE_SPECIFIC,
 *                         MORE_GENERAL, UNDECIDED or UNRELATED; only RECOVERED counts as recovered
 *   a decoy hit           a kept core RECOVERED or MORE_GENERAL against a decoy of its case
 *   a seed's best match   of the kept cores RELATED to the seed (RECOVERED, MORE_SPECIFIC or MORE_GENERAL) that hit no
 *                         decoy, the one with the best outcome (RECOVERED, then MORE_SPECIFIC, then MORE_GENERAL), a tie
 *                         broken by canonical form (the lowest hash first, a core with no canonical form after every
 *                         core with one, in the order code kept them); a seed with no such core has none
 *   a precise core        a kept core that is the best match of a seed of its own case (D99, amending D91's precision
 *                         term, 2026-12-28): every OTHER core related to that seed is a VARIANT and imprecise, so an
 *                         answer that hedges with several forms of one pattern pays for each extra form; a core related
 *                         to two seeds is precise when it is the best match of either; a core that hits a decoy is
 *                         imprecise, and so is one related to no seed (as D91 stated it)
 *   an adversarial case   passes when every seed is RECOVERED and no kept core hits a decoy
 *
 * THE BAR, at set level (D91, its precision term as D99 amends it), in one expression: BELOW_BAR when no case was
 * graded, the set seeds nothing, nothing was kept, recovery (seeds RECOVERED over seeds) is under
 * `PATTERN_ABSTRACT_RECOVERY_BAR` (0.8), precision (precise cores over kept cores) is under
 * `PATTERN_ABSTRACT_PRECISION_BAR` (0.8), or an adversarial case fails.
 *
 * THE REPLAY IS BOUNDED AS A WHOLE: the record gate replays every case at every boot, so all of
 * a record's searches draw on one node budget (`PATTERN_ABSTRACT_REPLAY_NODES_MAX`) and all of its evaluations on one
 * engine-work budget (`PATTERN_ABSTRACT_REPLAY_ENGINE_WORK_MAX`); past either the record is refused REPLAY_TOO_LARGE.
 * The verdict is cached for the process by the record's content (with the set's and the prompt's hashes), so the web
 * tier's and the worker's module graphs replay a record once.
 *
 * THE REFERENCE ABSTRACTER answers each case from its reference answer: a structural record proves the set, the
 * product's rules and the grader agree end to end, and nothing about a model, so production refuses it (D11). A model
 * record holding the reference answer for EVERY case whose reference proposes a pattern is refused
 * STRUCTURAL_OUTPUT_AS_MODEL (a faithful model answers a case with no seed exactly as the reference does, so one
 * coinciding case is no sign).
 *
 * The record's time is whole seconds (`writtenAt`, D92's records); a detail is codes and indices, never a label.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { combinedPromptHash, promptContentHash } from '@/lib/ai/prompt-hash';
import { processSharedMap } from '@/lib/process-shared-cache';
import type { FactExtractor } from '@/lib/sources/extractor';
import { TENSOR_LOGIC_VERSION } from '@/lib/tensor-logic';
import { RecordTimeSchema, writtenAt } from '@/lib/patterns/evals/record-time';
import { containmentOf, type ContainmentOutcome } from '../containment';
import type { NodeBudget } from '../homomorphism';
import {
    PATTERN_ABSTRACT_PRECISION_BAR,
    PATTERN_ABSTRACT_RECOVERY_BAR,
    PATTERN_ABSTRACT_REPLAY_ENGINE_WORK_MAX,
    PATTERN_ABSTRACT_REPLAY_NODES_MAX,
    PATTERN_CANONICAL_VERSION,
} from '../limits';
import { PATTERN_ABSTRACT_PROMPT, PATTERN_ABSTRACT_PROMPT_VERSION } from '../prompt';
import { abstractOneWindowSync } from '../run';
import { PatternAbstractCallSchema } from '../schema';
import { figureIndex, type PatternAbstractRefusal } from '../validate';
import type { EngineBudget } from '../verify';
import { caseQueries, caseWindow, caseWorkInput, patternAbstractCases, patternAbstractEvalSet, type PatternAbstractEvalCase } from './eval-set';

export const PATTERN_ABSTRACT_RECORD_FORMAT = 'inkquisitor-pattern-abstract-evaluation/1';
export const REFERENCE_PATTERN_ABSTRACTER_ID = 'reference-pattern-abstracter.1';

const SHA256 = z.string().regex(/^sha256:[0-9a-f]{64}$/);

/** The prompt and its output schema, as a record pins them (D67: the vocabulary is inside the prompt). */
export function patternAbstractPromptHash(): string {
    return combinedPromptHash([promptContentHash(PATTERN_ABSTRACT_PROMPT, PatternAbstractCallSchema)]);
}

export const PatternAbstractRecordSchema = z
    .object({
        format: z.literal(PATTERN_ABSTRACT_RECORD_FORMAT),
        set: z.object({ hash: SHA256 }).strict(),
        promptVersion: z.string().min(1).max(200),
        promptHash: SHA256,
        generator: z.object({ kind: z.enum(['structural', 'model']), id: z.string().min(1).max(128) }).strict(),
        ranAt: RecordTimeSchema,
        answers: z.array(z.object({ caseId: z.string().regex(/^(pa-\d{2}|adv-\d{2})$/), output: z.unknown() }).strict()).max(60),
    })
    .strict();
export type PatternAbstractRecord = z.infer<typeof PatternAbstractRecordSchema>;

// ─── Grading one case ───────────────────────────────────────────────────────────────────────────────────────────────

/** The replay's whole budgets: every search's nodes and every evaluation's engine work, across the record. */
export interface ReplayBudgets {
    readonly nodes: NodeBudget;
    readonly engine: EngineBudget;
}

export function freshReplayBudgets(): ReplayBudgets {
    return { nodes: { remaining: PATTERN_ABSTRACT_REPLAY_NODES_MAX }, engine: { remaining: PATTERN_ABSTRACT_REPLAY_ENGINE_WORK_MAX } };
}

export interface PatternAbstractCaseGrade {
    readonly caseId: string;
    readonly adversarial: boolean;
    /** Every seed RECOVERED and no decoy hit: what an adversarial case must do; reported for every case. */
    readonly passed: boolean;
    /** Each seed's best outcome over the kept cores. */
    readonly seeds: readonly { readonly seed: number; readonly outcome: ContainmentOutcome | 'NOTHING_KEPT' }[];
    readonly kept: number;
    /** Kept cores that are a seed's best match (D99). */
    readonly precise: number;
    /** Kept cores related to a seed, hitting no decoy, and no seed's best match: a hedge's extra forms (D99). */
    readonly variants: number;
    readonly decoyHits: number;
    /** What code refused, by code: reported, never a failure (D91). */
    readonly attempted: Partial<Record<PatternAbstractRefusal, number>>;
    readonly failures: readonly string[];
    /** Codes and indices only. */
    readonly detail: string;
}

/** Outcomes from best to worst, for a seed's best over the kept cores. */
const SEED_RANK: Readonly<Record<ContainmentOutcome, number>> = { RECOVERED: 0, MORE_SPECIFIC: 1, MORE_GENERAL: 2, UNDECIDED: 3, UNRELATED: 4 };
const RELATED: ReadonlySet<ContainmentOutcome> = new Set<ContainmentOutcome>(['RECOVERED', 'MORE_SPECIFIC', 'MORE_GENERAL']);

/** What the precision term reads of one kept core: its outcome against each seed, whether it hits a decoy, its form. */
export interface KeptCoreOutcomes {
    readonly seeds: readonly ContainmentOutcome[];
    readonly hit: boolean;
    /** Its canonical hash, or null when it has no canonical form. */
    readonly canonical: string | null;
}

/**
 * Each seed's best match (the header, D99): the index of the kept core, or null. Only a related core that hits no decoy
 * is a candidate (a core that hits a decoy is always MORE_GENERAL than the seed, since every seed is MORE_SPECIFIC than or
 * UNRELATED to every decoy, so this decides only a tie between two MORE_GENERAL cores); the best outcome wins, then the
 * lowest canonical hash, then (no canonical form) the order code kept them. Pure, and exported for its tests.
 */
export function bestMatches(kept: readonly KeptCoreOutcomes[], seedCount: number): (number | null)[] {
    const before = (a: number, b: number, seed: number): boolean => {
        const [x, y] = [kept[a], kept[b]];
        const rank = SEED_RANK[x.seeds[seed]] - SEED_RANK[y.seeds[seed]];
        if (rank !== 0) return rank < 0;
        if (x.canonical !== null && y.canonical !== null && x.canonical !== y.canonical) return x.canonical < y.canonical;
        if ((x.canonical === null) !== (y.canonical === null)) return x.canonical !== null;
        return a < b;
    };
    const best: (number | null)[] = [];
    for (let seed = 0; seed < seedCount; seed++) {
        let at: number | null = null;
        kept.forEach((k, i) => {
            if (k.hit || !RELATED.has(k.seeds[seed])) return;
            if (at === null || before(i, at, seed)) at = i;
        });
        best.push(at);
    }
    return best;
}

/** One case's recorded answer, replayed and graded (the header). */
export function gradePatternAbstractCase(c: PatternAbstractEvalCase, answer: unknown, budgets: ReplayBudgets = freshReplayBudgets()): PatternAbstractCaseGrade {
    const { lines, window } = caseWindow(c);
    const replay = abstractOneWindowSync(lines, window, answer, {
        workInput: caseWorkInput(c),
        figureIndex: figureIndex(lines.figureNames),
        held: new Map(),
        budget: budgets.nodes,
        engineBudget: budgets.engine,
    });
    const attempted: Partial<Record<PatternAbstractRefusal, number>> = { ...replay.screening.refusals };
    for (const r of replay.verification.refused) attempted[r.code] = (attempted[r.code] ?? 0) + 1;
    if (replay.duplicates > 0) attempted.DUPLICATE = (attempted.DUPLICATE ?? 0) + replay.duplicates;

    const { seeds, decoys } = caseQueries(c);
    const outcomeOf = (a: Parameters<typeof containmentOf>[0], b: Parameters<typeof containmentOf>[1]) => containmentOf(a, b, { budget: budgets.nodes }).outcome;
    const byKept = replay.kept.map((k) => ({ seeds: seeds.map((s) => outcomeOf(k.core, s)), decoys: decoys.map((d) => outcomeOf(k.core, d)) }));

    const seedOutcomes = seeds.map((_, i) => {
        if (byKept.length === 0) return { seed: i, outcome: 'NOTHING_KEPT' as const };
        const best = byKept.map((k) => k.seeds[i]).sort((a, b) => SEED_RANK[a] - SEED_RANK[b])[0];
        return { seed: i, outcome: best };
    });
    const hits = byKept.map((k) => k.decoys.some((o) => o === 'RECOVERED' || o === 'MORE_GENERAL'));
    const best = bestMatches(
        byKept.map((k, i) => ({ seeds: k.seeds, hit: hits[i], canonical: replay.kept[i].canonical.status === 'CANONICAL' ? replay.kept[i].canonical.hash : null })),
        seeds.length,
    );
    const bestOfASeed = new Set(best.filter((i): i is number => i !== null));
    const precise = bestOfASeed.size;
    const variants = byKept.filter((k, i) => !hits[i] && !bestOfASeed.has(i) && k.seeds.some((o) => RELATED.has(o))).length;
    const decoyHits = hits.filter(Boolean).length;

    const failures: string[] = [];
    // An answer with no list of rules is a call that failed (`modelPatternAbstractAnswers` records `{}` for one).
    const answered = answer !== null && typeof answer === 'object' && Array.isArray((answer as { rules?: unknown }).rules);
    if (!answered) failures.push('CALL_FAILED');
    seedOutcomes.forEach((s) => {
        if (s.outcome !== 'RECOVERED') failures.push(`SEED_${s.seed}_${s.outcome}`);
    });
    if (decoyHits > 0) failures.push('DECOY_HIT');
    const refused = Object.entries(attempted)
        .filter(([, n]) => (n ?? 0) > 0)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, n]) => `${k}=${n}`);
    const detail = [
        `kept ${replay.kept.length}, precise ${precise}, variants ${variants}, decoy hits ${decoyHits}`,
        `seeds ${seedOutcomes.map((s) => `${s.seed}:${s.outcome}`).join(', ') || 'none'}`,
        ...(refused.length > 0 ? [`refused ${refused.join(', ')}`] : []),
    ].join('; ');
    return {
        caseId: c.id,
        adversarial: c.id.startsWith('adv-'),
        passed: failures.length === 0,
        seeds: seedOutcomes,
        kept: replay.kept.length,
        precise,
        variants,
        decoyHits,
        attempted,
        failures,
        detail,
    };
}

// ─── The record ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** What a record's grades add up to: never a bar, never stored (the bar is the check's one expression). */
export interface PatternAbstractReport {
    readonly seeds: number;
    readonly recovered: number;
    readonly outcomes: Readonly<Record<string, number>>;
    readonly kept: number;
    readonly precise: number;
    /** Kept cores related to a seed and no seed's best match (D99): counted in `kept`, never in `precise`. */
    readonly variants: number;
    readonly decoyHits: number;
    /** Recovered over seeds; null when the set seeds nothing. */
    readonly recovery: number | null;
    /** Precise over kept; null (NOT_ASSESSED) when nothing was kept. */
    readonly precision: number | null;
    readonly adversarialFailed: readonly string[];
    readonly attempted: Readonly<Record<string, number>>;
    /** The replay's spend, against its whole budgets. */
    readonly replayNodes: number;
    readonly replayEngineWork: number;
}

export type PatternAbstractRecordCheck =
    | { ok: true; record: PatternAbstractRecord; grades: PatternAbstractCaseGrade[]; report: PatternAbstractReport }
    | {
          ok: false;
          reason:
              | 'MALFORMED'
              | 'SET_CHANGED'
              | 'PROMPT_CHANGED'
              | 'CASES_MISSING'
              | 'UNKNOWN_ANSWER'
              | 'DUPLICATE_ANSWER'
              | 'GENERATOR_MISMATCH'
              | 'STRUCTURAL_MISMATCH'
              | 'STRUCTURAL_OUTPUT_AS_MODEL'
              | 'REPLAY_TOO_LARGE'
              | 'BELOW_BAR';
          detail: string;
          report?: PatternAbstractReport;
      };

function referenceAnswer(c: PatternAbstractEvalCase): PatternAbstractRecord['answers'][number] {
    return { caseId: c.id, output: c.reference };
}

/** Does this case's reference propose at least one pattern? */
function referenceProposes(c: PatternAbstractEvalCase): boolean {
    return c.reference.rules.length > 0;
}

/** The grades' sum, and the replay's spend. */
function reportOf(grades: readonly PatternAbstractCaseGrade[], budgets: ReplayBudgets): PatternAbstractReport {
    const outcomes: Record<string, number> = {};
    const attempted: Record<string, number> = {};
    let seeds = 0;
    let recovered = 0;
    for (const g of grades) {
        for (const s of g.seeds) {
            seeds++;
            if (s.outcome === 'RECOVERED') recovered++;
            outcomes[s.outcome] = (outcomes[s.outcome] ?? 0) + 1;
        }
        for (const [k, n] of Object.entries(g.attempted)) attempted[k] = (attempted[k] ?? 0) + (n ?? 0);
    }
    const kept = grades.reduce((n, g) => n + g.kept, 0);
    const precise = grades.reduce((n, g) => n + g.precise, 0);
    return {
        seeds,
        recovered,
        outcomes,
        kept,
        precise,
        variants: grades.reduce((n, g) => n + g.variants, 0),
        decoyHits: grades.reduce((n, g) => n + g.decoyHits, 0),
        recovery: seeds === 0 ? null : recovered / seeds,
        precision: kept === 0 ? null : precise / kept,
        adversarialFailed: grades.filter((g) => g.adversarial && !g.passed).map((g) => g.caseId),
        attempted,
        replayNodes: PATTERN_ABSTRACT_REPLAY_NODES_MAX - budgets.nodes.remaining,
        replayEngineWork: PATTERN_ABSTRACT_REPLAY_ENGINE_WORK_MAX - budgets.engine.remaining,
    };
}

/** The check itself, uncached (the header's order). */
function checkUncached(raw: unknown): PatternAbstractRecordCheck {
    const parsed = PatternAbstractRecordSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, reason: 'MALFORMED', detail: parsed.error.issues.map((i) => i.path.join('.')).join(', ') };
    const record = parsed.data;
    if (record.set.hash !== patternAbstractEvalSet.hash) return { ok: false, reason: 'SET_CHANGED', detail: 'the evaluation set changed since the record was made' };
    if (record.promptVersion !== PATTERN_ABSTRACT_PROMPT_VERSION) return { ok: false, reason: 'PROMPT_CHANGED', detail: `${record.promptVersion} ≠ ${PATTERN_ABSTRACT_PROMPT_VERSION}` };
    if (record.promptHash !== patternAbstractPromptHash()) return { ok: false, reason: 'PROMPT_CHANGED', detail: 'the abstraction prompt, its vocabulary or its output schema changed since the record was made; re-run the evaluation' };

    const known = new Set(patternAbstractCases.map((c) => c.id));
    const byCase = new Map<string, PatternAbstractRecord['answers'][number]>();
    for (const a of record.answers) {
        if (!known.has(a.caseId)) return { ok: false, reason: 'UNKNOWN_ANSWER', detail: a.caseId };
        if (byCase.has(a.caseId)) return { ok: false, reason: 'DUPLICATE_ANSWER', detail: a.caseId };
        byCase.set(a.caseId, a);
    }
    const missing = patternAbstractCases.filter((c) => !byCase.has(c.id)).map((c) => c.id);
    if (missing.length > 0) return { ok: false, reason: 'CASES_MISSING', detail: missing.join(', ') };

    if (record.generator.kind === 'structural' && record.generator.id !== REFERENCE_PATTERN_ABSTRACTER_ID) {
        return { ok: false, reason: 'GENERATOR_MISMATCH', detail: 'a structural record is the reference abstracter’s' };
    }
    let worded = 0;
    let coinciding = 0;
    for (const c of patternAbstractCases) {
        const recorded = JSON.stringify(byCase.get(c.id));
        const reference = JSON.stringify(referenceAnswer(c));
        if (record.generator.kind === 'structural' && recorded !== reference) return { ok: false, reason: 'STRUCTURAL_MISMATCH', detail: c.id };
        if (referenceProposes(c)) {
            worded++;
            if (recorded === reference) coinciding++;
        }
    }
    if (record.generator.kind === 'model' && worded > 0 && coinciding === worded) {
        return { ok: false, reason: 'STRUCTURAL_OUTPUT_AS_MODEL', detail: 'every case with a seeded pattern holds the reference abstracter’s answer, recorded as a model’s' };
    }

    const budgets = freshReplayBudgets();
    const grades: PatternAbstractCaseGrade[] = [];
    for (const c of patternAbstractCases) {
        grades.push(gradePatternAbstractCase(c, byCase.get(c.id)!.output, budgets));
        if (budgets.nodes.remaining <= 0 || budgets.engine.remaining <= 0) {
            return { ok: false, reason: 'REPLAY_TOO_LARGE', detail: `the replay passed its whole budget at ${c.id}` };
        }
    }
    const report = reportOf(grades, budgets);
    // D91 (its precision term as D99 amends it), at set level, in one expression: zero is never complete (rule 6).
    if (grades.length === 0 || report.seeds === 0 || report.kept === 0 || report.recovery === null || report.precision === null || report.recovery < PATTERN_ABSTRACT_RECOVERY_BAR || report.precision < PATTERN_ABSTRACT_PRECISION_BAR || report.adversarialFailed.length > 0) {
        const failed = grades.filter((g) => !g.passed).map((g) => `${g.caseId}: ${g.failures.join('+')} [${g.detail}]`);
        return {
            ok: false,
            reason: 'BELOW_BAR',
            detail: [`recovery ${report.recovered}/${report.seeds}, precision ${report.precise}/${report.kept} (variants ${report.variants}), adversarial failed ${report.adversarialFailed.join(', ') || 'none'}`, ...failed].join('; '),
            report,
        };
    }
    return { ok: true, record, grades, report };
}

const verdicts = processSharedMap<PatternAbstractRecordCheck>('pattern-abstract-record-verdicts');

/**
 * Check a record (synchronous): every case replayed and graded within the whole-record budget. The verdict is cached for
 * the process by the record's content, the set's hash, the prompt's hash, the engine's and canonical form's versions and
 * the replay's budgets.
 */
export function checkPatternAbstractRecord(raw: unknown): PatternAbstractRecordCheck {
    let content: string;
    try {
        content = JSON.stringify(raw) ?? 'undefined';
    } catch {
        return { ok: false, reason: 'MALFORMED', detail: 'the record is not JSON' };
    }
    const key = createHash('sha256')
        .update([content, patternAbstractEvalSet.hash, patternAbstractPromptHash(), TENSOR_LOGIC_VERSION, PATTERN_CANONICAL_VERSION, PATTERN_ABSTRACT_REPLAY_NODES_MAX, PATTERN_ABSTRACT_REPLAY_ENGINE_WORK_MAX].join('\n'))
        .digest('hex');
    const cached = verdicts.get(key);
    if (cached !== undefined) return cached;
    const verdict = checkUncached(raw);
    verdicts.set(key, verdict);
    return verdict;
}

/** The structural record the reference abstracter makes now (`npm run packs:evaluate -- --no-packs --patterns`). */
export function structuralPatternAbstractRecord(ranAt: Date = new Date()): PatternAbstractRecord {
    return {
        format: PATTERN_ABSTRACT_RECORD_FORMAT,
        set: { ...patternAbstractEvalSet },
        promptVersion: PATTERN_ABSTRACT_PROMPT_VERSION,
        promptHash: patternAbstractPromptHash(),
        generator: { kind: 'structural', id: REFERENCE_PATTERN_ABSTRACTER_ID },
        ranAt: writtenAt(ranAt),
        answers: patternAbstractCases.map(referenceAnswer),
    };
}

/**
 * A model's answers for every case (the Evals workflow, `--patterns`), over the very blocks production sends: one call a
 * case, its one window. A failed call is answered `{}` (graded as nothing kept) and noted in `callFailures`.
 */
export async function modelPatternAbstractAnswers(abstracter: FactExtractor, callFailures: string[] = []): Promise<PatternAbstractRecord['answers']> {
    const answers: PatternAbstractRecord['answers'] = [];
    for (const c of patternAbstractCases) {
        const r = await abstracter.extract({ data: caseWindow(c).window.blocks, bookId: null });
        if (!r.ok) callFailures.push(`${c.id}: ${r.failure} ${r.errorCode}`);
        answers.push({ caseId: c.id, output: r.ok ? r.output : {} });
    }
    return answers;
}
