/**
 * WHERE A STEP'S BEAT GOES (Phase 8.4; D25, D55): the slot a story plan defines for one step, among the beats that
 * realize its other steps. Its own module, importing nothing, so the interviews' STEP session (8.4b) reads the very rule
 * the proposals use without reaching the vocabulary's words (`tests/guards/catalogue-text-off-author-path.test.ts`).
 * `proposals.ts` re-exports it. Pure and client-safe.
 */

/** What the slot reads of a step: its key, its place in the plan's order, and the beat realizing it. */
export interface PlanStepForSlot {
    readonly key: string;
    readonly rank: number;
    readonly beatId: string | null;
    readonly skipped: boolean;
}

/** A placed beat the plan's steps name: its D25 rank and its act (a choice value, or none). */
export interface PlacedBeat {
    readonly id: string;
    readonly orderRank: string | null;
    readonly act: string | null;
}

export interface PlanSlot {
    /** The beat a new beat goes after, or null (the start of the order, or no realized step before it). */
    readonly after: string | null;
    /** The beat it goes before, or null. */
    readonly before: string | null;
    /** The act it starts with: the act of the beat before, else of the beat after; null when neither has one. */
    readonly act: string | null;
}

/**
 * Where a beat for `stepKey` goes among the beats realizing the plan's other steps (D25): after the beat of the nearest
 * step before it (by the plan's order, `rank`) that a PLACED beat realizes, before the beat of the nearest after it. A
 * pair that the story order holds the other way round is not a slot: the beat goes after the earlier one only.
 */
export function resolvePlanSlot(plan: { readonly steps: readonly PlanStepForSlot[] }, beats: ReadonlyMap<string, PlacedBeat>, stepKey: string, compare: (a: string, b: string) => number): PlanSlot {
    const steps = [...plan.steps].sort((a, b) => a.rank - b.rank);
    const at = steps.findIndex((s) => s.key === stepKey);
    const placed = (s: PlanStepForSlot) => (s.beatId && !s.skipped ? beats.get(s.beatId) : undefined);
    let prev: PlacedBeat | undefined;
    for (let i = at - 1; i >= 0 && !prev; i--) {
        const b = placed(steps[i]);
        if (b && b.orderRank !== null) prev = b;
    }
    let next: PlacedBeat | undefined;
    for (let i = at + 1; i < steps.length && !next; i++) {
        const b = placed(steps[i]);
        if (b && b.orderRank !== null) next = b;
    }
    if (prev && next && compare(prev.orderRank!, next.orderRank!) >= 0) next = undefined;
    return { after: prev?.id ?? null, before: next?.id ?? null, act: prev?.act ?? next?.act ?? null };
}
