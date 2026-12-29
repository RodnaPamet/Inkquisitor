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
] as const;
export type StructureLinkType = (typeof STRUCTURE_LINK_TYPES)[number];
