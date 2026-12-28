/**
 * ONE ABSTRACTION RUN OVER A WORK (Phase 8.1, ABSTRACT; rules 2, 6 and 9, D3, D11): every planned window sent, in order,
 * through an injected abstracter (the model seam in a run, a recorded answer in the evaluation's replay), each answer
 * screened (`validate.ts`), verified over the whole work (`verify.ts`) and deduplicated by canonical form, and the result
 * reported with every window's state and every refusal by code. Pure orchestration: no model, no database, no prose.
 *
 * FOR EACH WINDOW, in order:
 *   1. an abort stops the run ABORTED;
 *   2. `beforeCall` (the caller's budget, ceiling and rate checks) answers GO or the stop;
 *   3. the call; its cost is added whatever it answers;
 *   4. a failure: KILL_SWITCH, WORKSPACE_CEILING, AI_UNAVAILABLE and ABORTED stop the run; GUARD_REFUSED, PROMPT_INVALID
 *      and a model that declines (MODEL_REFUSED) fail the window alone; a timeout, another provider failure or an
 *      invalid answer fail it and count in a row, and the third in a row stops the run PROVIDER_FAILING;
 *   5. an answer: screened, verified (giving the event loop back), and each kept candidate held against the run's
 *      canonical forms: one already held adds its window to that pattern's `foundIn` and counts as DUPLICATE; one with no
 *      canonical form (NOT_CANONICALISED) is always kept, flagged by its `canonical`.
 * After a stop, every window not yet sent is NOT_SENT with the stop's code.
 *
 * THE OUTCOME (rule 6): NOT_ASSESSED is a work with nothing to abstract (set by the usecase, never here); NOTHING_SENT
 * when no window was sent; STOPPED after a stop; COMPLETE only when every planned window was answered, no window was over
 * the per-call budget, and the work has lines; PARTIAL otherwise. COMPLETE with no pattern means "no recurring pattern
 * found in the occurrences read", never "none exists".
 *
 * Logs carry counts and codes only (`patterns.abstract.window`, `patterns.abstract.run`): never a label or a definition.
 *
 * Server-side (it logs).
 */
import { TENSOR_LOGIC_VERSION, type EvaluationInput, type YieldingOptions } from '@/lib/tensor-logic';
import { workInput } from '@/lib/patterns/input-shape';
import type { RoleKind } from '@/lib/patterns/vocabulary';
import { isModelRefusal, MODEL_REFUSED } from '@/lib/model-refusal';
import { logger } from '@/lib/observability/logger';
import type { FactExtractor } from '@/lib/sources/extractor';
import type { PatternDef } from '@/lib/patterns/input-shape';
import type { NodeBudget } from './homomorphism';
import { ABSTRACT_FAILURES_IN_A_ROW_MAX, PATTERN_ABSTRACT_PROMPT_VERSION, PATTERN_CANONICAL_VERSION } from './limits';
import type { AbstractInput, AbstractLines } from './lines';
import { figureIndex, screenAbstractAnswer, type FigureIndex, type PatternAbstractRefusal, type Screening } from './validate';
import { verifyCandidates, verifyCandidatesSync, type EngineBudget, type Verification, type VerifiedCandidate } from './verify';
import type { PlannedWindow, WindowPlan } from './windows';

export type AbstractStop = 'KILL_SWITCH' | 'WORKSPACE_CEILING' | 'AI_UNAVAILABLE' | 'ABORTED' | 'MODEL_RATE_LIMITED' | 'BUDGET' | 'PROVIDER_FAILING';

export interface AbstractionDeps {
    readonly abstracter: FactExtractor;
    /** Asked before each window is sent, with what the run has spent: GO, or why the run stops. */
    readonly beforeCall: (window: PlannedWindow, spentMicroUsd: number) => Promise<'GO' | AbstractStop>;
    readonly signal?: AbortSignal;
    readonly yielding?: YieldingOptions;
}

export interface WindowReport {
    readonly index: number;
    readonly from: string;
    readonly to: string;
    readonly lines: number;
    readonly contextShown: number;
    readonly contextCut: number;
    readonly state: 'ANSWERED' | 'FAILED' | 'NOT_SENT';
    /** A failure's code, the stop's for a window not sent; null for an answered window. */
    readonly code: string | null;
    readonly kept: number;
    readonly duplicates: number;
    readonly refused: number;
    readonly worstMicroUsd: number;
    readonly costMicroUsd: number;
}

