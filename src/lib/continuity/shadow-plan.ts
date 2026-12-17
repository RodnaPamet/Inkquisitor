/**
 * THE TYPED SELECTOR IN SHADOW (reasoning roadmap I3). Pure.
 *
 * When `CONTINUITY_SELECTOR_SHADOW` is on, the nightly continuity check plans each night TWICE over the same subjects:
 * the live plan, which alone feeds model calls, charges and the cursor, and a shadow plan whose oversized subjects
 * are chosen by `selectHistory` (`history-select.ts`) instead of newest-first. This module makes the shadow plan and
 * compares it with the live one, in COUNTS only — no id, statement or name leaves it, because the result is stored in
 * the run's metrics:
 *
 *   subjectsAffected    subjects whose facts differ between the two plans' calls;
 *   witnessPairsShown   witness pairs the shadow calls hold together that no live call does;
 *   factsDisplaced      facts a live call shows that no shadow call does (the price of the selection).
 *
 * Nothing is sent: the shadow plan is computed and discarded.
 */
import { selectHistory, type SelectableFact, type WitnessPair } from './history-select';
import { planNight, type NightPlan, type PlannedFact } from './night-plan';
import type { StoryClock } from './story-clock';

export interface ShadowComparison {
    readonly subjectsAffected: number;
    readonly witnessPairsShown: number;
    readonly factsDisplaced: number;
}

export function compareShadowPlan<F extends PlannedFact>(input: {
    readonly live: NightPlan<F>;
    readonly subjects: ReadonlyArray<{ readonly key: string; readonly facts: readonly F[] }>;
    readonly cursor: string | null;
    readonly maxCalls: number;
    readonly maxFacts: number;
    readonly minFacts: number;
    readonly budget: number;
    readonly worst: (facts: readonly F[]) => number;
    /** Facts that arrived after this are the pass's new facts (the pass's `coveredThrough`). */
    readonly changedSince: number;
    /** How a planned fact reads as a selectable one (its predicate, statement and story time). */
    readonly selectable: (fact: F) => SelectableFact;
    readonly clock?: StoryClock;
}): ShadowComparison {
    const pairs: WitnessPair[] = [];
    const shadow = planNight<F>({
        subjects: input.subjects,
        cursor: input.cursor,
        maxCalls: input.maxCalls,
        maxFacts: input.maxFacts,
        minFacts: input.minFacts,
        budget: input.budget,
        worst: input.worst,
        selectOversized: (facts, maxFacts) => {
            const byId = new Map(facts.map((f) => [f.id, f] as const));
            const chosen = selectHistory({ facts: facts.map(input.selectable), maxFacts, changedSince: input.changedSince, clock: input.clock });
            pairs.push(...chosen.pairs);
            return chosen.facts.map((f) => byId.get(f.id)!);
        },
    });
    const liveCalls = input.live.calls.map((c) => new Set(c.facts.map((f) => f.id)));
    const shadowShown = new Set(shadow.calls.flatMap((c) => c.facts.map((f) => f.id)));
    const liveShown = new Set(liveCalls.flatMap((c) => [...c]));
    const shadowCalls = shadow.calls.map((c) => new Set(c.facts.map((f) => f.id)));
    const together = (calls: ReadonlyArray<Set<string>>, a: string, b: string) => calls.some((c) => c.has(a) && c.has(b));
    let affected = 0;
    for (const s of input.subjects) {
        const ids = s.facts.map((f) => f.id);
        if (ids.some((id) => liveShown.has(id) !== shadowShown.has(id))) affected++;
    }
    return {
        subjectsAffected: affected,
        witnessPairsShown: pairs.filter((p) => together(shadowCalls, p.newId, p.oldId) && !together(liveCalls, p.newId, p.oldId)).length,
        factsDisplaced: [...liveShown].filter((id) => !shadowShown.has(id)).length,
    };
}
