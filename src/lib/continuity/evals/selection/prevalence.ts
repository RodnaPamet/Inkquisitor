/**
 * HOW OFTEN THE CUT MATTERS (reasoning roadmap I0, review finding C1). Pure.
 *
 * The POSITIVE cases are built so newest-first cannot show the pair; a count recovered on them says nothing about how
 * often a real book is in that position. This module states it for MODELLED book shapes: a book of `totalFacts` live
 * facts spread over `subjects` subjects with a Zipf distribution of exponent `zipf` (a few main characters hold most
 * of the facts). There is no production data to fit (the product has no measured books); the shapes are assumptions,
 * stated as such, and the figures are a function of them — read them as "if a book looks like this".
 *
 * Figures per shape, all counted:
 *   oversizedSubjects   subjects holding more facts than one deep call carries (`CONTINUITY_FACTS_PER_CALL_MAX`);
 *   factsOutsideWindow  facts of those subjects no call is shown in a pass (newest-first keeps the newest 100);
 *   readCutFacts        facts the 4,000-fact read does not return at all;
 *   ruleHiddenFacts     facts read but outside the rule sweep's 400-fact group (never compared by a rule).
 */
import { CONTINUITY_FACTS_PER_CALL_MAX, CONTINUITY_FACTS_READ_MAX } from '../../vocabulary';
import { RULE_GROUP_MAX } from './pipeline';

export interface BookShape {
    readonly totalFacts: number;
    readonly subjects: number;
    readonly zipf: number;
}

export interface ShapePrevalence extends BookShape {
    readonly largestSubject: number;
    readonly oversizedSubjects: number;
    readonly factsOutsideWindow: number;
    readonly readCutFacts: number;
    readonly ruleHiddenFacts: number;
}

/** Each subject's fact count, largest first, summing to `totalFacts` (largest remainder rounding). */
export function subjectSizes(shape: BookShape): number[] {
    const w = Array.from({ length: shape.subjects }, (_, i) => 1 / Math.pow(i + 1, shape.zipf));
    const sum = w.reduce((a, b) => a + b, 0);
    const exact = w.map((x) => (x / sum) * shape.totalFacts);
    const sizes = exact.map(Math.floor);
    let left = shape.totalFacts - sizes.reduce((a, b) => a + b, 0);
    const order = exact.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    for (const [, i] of order) {
        if (left === 0) break;
        sizes[i]++;
        left--;
    }
    return sizes;
}

export function shapePrevalence(shape: BookShape): ShapePrevalence {
    const sizes = subjectSizes(shape);
    // The read keeps subjects in id order, which is unrelated to size: model it as reading `readMax` facts of the
    // total, the rest lost. The window and the rule group apply to what is read, approximated over full sizes.
    let oversized = 0;
    let outside = 0;
    let hidden = 0;
    for (const n of sizes) {
        if (n > CONTINUITY_FACTS_PER_CALL_MAX) {
            oversized++;
            outside += n - CONTINUITY_FACTS_PER_CALL_MAX;
        }
        if (n > RULE_GROUP_MAX) hidden += n - RULE_GROUP_MAX;
    }
    return { ...shape, largestSubject: sizes[0] ?? 0, oversizedSubjects: oversized, factsOutsideWindow: outside, readCutFacts: Math.max(0, shape.totalFacts - CONTINUITY_FACTS_READ_MAX), ruleHiddenFacts: hidden };
}

/** The shapes the report states: 500 to 10,000 facts (the load test's sizes), twenty facts a subject on average. */
export const REPORTED_SHAPES: readonly BookShape[] = [500, 2_000, 4_000, 10_000].flatMap((totalFacts) =>
    [1.0, 0.8].map((zipf) => ({ totalFacts, subjects: Math.max(25, Math.round(totalFacts / 20)), zipf })),
);
