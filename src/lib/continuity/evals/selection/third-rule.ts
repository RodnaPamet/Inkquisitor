/**
 * WHETHER THE SEMANTIC ARM IS ADOPTED (owner decision, 31 December 2026). Pure. FIXED WITH THE CASES (`third-cases.ts`),
 * before any similarity was made for them and before any arm or model saw them. Changing a line of this after a result is a
 * new question, and needs a new set.
 *
 * The owner's rule: adopt only if the model finds clearly more contradictions, the arm loses at most 1 more recent pair in 30
 * than today's selector, and it raises no more false alarms. SEMANTIC is compared with TYPED, the live selector, as follows.
 * All three must hold (`thirdVerdict`); each is reported on its own.
 *
 *   MORE FOUND      Judged on the paid run's 36 cases that hold a contradiction (30 POSITIVE, 6 IN_WINDOW). Case by case, the
 *                   expected pair proposed from SEMANTIC's call less the same from TYPED's; a pair a call did not show was not
 *                   found. `pairedComparison`: the 95% percentile bootstrap interval of the mean difference, whole TEXTS drawn
 *                   again (`byText`: two books that hold the same two sentences are not two observations). Holds when
 *                   the whole interval is above zero. With none lost, that is from four pairs in 36 on.
 *   RECENT KEPT     Judged on the free comparison, not on the paid run: the 30 IN_WINDOW cases of the whole set, where the
 *                   older half of the pair is among the newest facts. The pairs TYPED's calls show less the pairs SEMANTIC's
 *                   show, a net count and exact: no model, no interval. There are exactly 30, so nothing is scaled: at most 1.
 *                   (Over n cases it would be a thirtieth of n, rounded down.) Half of the 30 have 25 or 60 new facts, where
 *                   the two arms made the same call on the fresh holdout, so a loss can be expected from the other 15 only.
 *                   The paid run holds 6 recent pairs; a thirtieth of 6 is no pair at all, so what the model says about
 *                   those 6 is reported, and counts under MORE FOUND, but does not decide this one.
 *   NO MORE FALSE   Judged on all 42 paid cases by the rule of the clean run, unchanged (`clean-false-alarms.ts`): the pairs of
 *                   two errands a call was flagged for, SEMANTIC's less TYPED's, over the cases whose two calls hold different
 *                   facts. Holds on PASS, when the interval does not go above zero. A flag in one more case than TYPED,
 *                   with none the other way, already withholds it.
 *
 * TOO FEW ANSWERS decide nothing: MORE FOUND and NO MORE FALSE each need the share of their cases the clean run needed
 * (50 of 60): 30 of 36 and 35 of 42. A condition not settled is a condition that does not hold: NOT adopted.
 *
 * THE PRE-CHECK (`thirdPreCheck`). RECENT KEPT is known before anything is paid. When SEMANTIC shows two or more fewer of the
 * 30 recent pairs than TYPED, the rule is already broken, no answer of a model could change it, and the paid run is not made.
 */
import { CLEAN_MIN_COMPARED, cleanVerdict } from './clean-false-alarms';
import type { PairedComparison } from './paired';

/** The owner's words: at most 1 more recent pair lost in 30. */
export const RECENT_LOSS_ONE_IN = 30;
/** What the paid run may cost at most, in dollars: the budget it is started with. */
export const THIRD_BUDGET_USD = 15;

/** The cases that must be compared before a condition is judged: the clean run's fifty in sixty. */
export const leastCompared = (cases: number): number => Math.ceil((cases * CLEAN_MIN_COMPARED) / 60);

/** The free comparison's IN_WINDOW cases: how many there are, and how many pairs each arm's calls show. */
export interface RecentPairs {
    readonly cases: number;
    readonly typed: number;
    readonly semantic: number;
}

/** NOT_SETTLED: too few cases, or an interval on both sides of zero. */
export type ConditionState = 'HOLDS' | 'DOES_NOT_HOLD' | 'NOT_SETTLED';

export function moreFound(detected: PairedComparison, cases: number): ConditionState {
    if (detected.interval === null || detected.cases < leastCompared(cases)) return 'NOT_SETTLED';
    const [low, high] = detected.interval;
    if (low > 0) return 'HOLDS';
    return high > 0 ? 'NOT_SETTLED' : 'DOES_NOT_HOLD';
}

export function recentKept(recent: RecentPairs): ConditionState {
    if (recent.cases < RECENT_LOSS_ONE_IN) return 'NOT_SETTLED';
    return recent.typed - recent.semantic <= Math.floor(recent.cases / RECENT_LOSS_ONE_IN) ? 'HOLDS' : 'DOES_NOT_HOLD';
}

export function noMoreFalse(clear: PairedComparison, cases: number): ConditionState {
    return ({ PASS: 'HOLDS', FAIL: 'DOES_NOT_HOLD', INCONCLUSIVE: 'NOT_SETTLED' } as const)[cleanVerdict(clear, leastCompared(cases))];
}

export interface ThirdResults {
    /** SEMANTIC (a) and TYPED (b): expected pairs proposed, by text, over the paid cases that hold one; how many those are. */
    readonly detected: PairedComparison;
    readonly withPair: number;
    /** SEMANTIC (a) and TYPED (b): clear false alarms a case, over the paid cases whose calls differ; how many were paid for. */
    readonly clear: PairedComparison;
    readonly paid: number;
    readonly recent: RecentPairs;
}

export interface ThirdVerdict {
    readonly verdict: 'ADOPT' | 'NOT';
    readonly moreFound: ConditionState;
    readonly recentKept: ConditionState;
    readonly noMoreFalse: ConditionState;
}

export function thirdVerdict(r: ThirdResults): ThirdVerdict {
    const conditions = { moreFound: moreFound(r.detected, r.withPair), recentKept: recentKept(r.recent), noMoreFalse: noMoreFalse(r.clear, r.paid) };
    return { verdict: Object.values(conditions).every((c) => c === 'HOLDS') ? 'ADOPT' : 'NOT', ...conditions };
}

/** Before anything is paid: STOP when the recent pairs alone already decide against the arm. */
export function thirdPreCheck(recent: RecentPairs): 'PAY' | 'STOP' {
    return recentKept(recent) === 'HOLDS' ? 'PAY' : 'STOP';
}
