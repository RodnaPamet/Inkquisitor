/**
 * WHAT AN ABSTRACTION RUN COSTS (Phase 8.1, ABSTRACT; rule 9), from the product's own price table and the rule 2.1's
 * ledger reserves by (`src/lib/continuity/evals/selection/detection-cost.ts` is its twin). Server-only.
 *
 *   expected       every window's prompt at `CHARS_PER_TOKEN`, with the WHOLE output budget: likelier high than low
 *   firstAttempts  the most the calls can cost if none is repaired (every UTF-8 byte a token, the whole output budget)
 *   worst          the same with every call repaired: each window's worst case, summed. What the author confirms
 *   dearestCall    the dearest single call's worst case
 *   needed         the least budget a run is started on: `firstAttempts` and room for the last call's reservation,
 *                  which the ledger takes at that call's worst case before sending it
 *
 * The per-call figures are `call-cost.ts`'s, re-exported here. The evaluation set's own cost (`patternAbstractEvalCost`, its
 * windows priced by this rule) is held under `PATTERN_ABSTRACT_EVAL_NEEDED_MAX_MICRO_USD`, the Evals spend's share (D68).
 */
import { costMicroUsd } from '@/lib/ai/pricing';
import type { AuthorDataBlock } from '@/lib/ai/prompt';
import { modelForTier } from '@/lib/ai/tiers';
import { CHARS_PER_TOKEN } from '@/lib/sources/vocabulary';
import { patternAbstractCallFirstAttempt, patternAbstractCallWorstCase, patternAbstractInputBound } from './call-cost';
import { caseWindow, patternAbstractCases } from './evals/eval-set';
import { PATTERN_ABSTRACT_MAX_OUTPUT_TOKENS } from './limits';
import { PATTERN_ABSTRACT_PROMPT } from './prompt';
import type { WindowPlan } from './windows';

export { patternAbstractCallFirstAttempt, patternAbstractCallWorstCase, patternAbstractInputBound };

/** What a set of calls costs; all in µUSD. */
export interface PatternAbstractCallsCost {
    readonly calls: number;
    readonly expected: number;
    readonly firstAttempts: number;
    readonly worst: number;
    readonly dearestCall: number;
    readonly needed: number;
}

/** A run's estimate: its calls' cost, beside how much of the work its windows cover. */
export interface AbstractionEstimate extends Omit<PatternAbstractCallsCost, 'calls'> {
    readonly windows: number;
    readonly overBudgetWindows: number;
    readonly linesTotal: number;
    readonly linesInWindows: number;
}

/** The cost of these calls, one list of data blocks each, by the rules the header states. */
export function patternAbstractCallsCost(calls: readonly (readonly AuthorDataBlock[])[], model: string = modelForTier(PATTERN_ABSTRACT_PROMPT.tier)): PatternAbstractCallsCost {
    const outputTokens = PATTERN_ABSTRACT_MAX_OUTPUT_TOKENS;
    let [expected, firstAttempts, worst, dearestCall] = [0, 0, 0, 0];
    for (const blocks of calls) {
        const chars = PATTERN_ABSTRACT_PROMPT.system.length + PATTERN_ABSTRACT_PROMPT.task.length + blocks.reduce((n, b) => n + b.text.length, 0);
        const most = patternAbstractCallWorstCase(blocks, model);
        expected += costMicroUsd(model, { inputTokens: Math.ceil(chars / CHARS_PER_TOKEN), outputTokens });
        firstAttempts += patternAbstractCallFirstAttempt(blocks, model);
        worst += most;
        dearestCall = Math.max(dearestCall, most);
    }
    return { calls: calls.length, expected, firstAttempts, worst, dearestCall, needed: firstAttempts + dearestCall };
}

/**
 * A planned run's estimate: the accepted windows' cost and how many lines they cover. The prices are the plan's own
 * (each window priced once, as it was planned, on the tier's model), never priced again: a price neutralises the window's
 * whole text, so pricing again would double the work of an estimate at the size bounds.
 */
export function abstractionEstimate(plan: WindowPlan): AbstractionEstimate {
    const model = modelForTier(PATTERN_ABSTRACT_PROMPT.tier);
    let [expected, firstAttempts, worst, dearestCall] = [0, 0, 0, 0];
    for (const w of plan.windows) {
        const chars = PATTERN_ABSTRACT_PROMPT.system.length + PATTERN_ABSTRACT_PROMPT.task.length + w.blocks.reduce((n, b) => n + b.text.length, 0);
        expected += costMicroUsd(model, { inputTokens: Math.ceil(chars / CHARS_PER_TOKEN), outputTokens: PATTERN_ABSTRACT_MAX_OUTPUT_TOKENS });
        firstAttempts += w.firstAttemptMicroUsd;
        worst += w.worstMicroUsd;
        dearestCall = Math.max(dearestCall, w.worstMicroUsd);
    }
    const cost = { expected, firstAttempts, worst, dearestCall, needed: firstAttempts + dearestCall };
    const covered = new Uint8Array(plan.linesTotal);
    for (const w of plan.windows) covered.fill(1, w.from, w.to);
    let linesInWindows = 0;
    for (const c of covered) linesInWindows += c;
    return {
        windows: plan.windows.length,
        overBudgetWindows: plan.overBudget.length,
        linesTotal: plan.linesTotal,
        linesInWindows,
        expected: cost.expected,
        firstAttempts: cost.firstAttempts,
        worst: cost.worst,
        dearestCall: cost.dearestCall,
        needed: cost.needed,
    };
}

/** The evaluation set's run, as the runner prices it: one call a case, over the case's one window. */
export type PatternAbstractEvalCost = PatternAbstractCallsCost;

/**
 * What the set's Evals run costs at most, by the rule above: every case's call priced over the very blocks it sends
 * (`caseWindow`). Its `needed` is held under `PATTERN_ABSTRACT_EVAL_NEEDED_MAX_MICRO_USD` by test (D68).
 */
export function patternAbstractEvalCost(model: string = modelForTier(PATTERN_ABSTRACT_PROMPT.tier)): PatternAbstractEvalCost {
    return patternAbstractCallsCost(
        patternAbstractCases.map((c) => caseWindow(c).window.blocks),
        model,
    );
}
