/**
 * WHETHER THE SEMANTIC ARM IS ADOPTED (owner decision, 31 December 2026). Pure. FIXED BEFORE ANYTHING WAS RUN: written with the
 * first draft of the cases (`third-cases.ts`) and corrected after two independent readings, while no similarity had been made
 * for them and no arm or model had seen them. Changing a line of this after a result is a new question, and needs a new set.
 *
 * What the corrections changed: a run that ended early could have said ADOPT, because it asks the older pairs first and the clean
 * cases last; a false alarm that involves a planted fact was not counted, and then only when SEMANTIC had more of them; and a run
 * could have been paid for that no answer could decide.
 *
 * The owner's rule: adopt only if the model finds clearly more contradictions, the arm loses at most 1 more recent pair in 30
 * than today's selector, and it raises no more false alarms. SEMANTIC is compared with TYPED, the live selector, as follows.
 * All three must hold (`thirdVerdict`); each is reported on its own. A case is ANSWERED when both arms' calls were.
 *
 *   MORE FOUND      Judged on the paid run's 36 cases that hold a contradiction (30 POSITIVE, 6 IN_WINDOW). Case by case, the
 *                   expected pair proposed from SEMANTIC's call less the same from TYPED's; a pair a call did not show was not
 *                   found. `pairedComparison`: the 95% percentile bootstrap interval of the mean difference, whole TEXTS drawn
 *                   again (`byText`: two books that hold the same two sentences are not two observations). Holds when the
 *                   whole interval is above zero. With none lost, that is from four pairs in 36 on. Cases with no answer: it
 *                   must hold twice, over the answered cases, and over all 36 with each unanswered one counted as found by
 *                   TYPED and missed by SEMANTIC; and all 6 recent cases must be answered.
 *   RECENT KEPT     Judged on the free comparison, not on the paid run: the 30 IN_WINDOW cases of the whole set, where the
 *                   older half of the pair is among the newest facts. The pairs TYPED's calls show less the pairs SEMANTIC's
 *                   show, a net count and exact: no model, no interval. There are exactly 30, so nothing is scaled: at most 1.
 *                   (Over n cases it would be a thirtieth of n, rounded down.) Half of the 30 have 25 or 60 new facts, where
 *                   the two arms made the same call on the fresh holdout, so a loss can be expected from the other 15 only.
 *                   The paid run holds 6 recent pairs; a thirtieth of 6 is no pair at all, so what the model says about
 *                   those 6 is reported, and counts under MORE FOUND, but does not decide this one.
 *   NO MORE FALSE   Judged on all 42 paid cases. A clear false alarm is a flagged pair no case expects that can both be true:
 *                     - two errands: always, but for the two questionable sorts of the clean run's rubric (`clean-false-alarms.ts`);
 *                     - a planted fact with another fact of the same person: nobody can say by rule. When either arm's calls were
 *                       flagged for any such pair, the verdict waits (LABELS_NEEDED) until a person has labelled them all, both arms'
 *                       together, without being told which arm raised which (`third-labels.ts`, whose rubric is fixed too). However
 *                       many each arm has: six real contradictions from TYPED would hide six false ones from SEMANTIC. Labelled
 *                       `not` is a clear false alarm; `arguable` is not, and is reported.
 *                   Then, case by case, SEMANTIC's clear false alarms less TYPED's, by the statistic of the clean run: holds when
 *                   the interval does not go above zero. A flag in one more case than TYPED, with none the other way, already
 *                   withholds it. At least 35 cases whose two calls differ must be answered (the clean run's 50 in 60). Cases
 *                   with no answer: all 6 clean cases must be answered, and it must hold twice, over the answered cases and
 *                   with every other unanswered case counted as one more flag for SEMANTIC. So one call that failed twice is
 *                   enough to withhold it, unless TYPED was flagged in several more cases.
 *
 * A CALL WITH NO ANSWER IS ASKED ONCE MORE, at the end of the same run, whichever arm's it is, in the order they were first asked and
 * inside the same budget (`detectionAnswers`). No answer to it could be read, so asking again chooses nothing. The second time counts;
 * a call that fails twice is unanswered. A run the budget has ended asks nothing again.
 *
 * A condition that is not settled is a condition that does not hold: NOT adopted. WITHHELD is said only when the labels are all
 * that is missing.
 *
 * THE PRE-CHECK (`thirdPreCheck`), before anything is paid. STOP when no answer of a model could lead to ADOPT: SEMANTIC shows two
 * or more fewer of the 30 recent pairs than TYPED, or fewer than 35 of the 42 cases have calls that differ.
 */
import { CLEAN_MIN_COMPARED, cleanVerdict } from './clean-false-alarms';
import type { PairedComparison } from './paired';

/** The owner's words: at most 1 more recent pair lost in 30. */
export const RECENT_LOSS_ONE_IN = 30;
/** What the paid run may cost at most, in dollars: the budget it is started with, and the most it is accepted with. */
export const THIRD_BUDGET_USD = 15;