export interface AbstractedPattern {
    /** The core, named `P<n>` in the order the run found it. */
    readonly def: PatternDef;
    readonly label: string;
    readonly definition: string;
    readonly roleKinds: Readonly<Record<string, readonly RoleKind[]>>;
    /** Each step of the core and the occurrence keys it rests on (never tags). */
    readonly citations: Readonly<Record<string, readonly string[]>>;
    readonly canonical: { readonly hash: string } | { readonly notCanonicalised: true };
    readonly instances: number;
    readonly instancesAtLeast: boolean;
    readonly homeUnits: readonly string[];
    /** Every window it was found in, in order. */
    readonly foundIn: readonly number[];
}

export type AbstractionOutcome = 'NOT_ASSESSED' | 'NOTHING_SENT' | 'COMPLETE' | 'PARTIAL' | 'STOPPED';

export interface AbstractionResult {
    readonly engineVersion: number;
    readonly canonicalVersion: number;
    readonly promptVersion: string;
    readonly outcome: AbstractionOutcome;
    /** The stop's code, CALL_OVER_BUDGET or the first failed window's code; null when nothing needs saying. */
    readonly reason: string | null;
    readonly lines: { readonly total: number; readonly answered: number; readonly notRead: readonly { readonly from: string; readonly to: string; readonly reason: string }[] };
    readonly windows: readonly WindowReport[];
    readonly patterns: readonly AbstractedPattern[];
    readonly refusals: Partial<Record<PatternAbstractRefusal, number>>;
    readonly refusalDetails: Readonly<Record<string, number>>;
    readonly malformed: number;
    readonly costMicroUsd: number;
    readonly tokensUsed: number;
    readonly callIds: readonly string[];
}

/** The result of a run over a work with nothing to abstract (rule 6: never "no pattern"). */
export function notAssessedResult(): AbstractionResult {
    return {
        engineVersion: TENSOR_LOGIC_VERSION,
        canonicalVersion: PATTERN_CANONICAL_VERSION,
        promptVersion: PATTERN_ABSTRACT_PROMPT_VERSION,
        outcome: 'NOT_ASSESSED',
        reason: 'EMPTY_WORK',
        lines: { total: 0, answered: 0, notRead: [] },
        windows: [],
        patterns: [],
        refusals: {},
        refusalDetails: {},
        malformed: 0,
        costMicroUsd: 0,
        tokensUsed: 0,
        callIds: [],
    };
}

// ─── Deduplication, shared by a run and the replay ──────────────────────────────────────────────────────────────────

/** What one window's answer gives: the candidates kept as new, and how many were already held. */
interface Deduped {
    readonly fresh: VerifiedCandidate[];
    /** For each kept candidate already held: the index of the pattern holding its form. */
    readonly heldAgain: number[];
}

/**
 * Hold each verified candidate against the forms the run has: a form already held is a duplicate, never kept twice. A
 * new form is held under the index its pattern will have (`start` and the fresh ones before it).
 */
function dedupe(kept: readonly VerifiedCandidate[], held: Map<string, number>, start: number): Deduped {
    const fresh: VerifiedCandidate[] = [];
    const heldAgain: number[] = [];
    for (const c of kept) {
        if (c.canonical.status === 'CANONICAL') {
            const prior = held.get(c.canonical.hash);
            if (prior !== undefined) {
                heldAgain.push(prior);
                continue;
            }
            held.set(c.canonical.hash, start + fresh.length);
        }
        fresh.push(c);
    }
    return { fresh, heldAgain };
}

function merge(into: Partial<Record<string, number>>, from: Partial<Record<string, number>>) {
    for (const [k, n] of Object.entries(from)) into[k] = (into[k] ?? 0) + (n ?? 0);
}

/** The verification's refusals added to the screening's, by code and by `CODE:DETAIL`. */
function refusalsOf(screening: Screening, verification: Verification, duplicates: number) {
    const refusals: Partial<Record<PatternAbstractRefusal, number>> = { ...screening.refusals };
    const details: Record<string, number> = { ...screening.details };
    for (const r of verification.refused) {
        refusals[r.code] = (refusals[r.code] ?? 0) + 1;
        const key = `${r.code}:${r.detail}`;
        details[key] = (details[key] ?? 0) + 1;
    }
    if (duplicates > 0) {
        refusals.DUPLICATE = (refusals.DUPLICATE ?? 0) + duplicates;
        details.DUPLICATE = (details.DUPLICATE ?? 0) + duplicates;
    }
    return { refusals, details };
}

/** A kept candidate as the run reports it: its core named `P<n>`, its citations by the core's steps. */
function patternOf(c: VerifiedCandidate, n: number, windowIndex: number): AbstractedPattern {
    const def: PatternDef = { ...c.coreDef, name: `P${n}` };
    const citations: Record<string, readonly string[]> = {};
    for (const s of def.steps) {
        const keys = c.citations.get(s.key);
        if (keys !== undefined) citations[s.key] = keys;
    }
    return {
        def,
        label: c.label,
        definition: c.definition,
        roleKinds: c.roleKinds,
        citations,
        canonical: c.canonical.status === 'CANONICAL' ? { hash: c.canonical.hash } : { notCanonicalised: true },
        instances: c.instances,
        instancesAtLeast: c.instancesAtLeast,
        homeUnits: c.homeUnits,
        foundIn: [windowIndex],
    };
}

