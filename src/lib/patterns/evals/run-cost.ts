/**
 * WHAT THE STORY PATTERN EVALUATION RUN COSTS AT MOST, AND HOW LONG IT MAY TAKE (Phase 8.1; rule 9, D88, D91).
 *
 * The Evals workflow's `patterns` input runs three things on ONE dispatch, in this order (`scripts/evaluate-packs.ts`):
 * the reading bar (`dissect/evals/pattern-dissect.json`, one call a case), the abstraction set
 * (`abstract/evals/pattern-abstract.json`, one call a case) and, last, the gold report over the two works
 * (`dissect/evals/gold-set.json`, one call an excerpt). Every call is priced here over the EXACT blocks the runner sends:
 * a bar case's unit text and its entity block (`caseBlock`), an excerpt's text and its block (`goldBlock`), an
 * abstraction case's one window (`patternAbstractEvalCost`, over `caseWindow`). Nothing is priced at a cap: a set that
 * grows moves the figure, and the test holds it.
 *
 *   firstAttempts  every call's first attempt (each byte a token at the dearer input rate, the whole output budget):
 *                  the run's most if no call is repaired
 *   worst          every call's worst case (its one repair included): the run's most with every call repaired, which
 *                  is more than any dispatch budget, so the budget (the workspace's ceiling) is the run's hard stop
 *   dearestCall    the dearest single call's worst case (its one repair included): what the ledger reserves for it
 *   needed         firstAttempts + dearestCall, the least budget a run is started on (the rule `detection-cost.ts` and
 *                  both features' own cost modules use). Held at or below `PATTERN_EVAL_NEEDED_CAP_MICRO_USD` by test
 *   expected       the prompt's and blocks' characters at `CHARS_PER_TOKEN`, each feature's expected output back
 *
 * D88 (the owner's decision of 2026-12-28): Phase 8's paid Evals runs spend at most $100 in all; 8.1 is ONE dispatch of
 * about $23 (`PATTERN_EVAL_DISPATCH_BUDGET_USD`) whose `needed` is at most $21, plus one re-run should a record miss its
 * bar. A pattern model run given a budget above it is refused, by the runner (`modelRunBudgetRefusal`) and by the
 * workflow's inputs check, so no dispatch spends past the figure the $100 was planned on. The workflow's description
 * states the figures, and its test holds them to the ones here.
 *
 * THE DEADLINE: the runner sends nothing once `PATTERN_EVAL_DEADLINE_MINUTES` have passed since it started, so a slow
 * run ends with what it read rather than being cut by the job's timeout with nothing written. A call takes at most its
 * tier's timeout, which bounds the WHOLE call, its one repair and the SDK's retries included (`TIER_DEFAULTS`, one timer
 * over the call in `callStructured`). The test holds the deadline, the longest call (that one timeout) and the job's
 * set-up inside the workflow's `timeout-minutes`. `minutesLongest` is the run's longest if every call took its whole
 * timeout: more than the deadline, which is why the deadline exists.
 *
 * Evaluation only: product code never imports this module (it reads the gold excerpts from disk).
 */
import { TIER_DEFAULTS } from '@/lib/ai/tiers';
import { patternAbstractEvalCost, type PatternAbstractEvalCost } from '../abstract/cost';
import { PATTERN_ABSTRACT_PROMPT } from '../abstract/prompt';
import { dissectRunCost, type DissectRunCost } from '../dissect/cost';
import { caseBlock, patternDissectCases, type PatternDissectEvalCase } from '../dissect/evals/eval-set';
import { goldBlock, goldExcerptText, patternDissectGoldExcerpts, type PatternDissectGoldExcerpt } from '../dissect/evals/gold-set';
import { dissectBlocks, PATTERN_DISSECT_NARRATIVE_PROMPT } from '../dissect/prompt';

