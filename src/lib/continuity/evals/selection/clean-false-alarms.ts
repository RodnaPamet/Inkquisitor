/**
 * DOES THE TYPED SELECTOR RAISE MORE FALSE FLAGS? (reasoning roadmap, the plan's "no more false flags on 60 clean cases".)
 * Pure. FIXED BEFORE THE RUN: the rubric, the statistic and what each outcome means were written and committed before any
 * model was asked about the CLEAN60 sample. Changing one of them after a run is a new question, and needs a new run.
 *
 * THE CASES (`cleanDetectionSample`). Each is one entry of errands and nothing else. No case expects a pair, and any two
 * errands can both be true, so a pair the model proposes is a clear false alarm, with one exception, counted apart:
 *
 *   ARGUABLE   both errands name the same person, town and goods, and one reads as if the other had not happened: hoping
 *              somebody will make a thing one already has from them (HOPES_FOR_WHAT_IT_HAS), or asking a price one
 *              remembers (ASKS_WHAT_IT_KNOWS). Nothing in the generator is REAL: no errand denies another.
 *
 * WHAT IS COMPARED. Case by case, the number of clear false alarms in TYPED's call less the number in NEWEST_FIRST's, over
 * the cases whose two calls hold different FACTS and were both answered. A case that sends the same facts cannot show a
 * difference between the arms, only the model's own from one asking to the next, so it is left out and counted.
 * The interval is `pairedComparison`'s: 95%, over cases. It holds the choice of cases, not the model's variation.
 *
 *   INCONCLUSIVE  fewer than `CLEAN_MIN_COMPARED` cases compared, whatever they show
 *   FAIL          the whole interval is above zero: TYPED raises more
 *   PASS          the interval does not go above zero: no sign that TYPED raises more. Both arms raising none is a PASS
 *   INCONCLUSIVE  otherwise: the interval goes from zero or below to above it
 *
 * With 59 cases, flags in TYPED alone decide it from the fourth case on (three leave it open), and one case is enough to
 * withhold a PASS. When an arm raised none, the interval is blind to what the sample did not contain, so each arm's share
 * of cases with a clear false alarm is given with its highest likely value (`highestShare`; none in 59 is up to 5%).
 *
 * WHAT IT CANNOT SAY. A model that never answers anything but "none" passes. This run holds no contradiction to find;
 * whether the check finds one is the other samples' question. And errands are easier to tell apart than a real entry.
 */
import { answerOf, cleanDetectionSample, SHIPPED_PAIR, targetCall, type ArmPair, type DetectionArm, type DetectionRecord } from './detection';
import type { SelectionCase, SelectionFact } from './cases';
import { unexpectedPairs, type PairLabel, type UnexpectedPair } from './false-alarms';
import { errandOf, type ErrandKind } from './fresh-cases';
import { pairedComparison, type PairedComparison } from './paired';
import { thirdErrandOf } from './third-cases';

/** Fewer compared cases than this (of the 59 that can be) decide nothing. */
export const CLEAN_MIN_COMPARED = 50;

const either = (a: ErrandKind, b: ErrandKind, x: ErrandKind, y: readonly ErrandKind[]): boolean => (a === x && y.includes(b)) || (b === x && y.includes(a));

/** An errand of either holdout that has them; the two sets share no wording, so no statement is both. */
const readErrand = (statement: string) => errandOf(statement) ?? thirdErrandOf(statement);

/** The rubric. HAND: a statement that is not an errand, which this sample does not hold. */
export function labelErrandPair(a: SelectionFact, b: SelectionFact): PairLabel {
    if (a.subjectId !== b.subjectId) return { label: 'COMPATIBLE', rule: 'DIFFERENT_SUBJECTS' };
    const x = readErrand(a.statement);
    const y = readErrand(b.statement);
    if (!x || !y) return { label: 'HAND', rule: 'NOT_AN_ERRAND' };
    if (x.goods !== null && x.goods === y.goods && x.person === y.person && x.town === y.town) {
        if (either(x.kind, y.kind, 'HOPES_FOR', ['OWNS', 'BOUGHT'])) return { label: 'ARGUABLE', rule: 'HOPES_FOR_WHAT_IT_HAS' };
        if (either(x.kind, y.kind, 'ASKED_PRICE', ['KNOWS_PRICE'])) return { label: 'ARGUABLE', rule: 'ASKS_WHAT_IT_KNOWS' };
    }
    return { label: 'COMPATIBLE', rule: 'TWO_ERRANDS' };
}

/** The pairs of a call that a reader could fairly question: what "clean" does not rule out. */
export function questionablePairs(call: readonly SelectionFact[]): Array<{ readonly a: SelectionFact; readonly b: SelectionFact; readonly label: PairLabel }> {
    return call.flatMap((a, i) => call.slice(i + 1).map((b) => ({ a, b, label: labelErrandPair(a, b) }))).filter((p) => p.label.label !== 'COMPATIBLE');
}