// ─── The replay (the evaluation) ────────────────────────────────────────────────────────────────────────────────────

export interface ReplayContext {
    readonly workInput: EvaluationInput;
    readonly figureIndex: FigureIndex;
    /** Canonical hash → the index of the pattern holding it. */
    readonly held: Map<string, number>;
    /** The record replay's shared budgets: nodes for every search, engine work for every evaluation. */
    readonly budget?: NodeBudget;
    readonly engineBudget?: EngineBudget;
}

/**
 * One window's recorded answer replayed through the product's own steps, synchronously: what a run would keep of it,
 * with its screening and its verification. The evaluation grades what this keeps (D71).
 */
export function abstractOneWindowSync(lines: AbstractLines, window: PlannedWindow, raw: unknown, ctx: ReplayContext): { kept: VerifiedCandidate[]; screening: Screening; verification: Verification; duplicates: number } {
    const screening = screenAbstractAnswer(raw, { lines, window, figureIndex: ctx.figureIndex, windowIndex: window.index, budget: ctx.budget });
    const verification = verifyCandidatesSync(screening.candidates, ctx.workInput, lines, { engineBudget: ctx.engineBudget });
    const { fresh, heldAgain } = dedupe(verification.kept, ctx.held, ctx.held.size);
    return { kept: fresh, screening, verification, duplicates: heldAgain.length };
}

// ─── A run ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const STOPPING_FAILURES: ReadonlySet<string> = new Set(['KILL_SWITCH', 'WORKSPACE_CEILING', 'AI_UNAVAILABLE', 'ABORTED']);
const WINDOW_ONLY_FAILURES: ReadonlySet<string> = new Set(['GUARD_REFUSED', 'PROMPT_INVALID']);

/** The lines no answered window read, as maximal runs of one reason: the code of the first window over them, else the plan's. */
function notReadOf(lines: AbstractLines, plan: WindowPlan, reports: readonly WindowReport[]): { answered: number; notRead: { from: string; to: string; reason: string }[] } {
    const n = lines.occurrences.length;
    const reason: (string | null)[] = new Array<string | null>(n).fill('CALL_OVER_BUDGET');
    plan.windows.forEach((w, i) => {
        const r = reports[i];
        for (let k = w.from; k < w.to; k++) {
            if (r.state === 'ANSWERED') reason[k] = null;
            else if (reason[k] === 'CALL_OVER_BUDGET') reason[k] = r.code ?? r.state;
        }
    });
    let answered = 0;
    const notRead: { from: string; to: string; reason: string }[] = [];
    for (let i = 0; i < n; i++) {
        if (reason[i] === null) {
            answered++;
            continue;
        }
        let j = i;
        while (j + 1 < n && reason[j + 1] === reason[i]) j++;
        notRead.push({ from: lines.occurrences[i].tag, to: lines.occurrences[j].tag, reason: reason[i]! });
        i = j;
    }
    return { answered, notRead };
}