/** The cases with two different calls that must be answered: the clean run's fifty in sixty. */
export const leastCompared = (cases: number): number => Math.ceil((cases * CLEAN_MIN_COMPARED) / 60);

/** The free comparison's IN_WINDOW cases: how many there are, and how many pairs each arm's calls show. */
export interface RecentPairs {
    readonly cases: number;
    readonly typed: number;
    readonly semantic: number;
}

/** A comparison over the answered cases, and over those and the unanswered ones, each counted against SEMANTIC. */
export interface TwoReadings {
    readonly asRead: PairedComparison;
    readonly atWorst: PairedComparison;
    /** Cases not answered in both arms. */
    readonly missing: number;
    /** Those of them the condition cannot do without: the recent cases for MORE FOUND, the clean ones for NO MORE FALSE. */
    readonly missingNeeded: number;
}

/** NOT_SETTLED: too few answers, or an interval on both sides of zero. LABELS_NEEDED: NO MORE FALSE alone, waiting for a person. */
export type ConditionState = 'HOLDS' | 'DOES_NOT_HOLD' | 'NOT_SETTLED' | 'LABELS_NEEDED';

export function moreFound({ asRead, atWorst, missing, missingNeeded }: TwoReadings): ConditionState {
    if (missingNeeded > 0 || asRead.interval === null || atWorst.interval === null) return 'NOT_SETTLED';
    if (asRead.interval[0] > 0 && atWorst.interval[0] > 0) return 'HOLDS';
    // What an incomplete run does not show, its missing answers might have.
    return missing === 0 && asRead.interval[1] <= 0 ? 'DOES_NOT_HOLD' : 'NOT_SETTLED';
}

export function recentKept(recent: RecentPairs): ConditionState {
    if (recent.cases < RECENT_LOSS_ONE_IN) return 'NOT_SETTLED';
    return recent.typed - recent.semantic <= Math.floor(recent.cases / RECENT_LOSS_ONE_IN) ? 'HOLDS' : 'DOES_NOT_HOLD';
}

/** Flagged pairs no case expects that hold a planted fact and another of the same person, by arm; and whether a person labelled them. */
export interface PlantedFlags {
    readonly typed: number;
    readonly semantic: number;
    readonly labelled: boolean;
}

export function noMoreFalse({ asRead, atWorst, missing, missingNeeded }: TwoReadings, planted: PlantedFlags, paid: number): ConditionState {
    const least = leastCompared(paid);
    if (missingNeeded > 0 || asRead.cases < least) return 'NOT_SETTLED';
    if (!planted.labelled && planted.typed + planted.semantic > 0) return 'LABELS_NEEDED';
    if (cleanVerdict(asRead, least) === 'PASS' && cleanVerdict(atWorst, least) === 'PASS') return 'HOLDS';
    return missing === 0 && cleanVerdict(asRead, least) === 'FAIL' ? 'DOES_NOT_HOLD' : 'NOT_SETTLED';
}

export interface ThirdResults {
    /** SEMANTIC (a) and TYPED (b): expected pairs proposed, by text, over the paid cases that hold one. */
    readonly detected: TwoReadings;
    /** SEMANTIC (a) and TYPED (b): clear false alarms a case, over the paid cases whose calls differ; how many were paid for. */
    readonly clear: TwoReadings;
    readonly paid: number;
    readonly planted: PlantedFlags;
    readonly recent: RecentPairs;
}

export interface ThirdVerdict {
    readonly verdict: 'ADOPT' | 'WITHHELD' | 'NOT';
    readonly moreFound: ConditionState;
    readonly recentKept: ConditionState;
    readonly noMoreFalse: ConditionState;
}

export function thirdVerdict(r: ThirdResults): ThirdVerdict {
    const conditions = { moreFound: moreFound(r.detected), recentKept: recentKept(r.recent), noMoreFalse: noMoreFalse(r.clear, r.planted, r.paid) };
    const open = Object.values(conditions).filter((c) => c !== 'HOLDS');
    return { verdict: open.length === 0 ? 'ADOPT' : open.every((c) => c === 'LABELS_NEEDED') ? 'WITHHELD' : 'NOT', ...conditions };
}

/** Before anything is paid: why no answer of a model could lead to ADOPT; empty when one could. `differing`: paid cases whose two calls differ. */
export function thirdPreCheck(recent: RecentPairs, differing: number, paid: number): string[] {
    const least = leastCompared(paid);
    return [
        ...(recentKept(recent) === 'HOLDS' ? [] : [`the semantic arm shows ${recent.semantic} of ${recent.cases} recent pairs and the live selector ${recent.typed}`]),
        ...(differing >= least ? [] : [`only ${differing} of the ${paid} paid cases have calls that differ, and ${least} must be answered`]),
    ];
}
