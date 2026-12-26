/**
 * MANY NEW FACTS ON ONE SUBJECT (2026-12-24). Pure.
 *
 * Every case of the frozen benchmark (`cases.ts`) gives its target exactly ONE new fact, so the benchmark could not see
 * a selector that loses new facts: the one that went live on 2026-12-18 filled a call with the first new facts'
 * witnesses and never placed the rest (an import, a confirmed source or an interview evening gives a main character
 * dozens at once). This measures that, over the same frozen cases: the pass is moved back so the target has `k` new
 * facts (its newest `k`; the case's facts, and so the frozen digest, are untouched), and the pass is replayed.
 *
 *   new facts sent   the target's new facts any call shows, of those it has (a target of fewer than `k` facts: all)
 *   pairs            the case's seeded pairs shown together (its trigger stays the newest fact; where `k` reaches the
 *                    whole target, the pair's older fact is new too, and only a new fact beside a new one shows it)
 *
 * Counted, never timed. A report over synthetic cases whose filler shares a small vocabulary, so a fact finds more
 * witnesses here than in most prose; the figures compare plans, they do not predict a book.
 */
import { ARM_SELECTORS, type ArmName } from './arms';
import type { SelectionCase } from './cases';
import { replayPass, selectionWorstCase } from './pipeline';

/** New facts on the target: one (the frozen benchmark), inside the new facts' share of a call, past it, and past the call. */
export const MANY_NEW_COUNTS: readonly number[] = [1, 10, 30, 60, 150];

/** The case with its target's newest `k` facts new to the pass (every one of them, when it holds no more). */
export function withNewFacts(c: SelectionCase, k: number): SelectionCase {
    const arrivals = c.facts.filter((f) => f.subjectId === c.target).map((f) => f.arrivedAt).sort((a, b) => b - a);
    return { ...c, coveredThrough: k < arrivals.length ? arrivals[k] : Number.NEGATIVE_INFINITY };
}

/** The case under a per-call budget its target's full call is over and half of it is not (one halving). */
export function withOneHalving(c: SelectionCase, maxFacts: number): SelectionCase {
    const costs = c.facts.filter((f) => f.subjectId === c.target).map((fact) => selectionWorstCase([{ fact }])).sort((a, b) => a - b);
    // The dearest half a call: any call of that many facts fits, and one of `maxFacts` facts never does.
    const half = costs.slice(-Math.floor(maxFacts / 2)).reduce((a, b) => a + b, 0);
    if (costs.slice(0, maxFacts).reduce((a, b) => a + b, 0) <= half) throw new Error(`MANY_NEW_BUDGET: case ${c.id}`);
    return { ...c, budget: half };
}

export interface ManyNewRow {
    readonly arm: ArmName;
    /** New facts given to each target. */
    readonly k: number;
    readonly newFacts: number;
    readonly newFactsSent: number;
    /** Cases whose target lost at least one new fact. */
    readonly casesLosing: number;
    readonly pairs: number;
    readonly pairsShown: number;
}

export function manyNewRow(arm: ArmName, k: number, cases: readonly SelectionCase[]): ManyNewRow {
    const sel = ARM_SELECTORS[arm];
    let newFacts = 0;
    let newFactsSent = 0;
    let casesLosing = 0;
    let pairs = 0;
    let pairsShown = 0;
    for (const base of cases) {
        const c = withNewFacts(base, k);
        const { calls } = replayPass(c, sel ? { selectOversized: sel } : {});
        const shown = new Set(calls.flat());
        const fresh = c.facts.filter((f) => f.subjectId === c.target && f.arrivedAt > c.coveredThrough);
        const sent = fresh.filter((f) => shown.has(f.id)).length;
        newFacts += fresh.length;
        newFactsSent += sent;
        if (sent < fresh.length) casesLosing++;
        pairs += c.expect.length;
        pairsShown += c.expect.filter((p) => calls.some((ids) => ids.includes(p.a) && ids.includes(p.b))).length;
    }
    return { arm, k, newFacts, newFactsSent, casesLosing, pairs, pairsShown };
}