/** Run the abstraction over a planned work (the header). `input` is the whole work, read once for the engine. */
export async function runAbstraction(input: AbstractInput, lines: AbstractLines, plan: WindowPlan, deps: AbstractionDeps): Promise<AbstractionResult> {
    const built = workInput(input.dissection);
    // The lines were built from this dissection, so it builds; a refusal here is a programming error.
    if (!built.ok) throw new Error(`runAbstraction: a dissection the lines accepted did not build (${built.problems[0]?.code ?? 'REFUSED'})`);
    const work = built.input;
    const index = figureIndex(lines.figureNames);
    const held = new Map<string, number>();
    const patterns: AbstractedPattern[] = [];
    const reports: WindowReport[] = [];
    const refusals: Partial<Record<string, number>> = {};
    const refusalDetails: Partial<Record<string, number>> = {};
    let malformed = 0;
    let costMicroUsd = 0;
    let tokensUsed = 0;
    const callIds: string[] = [];
    let stop: AbstractStop | null = null;
    let failuresInRow = 0;
    let sent = 0;

    const report = (w: PlannedWindow, state: WindowReport['state'], code: string | null, extra: Partial<WindowReport> = {}): WindowReport => ({
        index: w.index,
        from: lines.occurrences[w.from].tag,
        to: lines.occurrences[w.to - 1].tag,
        lines: w.to - w.from,
        contextShown: w.contextShown,
        contextCut: w.contextCut,
        state,
        code,
        kept: 0,
        duplicates: 0,
        refused: 0,
        worstMicroUsd: w.worstMicroUsd,
        costMicroUsd: 0,
        ...extra,
    });

    for (const w of plan.windows) {
        if (stop !== null) {
            reports.push(report(w, 'NOT_SENT', stop));
            continue;
        }
        if (deps.signal?.aborted) {
            stop = 'ABORTED';
            reports.push(report(w, 'NOT_SENT', stop));
            continue;
        }
        const go = await deps.beforeCall(w, costMicroUsd);
        if (go !== 'GO') {
            stop = go;
            reports.push(report(w, 'NOT_SENT', stop));
            continue;
        }
        sent++;
        const result = await deps.abstracter.extract({ data: w.blocks, bookId: null }, deps.signal);
        costMicroUsd += result.costMicroUsd;
        tokensUsed += result.tokensUsed;
        callIds.push(...result.callIds);
        if (!result.ok) {
            const refusedByModel = result.failure === 'PROVIDER_FAILURE' && isModelRefusal(result.errorCode);
            const code = refusedByModel ? MODEL_REFUSED : result.failure;
            reports.push(report(w, 'FAILED', code, { costMicroUsd: result.costMicroUsd }));
            logger.info('patterns.abstract.window', { window: w.index, state: 'FAILED', code, lines: w.to - w.from });
            if (STOPPING_FAILURES.has(result.failure)) {
                stop = result.failure as AbstractStop;
                continue;
            }
            if (refusedByModel || WINDOW_ONLY_FAILURES.has(result.failure)) continue;
            failuresInRow++;
            if (failuresInRow >= ABSTRACT_FAILURES_IN_A_ROW_MAX) stop = 'PROVIDER_FAILING';
            continue;
        }
        failuresInRow = 0;

        const screening = screenAbstractAnswer(result.output, { lines, window: w, figureIndex: index, windowIndex: w.index });
        const verification = await verifyCandidates(screening.candidates, work, lines, deps.yielding);
        const { fresh, heldAgain } = dedupe(verification.kept, held, patterns.length);
        // The fresh ones first: a duplicate may be of a pattern this very window found, held under the index it is
        // about to take.
        for (const c of fresh) patterns.push(patternOf(c, patterns.length + 1, w.index));
        for (const i of heldAgain) {
            const p = patterns[i];
            if (!p.foundIn.includes(w.index)) patterns[i] = { ...p, foundIn: [...p.foundIn, w.index] };
        }
        const counted = refusalsOf(screening, verification, heldAgain.length);
        merge(refusals, counted.refusals);
        merge(refusalDetails, counted.details);
        malformed += screening.malformed;
        const refused = Object.values(counted.refusals).reduce((n, k) => n + (k ?? 0), 0);
        reports.push(report(w, 'ANSWERED', null, { kept: fresh.length, duplicates: heldAgain.length, refused, costMicroUsd: result.costMicroUsd }));
        logger.info('patterns.abstract.window', { window: w.index, state: 'ANSWERED', lines: w.to - w.from, kept: fresh.length, duplicates: heldAgain.length, refused });
    }

    const { answered, notRead } = notReadOf(lines, plan, reports);
    const allAnswered = reports.length > 0 && reports.every((r) => r.state === 'ANSWERED');
    let outcome: AbstractionOutcome;
    let reason: string | null;
    if (sent === 0) {
        outcome = 'NOTHING_SENT';
        reason = stop ?? (plan.windows.length === 0 ? 'CALL_OVER_BUDGET' : null);
    } else if (stop !== null) {
        outcome = 'STOPPED';
        reason = stop;
    } else if (plan.overBudget.length === 0 && allAnswered && plan.linesTotal > 0) {
        outcome = 'COMPLETE';
        reason = null;
    } else {
        outcome = 'PARTIAL';
        reason = plan.overBudget.length > 0 ? 'CALL_OVER_BUDGET' : (reports.find((r) => r.state !== 'ANSWERED')?.code ?? null);
    }
    logger.info('patterns.abstract.run', { outcome, reason, windows: reports.length, sent, patterns: patterns.length, linesTotal: plan.linesTotal, linesAnswered: answered, costMicroUsd });
    return {
        engineVersion: TENSOR_LOGIC_VERSION,
        canonicalVersion: PATTERN_CANONICAL_VERSION,
        promptVersion: PATTERN_ABSTRACT_PROMPT_VERSION,
        outcome,
        reason,
        lines: { total: plan.linesTotal, answered, notRead },
        windows: reports,
        patterns,
        refusals: refusals as Partial<Record<PatternAbstractRefusal, number>>,
        refusalDetails: refusalDetails as Record<string, number>,
        malformed,
        costMicroUsd,
        tokensUsed,
        callIds,
    };
}