/** D88: the least budget the run is started on is at most $21. */
export const PATTERN_EVAL_NEEDED_CAP_MICRO_USD = 21_000_000;
/** D88: what the run is dispatched with, and the most it is given: a larger budget is refused by the runner and the workflow. */
export const PATTERN_EVAL_DISPATCH_BUDGET_USD = 23;
/** D88: Phase 8's paid Evals runs, all of them, spend at most this. Recorded, read by no code. */
export const PATTERN_PHASE_EVALS_TOTAL_USD = 100;
/** The reading calls one run may make: the bar's cases and the gold report's excerpts together. */
export const PATTERN_EVAL_DISSECT_CALLS_MAX = 75;
/** The abstraction calls one run may make: one a case. */
export const PATTERN_EVAL_ABSTRACT_CASES_MAX = 21;
/** Nothing more is sent this many minutes after the runner started (`./run-month.ts`, which the offline reading reads too). */
export { PATTERN_EVAL_DEADLINE_MINUTES } from './run-month';
/** The Evals job's `timeout-minutes` (the workflow's test holds them equal). */
export const PATTERN_EVAL_JOB_TIMEOUT_MINUTES = 360;
/** What the job spends before the runner starts (the image built, `npm ci`, migrations) and after it ends (the upload). */
export const PATTERN_EVAL_SETUP_MINUTES = 15;

/** The whole run's figures; µUSD but the call counts and the minutes. */
export interface PatternEvalCost {
    /** The reading calls: the bar's and the gold report's together, priced on the reading prompt's tier. */
    readonly dissect: DissectRunCost;
    /** The bar's cases alone, and the gold report's excerpts alone (both inside `dissect`). */
    readonly barCalls: number;
    readonly goldCalls: number;
    readonly abstract: PatternAbstractEvalCost;
    readonly calls: number;
    readonly expected: number;
    readonly firstAttempts: number;
    readonly worst: number;
    readonly dearestCall: number;
    readonly needed: number;
    /** Every call at its tier's whole timeout (which bounds its repair too): the run's longest, were nothing cut by the deadline. */
    readonly minutesLongest: number;
    /** The longest one call can take: its tier's timeout, which covers its one repair and the SDK's retries. */
    readonly longestCallMinutes: number;
}

/** A bar case's call, exactly as `modelPatternDissectAnswers` sends it. */
export function barCaseBlocks(c: PatternDissectEvalCase) {
    return dissectBlocks({ pieceText: c.unit.text, entities: caseBlock(c).text });
}

/** A gold excerpt's call, exactly as `modelPatternDissectGoldAnswers` sends it. */
export function goldExcerptBlocks(e: PatternDissectGoldExcerpt) {
    return dissectBlocks({ pieceText: goldExcerptText(e), entities: goldBlock(e).text });
}

/**
 * The run's figures over the committed sets (the cases and excerpts handed in, for a test's planted set). The reading
 * calls are priced together, so `dissect.dearestCall` is the dearest of the bar's and the gold report's.
 */
export function patternEvalCost(
    opts: { readonly cases?: readonly PatternDissectEvalCase[]; readonly excerpts?: readonly PatternDissectGoldExcerpt[]; readonly abstract?: PatternAbstractEvalCost } = {},
): PatternEvalCost {
    const cases = opts.cases ?? patternDissectCases;
    const excerpts = opts.excerpts ?? patternDissectGoldExcerpts;
    const dissect = dissectRunCost('NARRATIVE', [...cases.map(barCaseBlocks), ...excerpts.map(goldExcerptBlocks)]);
    const abstract = opts.abstract ?? patternAbstractEvalCost();
    const firstAttempts = dissect.firstAttempts + abstract.firstAttempts;
    const dearestCall = Math.max(dissect.dearestCall, abstract.dearestCall);
    const timeout = (tier: keyof typeof TIER_DEFAULTS) => TIER_DEFAULTS[tier].timeoutMs;
    const dissectTimeout = timeout(PATTERN_DISSECT_NARRATIVE_PROMPT.tier);
    const abstractTimeout = timeout(PATTERN_ABSTRACT_PROMPT.tier);
    return Object.freeze({
        dissect,
        barCalls: cases.length,
        goldCalls: excerpts.length,
        abstract,
        calls: dissect.calls + abstract.calls,
        expected: dissect.expected + abstract.expected,
        firstAttempts,
        worst: dissect.worst + abstract.worst,
        dearestCall,
        needed: firstAttempts + dearestCall,
        minutesLongest: Math.ceil((dissect.calls * dissectTimeout + abstract.calls * abstractTimeout) / 60_000),
        longestCallMinutes: Math.ceil(Math.max(dissectTimeout, abstractTimeout) / 60_000),
    });
}
