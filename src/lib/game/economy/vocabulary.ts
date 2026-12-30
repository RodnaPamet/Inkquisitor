/**
 * DOES THE MONEY ADD UP: the words of the economy (12.7, D74). Client-safe: codes, bounds and what the page is handed.
 *
 * ONE STEP IS ONE ROUND of the core loop. Many runs are played by plain code, each from a seed of its own, and what is
 * said is what those runs showed: a run that was played, never an average, and never that the game is well. Nothing is
 * stored.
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

/**
 * The findings that are said of what is written; every other one is said of the runs, and of what they take for granted.
 * NO_DRAIN is of the runs: that nothing takes it and nothing limits it is written, but that it goes on coming is what the
 * rounds showed, and another number of times a round may show otherwise.
 */
export const ECONOMY_WRITTEN_FINDINGS: readonly EconomyFindingId[] = ['NO_SOURCE'];

/** The links that give or take an amount of a resource. Each may hold `amount`; an `earned_from` may hold `chance` too. */
export const ECONOMY_FLOW_TYPES = ['produces', 'consumes', 'pays_out', 'converts_to', 'pays_for', 'earned_from'] as const;
export type EconomyFlowType = (typeof ECONOMY_FLOW_TYPES)[number];

/** The runs, from the seeds 1 to this, and the rounds each is played for. */
export const ECONOMY_RUNS = 200;
export const ECONOMY_STEPS = 300;
/**
 * The steps all the runs together may take (one step is one amount looked at for one run, one throw of a chance, or one
 * stop at a loop or a mechanic). It is about a hundred and sixty amounts a round over every run and round; past it every run is played for the same, fewer
 * rounds, and the page says after how many it stopped.
 */
export const ECONOMY_WORK_MAX = 10_000_000;
/** The steps taken before the event loop is given back. */
export const ECONOMY_YIELD_EVERY = 50_000;
/** How many times a round a thing that is won, met or finished pays: what the page begins with, and the most the box takes. */
export const ECONOMY_TIMES_DEFAULT = 1;
export const ECONOMY_TIMES_MAX = 20;
/** The points a curve is drawn through, the first round's start aside. */
export const ECONOMY_POINTS_MAX = 30;
/** The resources, the rewards by chance and the findings of one kind the page is given; the rest is counted. */
export const ECONOMY_SHOWN_MAX = 50;
/** The entries and links of one list beside a finding, or of what was left out. */
export const ECONOMY_LIST_MAX = 12;
/** The numbers of tries the chance of a reward is worked out for. */
export const ECONOMY_TRIES = [1, 5, 10, 20, 50, 100] as const;

/** Why the rounds were not played, or a check was not made, or not over everything. */
export const ECONOMY_REASONS = [
    /** The game is larger than what is read at once: the link not read may be the very source. */
    'CUT',
    /** No link gives or takes a resource. */
    'NO_FLOWS',
    /** Links give and take, and not one says how many. */
    'NO_NUMBERS',
    /** No core loop is written, so there is no round to count in. */
    'NO_LOOP',
    /** The game holds nothing this check is about. */
    'NOTHING',
    /** Some of what this check is about hangs on an amount that is not written, or on a mechanic no core loop runs through. */
    'NUMBERS_MISSING',
    /** The runs were stopped before their last round. */
    'STOPPED',
] as const;
export type EconomyReason = (typeof ECONOMY_REASONS)[number];

/**
 * What can be said of a resource:
 *   COUNTED       every amount that gives or takes it is written, and the rounds play them all
 *   PARTLY        the rounds play some; what is not written, or hangs on it, is left out of its figures
 *   NOT_ASSESSED  the rounds play none: no amount is written (`NO_NUMBERS`), or only a mechanic no core loop runs through
 *                 gives or takes it (`NOT_IN_A_ROUND`)
 */
export type ResourceState = 'COUNTED' | 'PARTLY' | 'NOT_ASSESSED';
export type ResourceReason = 'NO_NUMBERS' | 'NOT_IN_A_ROUND';

export interface EconomyCheckView {
    id: EconomyFindingId;
    state: StructureCheckState;
    reason: EconomyReason | null;
    /** How many resources, mechanics or prices it was made over. */
    over: number;
    found: number;
}

export interface CutList<T> {
    shown: T[];
    leftOut: number;
}

export interface EconomyFindingView {
    finding: EconomyFindingId;
    /** The resource, the mechanic, or what the price is for. */
    entry: EntryRef;
    /**
     * NO_SOURCE: what takes it. NO_DRAIN: what gives it. NEVER_RUNS: what there was never enough of. PRICE_NEVER_PAID: the
     * resource it is priced in. HITS_CAP: none.
     */
    others: CutList<EntryRef>;
    /** NO_SOURCE: what the player begins with, null when no start amount is written. PRICE_NEVER_PAID: the price, and the most any run held. HITS_CAP: the cap, and in how many runs. */
    figures: { start?: number | null; price?: number; most?: number; cap?: number; runs?: number } | null;
}

/** After a round: what one run in twenty is at or under, the middle run, and what one in twenty is at or over. */
export interface EconomyPoint {
    round: number;
    low: number;
    middle: number;
    high: number;
}

export interface EconomyResourceView {
    entry: EntryRef;
    state: ResourceState;
    reason: ResourceReason | null;
    /** What the player begins with; null when it is not written, and then the runs begin with none. */
    start: number | null;
    cap: number | null;
    /** From round 0, the start, to the last round played; empty when it was not assessed. */
    points: EconomyPoint[];
}

/** A reward by chance: the exact chance, in tenths of a percent rounded down, of having had it at least once. */
export interface EconomyDropView {
    thing: EntryRef;
    from: EntryRef;
    chance: number;
    within: { tries: number; chance: number }[];
}

export interface FlowRef {
    type: EconomyFlowType;
    from: EntryRef;
    to: EntryRef;
}

export interface EconomyView {
    /** Whether the rounds were played; `reason` says why they were not, or that they stopped early. */
    state: StructureCheckState;
    reason: EconomyReason | null;
    /** How many times a round a thing that is won, met or finished was taken to pay. */
    times: number;
    runs: number;
    /** The rounds played, and how many there were to be. */
    rounds: number;
    roundsAsked: number;
    checks: EconomyCheckView[];
    findings: EconomyFindingView[];
    resources: CutList<EconomyResourceView>;
    drops: CutList<EconomyDropView>;
    /** What the rounds do not play: links with no amount, and mechanics no core loop runs through. */
    noAmount: CutList<FlowRef>;
    notInARound: CutList<EntryRef>;
    /** Rewards whose chance is not written: they were taken to pay each time. */
    chanceNotSaid: number;
    /** Resources the rounds play whose start amount is not written: they were taken to begin with none. */
    startNotSaid: number;
}
