/**
 * THE THIRD HOLDOUT'S TWO RESULTS, handed to the rule fixed before them (`third-rule.ts`). Pure.
 *
 *   recentPairs    the free comparison's IN_WINDOW cases: how many pairs TYPED's calls show and how many SEMANTIC's. What the
 *                  pre-check reads before anything is paid, and the verdict's RECENT KEPT.
 *   thirdStop      whether a paid run may start at all: the pre-check, over the committed similarities.
 *   thirdReport    the paid answers and the free comparison, judged; with a person's labels when there are any.
 *   thirdSummary   the same in words.
 */
import type { SelectionCase } from './cases';
import { runArm } from './arms';
import { cleanReport, differingCases, labelErrandPair, type CleanReport } from './clean-false-alarms';
import { gradeDetection, pairedDetection, type ArmDetection, type ArmPair, type DetectionRecord, type DetectionSpend } from './detection';
import { pairedComparison, pairText } from './paired';
import { assertScoresUsable, runSemanticArm, type ScoreSet, type SemanticScores } from './semantic';
import { notesKey, plantedFlags, thirdLabelRows, type ThirdLabel, type ThirdLabels } from './third-labels';
import { leastCompared, thirdPreCheck, thirdVerdict, type ConditionState, type RecentPairs, type ThirdVerdict, type TwoReadings } from './third-rule';

export function recentPairs(cases: readonly SelectionCase[], scores: SemanticScores, set: ScoreSet = 'THIRD'): RecentPairs {
    const recent = cases.filter((c) => c.family === 'IN_WINDOW');
    for (const c of recent) assertScoresUsable(c, scores);
    const shown = (r: { readonly byFamily: Readonly<Record<string, { recovered: number }>> }) => r.byFamily.IN_WINDOW?.recovered ?? 0;
    return { cases: recent.length, typed: shown(runArm('TYPED', recent)), semantic: shown(runSemanticArm(recent, scores, set)) };
}

export interface ThirdStop {
    readonly recent: RecentPairs;
    /** Paid cases whose two calls hold different facts, of `paid`. */
    readonly differing: number;
    readonly paid: number;
    /** Why nothing may be paid; empty: the run may be made. */
    readonly reasons: readonly string[];
}

/** `cases`: the whole set, for its recent pairs; `sample`: what would be paid for. */
export function thirdStop(cases: readonly SelectionCase[], sample: readonly SelectionCase[], pair: ArmPair & { readonly scores: SemanticScores }): ThirdStop {
    const recent = recentPairs(cases, pair.scores);
    const differing = differingCases(sample, pair).length;
    return { recent, differing, paid: sample.length, reasons: thirdPreCheck(recent, differing, sample.length) };
}

/** What is said before paying, whichever way it goes. */
export function thirdStopLine({ recent, differing, paid, reasons }: ThirdStop): string {
    const found = `third holdout, before paying: of ${recent.cases} recent pairs TYPED shows ${recent.typed} and SEMANTIC ${recent.semantic}; the two arms' calls differ in ${differing} of the ${paid} paid cases`;
    return reasons.length === 0 ? `${found}. The paid run may be made` : `${found}. STOP, no answer of a model could lead to adoption (third-rule.ts): ${reasons.join('; ')}. Nothing is paid`;
}

export interface ThirdReport {
    readonly verdict: ThirdVerdict;
    readonly recent: RecentPairs;
    /** Expected pairs proposed, SEMANTIC (a) and TYPED (b), by text. */
    readonly detected: TwoReadings;
    /** Clear false alarms a case, SEMANTIC (a) and TYPED (b), labelled ones included. */
    readonly clear: TwoReadings;
    readonly clean: CleanReport;
    /** Flagged pairs with a planted fact: how many each arm raised, and each distinct one, in the sheet's order, never with its arm. */
    readonly planted: { readonly typed: number; readonly semantic: number; readonly pairs: ReadonlyArray<{ readonly notes: readonly [string, string]; readonly label: ThirdLabel | null }> };
    readonly arms: readonly ArmDetection[];
}

