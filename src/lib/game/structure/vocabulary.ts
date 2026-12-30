/**
 * DOES IT HANG TOGETHER: the words of the structure checks (12.7, D74). Client-safe: codes, bounds and nothing else.
 *
 * Every finding is worked out by plain code from the game's bible as it stands when the page is read. Nothing is stored,
 * nothing is guessed, and no sentence of the author's is read: only links, conditions, and three fields that say what an
 * entry is to the flow (`flow_role`, `start_amount`, `cap`).
 */

export const STRUCTURE_FINDINGS = [
    /** No start leads to the level. */
    'UNREACHABLE',
    /** The level is reached, has no way out and is not marked as an ending. */
    'DEAD_END',
    /** The level is reached, has a way out, and no ending can be reached from it. (A dead end is said once, as a dead end.) */
    'TRAP',
    /** What a way needs lies past the way that needs it. */
    'LOCKED_BEHIND_ITSELF',
    /** A quest waits for itself, through other quests or through what it pays out. */
    'QUEST_RING',
    /** A condition needs something that was deleted. */
    'BROKEN_CONDITION',
    /** Whether a way or a quest opens cannot be worked out from what is written. */
    'NOT_DECIDED',
    /** Nothing says where a thing comes from, or where an enemy or an encounter is met. */
    'SOURCE_NOT_SAID',
    /** A condition asks for an entry and no link says that entry opens this. */
    'CONDITION_WITHOUT_LINK',
    /** A condition asks for more of a resource than the player can hold. */
    'ABOVE_CAP',
    /** An item, an ability or an enemy that no link and no condition gives a use or a place. */
    'USED_NOWHERE',
    /** A resource is spent and nothing gives it. */
    'SPENT_NEVER_MADE',
    /** A resource is given and nothing spends it or asks for it. */
    'MADE_NEVER_SPENT',
] as const;
export type StructureFindingId = (typeof STRUCTURE_FINDINGS)[number];

/** The findings a walk that ignores every lock is certain of. Every other one is worded as what is written, or as possible. */
export const CERTAIN_FINDINGS: readonly StructureFindingId[] = ['UNREACHABLE', 'DEAD_END', 'TRAP'];

/** The kinds the checks read. A MECHANIC and a CORE_LOOP are read for what they give and take, and are never judged. */
export const STRUCTURE_KINDS = ['CORE_LOOP', 'MECHANIC', 'RESOURCE', 'ABILITY', 'ITEM', 'ENEMY', 'LEVEL', 'ENCOUNTER', 'QUEST'] as const;
export type StructureKind = (typeof STRUCTURE_KINDS)[number];

/** The link types the checks read: each gives an entry a use, a place, a source or a way. Every other link says nothing here. */
export const STRUCTURE_LINK_TYPES = [
    'leads_to',
    'opens',
    'opened_by',
    'holds',
    'found_in',
    'earned_from',
    'granted_by',
    'pays_for',
    'produces',
    'consumes',
    'pays_out',
    'converts_to',
    'appears_in',
    'requires',
    'uses',
    /** A round's: read for the economy alone, and no use, place, source or way to a check here. */
    'runs_through',
] as const;
export type StructureLinkType = (typeof STRUCTURE_LINK_TYPES)[number];

/** The levels, the other entries and the links read at most, each read one past to know of a cut. */
export const STRUCTURE_PLACES_MAX = 2_000;
export const STRUCTURE_THINGS_MAX = 10_000;
export const STRUCTURE_LINKS_MAX = 10_000;
/**
 * The steps the lock checks may take to tell the rings apart (one step is one link looked at). Finding what stays shut
 * takes one look at each link; naming each ring takes more in a game that is one great knot, and past this the page says
 * it stopped. They are taken while the request is answered, so there are only as many as keep a page quick: enough for
 * some hundreds of levels that all wait for each other. Naming what each way and quest rests on that has no source has as
 * many steps of its own, and past them says the same.
 */
