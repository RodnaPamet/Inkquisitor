/**
 * DOES THE MONEY ADD UP: the words of the economy (12.7, D74). Client-safe: codes, bounds and what the page is handed.
 *
 * ONE STEP IS ONE ROUND of the core loop. Many runs are played by plain code, each from a seed of its own, and what is
 * said is what those runs showed, never an average and never that the game is well. Nothing is stored.
 */
import type { EntryRef, StructureCheckState } from '../structure/vocabulary';

export const ECONOMY_FINDINGS = [
    /** A resource is taken, and nothing gives it: the player only ever has what they begin with. */
    'NO_SOURCE',
    /** A resource is given round after round, and nothing takes it or limits it. */
    'NO_DRAIN',
    /** A mechanic of the round that could be paid for in no run. */
    'NEVER_RUNS',
    /** A price that no run could pay. */
    'PRICE_NEVER_PAID',
    /** A resource that is full while more is given, in more than half the runs. */
    'HITS_CAP',
] as const;
export type EconomyFindingId = (typeof ECONOMY_FINDINGS)[number];

/** The links that give or take an amount of a resource. Each may hold `amount`; an `earned_from` may hold `chance` too. */
export const ECONOMY_FLOW_TYPES = ['produces', 'consumes', 'pays_out', 'converts_to', 'pays_for', 'earned_from'] as const;
export type EconomyFlowType = (typeof ECONOMY_FLOW_TYPES)[number];

export type { EntryRef, StructureCheckState };