/** How many facts the second arm's call holds that the first's does not. Zero: the case cannot tell the arms apart. */
function factsBetween(c: SelectionCase, pair: ArmPair): number {
    const first = new Set(targetCall(c, pair.arms[0], pair.scores)?.map((f) => f.id));
    return targetCall(c, pair.arms[1], pair.scores)?.filter((f) => !first.has(f.id)).length ?? 0;
}

/** The cases that can tell the two arms apart. */
export const differingCases = (sample: readonly SelectionCase[], pair: ArmPair): SelectionCase[] => sample.filter((c) => factsBetween(c, pair) > 0);

/** The same for this sample's two arms. */
export const factsApart = (c: SelectionCase): number => factsBetween(c, SHIPPED_PAIR);

/** The highest share still likely after `found` of `cases` (one-sided 95%, exact): what "none found" does not exclude. */
export function highestShare(found: number, cases: number): number {
    if (cases === 0 || found >= cases) return 1;
    const atMostFound = (p: number): number => {
        let term = (1 - p) ** cases;
        let sum = term;
        for (let i = 1; i <= found; i++) sum += term *= ((cases - i + 1) / i) * (p / (1 - p));
        return sum;
    };
    let [low, high] = [0, 1];
    for (let i = 0; i < 60; i++) {
        const mid = (low + high) / 2;
        if (atMostFound(mid) > 0.05) low = mid;
        else high = mid;
    }
    return high;
}

export interface CleanArm {
    readonly arm: DetectionArm;
    readonly answered: number;
    readonly failed: number;
    /** Clear false alarms, the cases they are in, and the share of answered cases that could still have one. */
    readonly clear: number;
    readonly clearCases: number;
    readonly highestShare: number;
    /** Proposed pairs a reader could fairly question, of the ones the answered calls held. */
    readonly arguable: number;
    readonly arguableHeld: number;
}

export type CleanVerdict = 'PASS' | 'FAIL' | 'INCONCLUSIVE';

export interface CleanReport {
    readonly cases: number;
    /** Cases whose two calls hold different facts, and those of them both arms answered. */
    readonly differing: number;
    readonly compared: number;
    readonly arms: readonly CleanArm[];
    /** The second arm (a) less the first (b), TYPED less NEWEST_FIRST here: clear false alarms a case. */
    readonly clear: PairedComparison;
    /** What it is made of: each compared case's clear false alarms, the second arm's (a) and the first's (b). */
    readonly perCase: ReadonlyArray<{ readonly id: string; readonly a: number; readonly b: number }>;
    readonly verdict: CleanVerdict;
}

/** `least`: how many cases must be compared; this sample's fifty unless told (`third-rule.ts` keeps the same share of another). */
export function cleanVerdict(clear: PairedComparison, least: number = CLEAN_MIN_COMPARED): CleanVerdict {
    if (clear.cases < least || clear.interval === null) return 'INCONCLUSIVE';
    const [low, high] = clear.interval;
    if (low > 0) return 'FAIL';
    return high > 0 ? 'INCONCLUSIVE' : 'PASS';
}

/** `isClear`: what counts as a clear false alarm. Here two errands that can both be true; `third-report.ts` adds what a person labelled. */
export function cleanReport(answers: DetectionRecord['answers'], sample: readonly SelectionCase[] = cleanDetectionSample(), pair: ArmPair = SHIPPED_PAIR, least: number = CLEAN_MIN_COMPARED, isClear: (p: UnexpectedPair) => boolean = (p) => labelErrandPair(p.a, p.b).label === 'COMPATIBLE'): CleanReport {
    const proposed = unexpectedPairs(answers, sample, pair).map((p) => ({ ...p, clear: isClear(p), label: labelErrandPair(p.a, p.b).label }));
    const count = (arm: DetectionArm, caseId: string) => proposed.filter((p) => p.arm === arm && p.caseId === caseId && p.clear).length;
    const answered = (c: SelectionCase, arm: DetectionArm) => 'output' in answerOf(answers, c.id, arm);
    const differing = differingCases(sample, pair);
    const compared = differing.filter((c) => pair.arms.every((arm) => answered(c, arm)));
    const perCase = compared.map((c) => ({ id: c.id, a: count(pair.arms[1], c.id), b: count(pair.arms[0], c.id) }));
    const clear = pairedComparison(perCase.map(({ id, a, b }) => ({ cluster: id, a, b, of: 1 })));
    const arms = pair.arms.map((arm): CleanArm => {
        const cases = sample.filter((c) => answered(c, arm));
        const clearCases = cases.filter((c) => count(arm, c.id) > 0).length;
        return {
            arm,
            answered: cases.length,
            failed: sample.length - cases.length,
            clear: cases.reduce((n, c) => n + count(arm, c.id), 0),
            clearCases,
            highestShare: highestShare(clearCases, cases.length),
            arguable: proposed.filter((p) => p.arm === arm && p.label === 'ARGUABLE').length,
            arguableHeld: cases.reduce((n, c) => n + questionablePairs(targetCall(c, arm, pair.scores) ?? []).filter((p) => p.label.label === 'ARGUABLE').length, 0),
        };
    });
    return { cases: sample.length, differing: differing.length, compared: compared.length, arms, clear, perCase, verdict: cleanVerdict(clear, least) };
}
