/**
 * THE THIRD HOLDOUT'S TWO RESULTS, handed to the rule fixed before them (`third-rule.ts`). Pure.
 *
 *   recentPairs   the free comparison's IN_WINDOW cases: how many pairs TYPED's calls show and how many SEMANTIC's. What the
 *                 pre-check reads before anything is paid, and the verdict's RECENT KEPT.
 *   thirdReport   the paid answers and the free comparison, judged.
 */
import type { SelectionCase } from './cases';
import { runArm } from './arms';
import { cleanReport, type CleanReport } from './clean-false-alarms';
import { gradeDetection, pairedDetection, type ArmDetection, type ArmPair, type DetectionRecord } from './detection';
import type { PairedComparison } from './paired';
import { assertScoresUsable, runSemanticArm, type ScoreSet, type SemanticScores } from './semantic';
import { thirdVerdict, type RecentPairs, type ThirdVerdict } from './third-rule';

export function recentPairs(cases: readonly SelectionCase[], scores: SemanticScores, set: ScoreSet = 'THIRD'): RecentPairs {
    const recent = cases.filter((c) => c.family === 'IN_WINDOW');
    for (const c of recent) assertScoresUsable(c, scores);
    const shown = (r: { readonly byFamily: Readonly<Record<string, { recovered: number }>> }) => r.byFamily.IN_WINDOW?.recovered ?? 0;
    return { cases: recent.length, typed: shown(runArm('TYPED', recent)), semantic: shown(runSemanticArm(recent, scores, set)) };
}

export interface ThirdReport {
    readonly verdict: ThirdVerdict;
    readonly recent: RecentPairs;
    /** Expected pairs proposed, SEMANTIC (a) and TYPED (b), by text. */
    readonly detected: PairedComparison;
    readonly clean: CleanReport;
    readonly arms: readonly ArmDetection[];
}

export function thirdReport(answers: DetectionRecord['answers'], sample: readonly SelectionCase[], pair: ArmPair, recent: RecentPairs): ThirdReport {
    const detected = pairedDetection(answers, sample, 'byText', pair).detected;
    const clean = cleanReport(answers, sample, pair);
    const verdict = thirdVerdict({ detected, withPair: sample.filter((c) => c.expect.length > 0).length, clear: clean.clear, paid: sample.length, recent });
    return { verdict, recent, detected, clean, arms: gradeDetection(answers, sample, pair) };
}