export const STRUCTURE_LOCK_STEPS_MAX = 1_000_000;
/** The findings of one kind the page is given; the count says how many there are. */
export const STRUCTURE_SHOWN_MAX = 50;
/** The entries of one path or ring, and of one list beside a finding, the page is given; the rest is counted. */
export const STRUCTURE_TRAIL_MAX = 12;

/** Why a check was not made, or not made in full. */
export const STRUCTURE_REASONS = [
    /** No entry is linked to another in a way a check reads. */
    'NO_LINKS',
    /** The game holds nothing this check is about. */
    'NOTHING',
    /** No level is marked as a start. */
    'NO_START',
    /** No level is marked as an ending, so any stop may be one. */
    'NO_ENDING',
    /** Not everything was read: the game is larger than what is read at once, or a link ends at an entry of a kind this version does not know. */
    'CUT',
    /** The rings, or the things with no source that ways and quests rest on, are too tangled to follow within the steps allowed. */
    'STOPPED',
] as const;
export type StructureReason = (typeof STRUCTURE_REASONS)[number];

/** `RAN` in full; `PARTLY`, over what was read or until it stopped; `NOT_ASSESSED`, not at all. */
export type StructureCheckState = 'RAN' | 'PARTLY' | 'NOT_ASSESSED';

export interface StructureCheckView {
    id: StructureFindingId;
    state: StructureCheckState;
    reason: StructureReason | null;
    /** How many entries, ways, quests or conditions it was made over. */
    over: number;
    found: number;
}

/** Why one thing waits for the next one on a ring. */
export type RingLink = 'NEEDS' | 'REQUIRES' | 'FOUND_IN' | 'EARNED_FROM' | 'GRANTED_BY' | 'PAID_WITH' | 'MADE_FROM' | 'MET_IN' | 'REACHED_BY' | 'STARTS_IN';

export interface EntryRef {
    id: string;
    kind: StructureKind;
    name: string;
}
export interface WayRef {
    from: EntryRef;
    to: EntryRef;
}
/** One thing on a ring: an entry, or a way between two levels. */
export type RingNode = { entry: EntryRef; way: null } | { entry: null; way: WayRef };
export interface RingStep {
    node: RingNode;
    /** How it waits for the next one round; the last one waits for the first. */
    waits: RingLink;
}

/** The first and the last of a long list, and how many lie between them unshown. */
export interface Trail<T> {
    first: T[];
    leftOut: number;
    last: T[];
}

/**
 * What a finding says beside its own name:
 *   ONLY_FROM_UNREACHED   the levels that lead here are out of reach themselves (`others`)
 *   OPENED_BUT_NO_WAY     something opens it (`others`) and no level leads to it
 *   SEVERAL_OPEN_IT       several things open it (`others`) and nothing says how they combine
 *   NEEDS_NO_SOURCE       it needs something nothing says the source of (`others`)
 */
export type StructureDetail = 'ONLY_FROM_UNREACHED' | 'OPENED_BUT_NO_WAY' | 'SEVERAL_OPEN_IT' | 'NEEDS_NO_SOURCE';

export interface StructureFindingView {
    finding: StructureFindingId;
    /** The entry it is about: for a way, the level it leads to; for a ring, the first entry on it. */
    entry: EntryRef;
    way: WayRef | null;
    detail: StructureDetail | null;
    others: { shown: EntryRef[]; leftOut: number };
    /** The levels from a start to here, for what was reached. */
    path: Trail<EntryRef> | null;
    ring: Trail<RingStep> | null;
    /** ABOVE_CAP: what is asked for, and the most there can be. */
    figures: { asked: number; cap: number } | null;
}

export interface StructureView {
    checks: StructureCheckView[];
    /** At most `STRUCTURE_SHOWN_MAX` of each kind, in the checks' order. */
    findings: StructureFindingView[];
    /** 12.2: entries of a kind this version does not know, which no check read. */
    unknownKindEntries: number;
}