export function thirdReport(answers: DetectionRecord['answers'], sample: readonly SelectionCase[], pair: ArmPair, recent: RecentPairs, labels: ThirdLabels | null = null): ThirdReport {
    const arms = gradeDetection(answers, sample, pair);
    const [typed, semantic] = arms.map((a) => new Map(a.perCase.map((p) => [p.id, p.detected] as const)));
    const missing = sample.filter((c) => !typed.has(c.id) || !semantic.has(c.id));
    const lost = new Set(missing.map((c) => c.id));

    const expecting = sample.filter((c) => c.expect.length > 0);
    const detected: TwoReadings = {
        asRead: pairedDetection(answers, sample, 'byText', pair).detected,
        // An unanswered case: found by TYPED, missed by SEMANTIC.
        atWorst: pairedComparison(expecting.map((c) => ({ cluster: pairText(c), a: lost.has(c.id) ? 0 : semantic.get(c.id)!, b: lost.has(c.id) ? c.expect.length : typed.get(c.id)!, of: c.expect.length }))),
        missing: missing.filter((c) => c.expect.length > 0).length,
        missingNeeded: missing.filter((c) => c.family === 'IN_WINDOW').length,
    };

    const flags = plantedFlags(answers, sample, pair);
    const rows = thirdLabelRows(flags);
    if (labels && rows.some((r) => !labels.has(r.key))) throw new Error('THIRD_LABELS_INCOMPLETE: a flagged pair has no label');
    const clean = cleanReport(answers, sample, pair, leastCompared(sample.length), (p) => {
        const { label } = labelErrandPair(p.a, p.b);
        return label === 'COMPATIBLE' || (label === 'HAND' && labels?.get(notesKey(p)) === 'not');
    });
    const clear: TwoReadings = {
        asRead: clean.clear,
        // An unanswered case: one more flag for SEMANTIC, none for TYPED.
        atWorst: pairedComparison([...clean.perCase.map(({ id, a, b }) => ({ cluster: id, a, b, of: 1 })), ...missing.map((c) => ({ cluster: c.id, a: 1, b: 0, of: 1 }))]),
        missing: missing.length,
        missingNeeded: missing.filter((c) => c.family === 'CLEAN').length,
    };
    const raised = (arm: ArmDetection['arm']) => flags.filter((p) => p.arm === arm).length;
    const planted = { typed: raised(pair.arms[0]), semantic: raised(pair.arms[1]) };
    const verdict = thirdVerdict({ detected, clear, paid: sample.length, planted: { ...planted, labelled: labels !== null }, recent });
    return { verdict, recent, detected, clear, clean, planted: { ...planted, pairs: rows.map((r) => ({ notes: r.notes, label: labels?.get(r.key) ?? null })) }, arms };
}

const STATES: Readonly<Record<ConditionState, string>> = { HOLDS: 'holds', DOES_NOT_HOLD: 'does not hold', NOT_SETTLED: 'not settled', LABELS_NEEDED: 'waits for labels' };
const VERDICTS: Readonly<Record<ThirdVerdict['verdict'], string>> = {
    ADOPT: 'ADOPT, all three conditions hold',
    WITHHELD: 'WITHHELD, not adopted until a person has labelled the pairs with a planted fact (npm run continuity:labels -- third-make)',
    NOT: 'NOT adopted, not all three conditions hold',
};

/** The report in words. `model`: whether a model made the record; the reference checker's answers are no verdict. */
export function thirdSummary(r: ThirdReport, model: boolean, spend: DetectionSpend | null): string {
    const reading = (c: TwoReadings['asRead']) => (c.difference === null || c.interval === null ? 'not assessed' : `${c.difference.toFixed(2)}, 95% interval ${c.interval[0].toFixed(2)} to ${c.interval[1].toFixed(2)}, over ${c.cases} cases`);
    const both = (t: TwoReadings) => `SEMANTIC minus TYPED ${reading(t.asRead)}${t.missing > 0 ? `; ${t.missing} cases NOT answered in both, and with each counted against SEMANTIC ${reading(t.atWorst)}` : ''}`;
    const arms = r.arms.map((a) => `${a.arm}: ${a.calls} calls answered${a.failed > 0 ? `, ${a.failed} NOT` : ''}, ${a.shown}/${a.expected} pairs shown, ${a.detected} found (older ${a.byFamily.POSITIVE.detected}/${a.byFamily.POSITIVE.shown}, recent ${a.byFamily.IN_WINDOW.detected}/${a.byFamily.IN_WINDOW.shown})`);
    const { typed, semantic, pairs } = r.planted;
    return [
        `${r.arms.some((a) => a.failed > 0) ? 'INCOMPLETE, some calls gave no answer: ' : ''}sample THIRD: ${model ? VERDICTS[r.verdict.verdict] : 'NO VERDICT, no model was asked'}`,
        `more contradictions found: ${STATES[r.verdict.moreFound]} (${both(r.detected)}; found by SEMANTIC alone ${r.detected.asRead.onlyA}, by TYPED alone ${r.detected.asRead.onlyB})`,
        `at most 1 more recent pair lost in 30: ${STATES[r.verdict.recentKept]} (shown of ${r.recent.cases} in the free comparison: TYPED ${r.recent.typed}, SEMANTIC ${r.recent.semantic})`,
        `no more false alarms: ${STATES[r.verdict.noMoreFalse]} (${both(r.clear)}; clear false alarms ${r.clean.arms.map((a) => `${a.arm} ${a.clear} in ${a.clearCases} cases`).join(', ')}; two arguable errands ${r.clean.arms.map((a) => `${a.arm} ${a.arguable}`).join(', ')}; flagged with a planted fact: TYPED ${typed}, SEMANTIC ${semantic}, ${pairs.length === 0 ? 'none to label' : pairs[0].label === null ? 'not labelled' : `labelled ${(['contradiction', 'not', 'arguable'] as const).map((l) => `${l} ${pairs.filter((p) => p.label === l).length}`).join(', ')}`})`,
        ...arms,
        `the run: ${spend ? `${spend.tokensUsed} tokens, $${(spend.costMicroUsd / 1_000_000).toFixed(4)} in ${spend.calls} calls` : 'its spend not recorded'}`,
        ...(pairs.length > 0 ? [`the ${pairs.length} different pairs with a planted fact, whoever raised them:${pairs.map((p) => `\n  ${p.notes[0]} / ${p.notes[1]}${p.label ? ` [${p.label}]` : ''}`).join('')}`] : []),
    ].join('; ');
}
