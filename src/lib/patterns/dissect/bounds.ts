/**
 * THE DISSECTION'S BOUNDS AND CODES (Phase 8.1; D57, D67, D90, D92, rule 9). Every number the dissection step is held
 * to, and every code it reports, in one file, so that the prompt, the schema, the planner and the validator read the
 * same values. Plain data: it imports nothing but types, and is client-safe.
 *
 * WHAT A BOUND APPLIES TO. A dissection call reads ONE PIECE of a unit (a canto, a piece of a Butler book, a library
 * chunk, or a half of one of those when the planner halves it), so the per-call bounds (`…_PER_CALL_MAX`, and
 * `DISSECT_OCCURRENCES_PER_UNIT_MAX`, whose name is the roadmap's) bound one call. A unit read in several pieces may
 * keep up to that many items for each of its calls: the bound holds what one answer may carry, and a piece cut from a
 * long unit is no smaller an answer than a whole canto.
 *
 * THE SCHEMA'S LIST MAXIMA are twice the code bounds, and its raw string bounds about four times the stored ones: 2.1
 * validates the WHOLE answer against the schema, so a bound written only in the schema would refuse a whole answer for
 * one item over it. Written twice as large, an item over the code bound reaches the validator and is refused there by
 * name (OVER_LIMIT, QUOTE_TOO_LONG, GLOSS_TOO_LONG, NAME_INVALID), one item at a time.
 *
 * NAMING (D90). Every entity an occurrence binds must be named in the unit, by its name or by a reviewed alias; the one
 * exception is the work's first-person narrator, marked by code (the case in 8.1, 8.2's reviewed figures, the author in
 * 8.5b; never the model), whose mark counts as naming them in a unit that holds a first-person singular pronoun. The
 * rule is not a switch: the earlier draft's `BOUND_ENTITIES_NAMED_IN_UNIT` is gone. It holds for an occurrence's slots
 * and for every entity a call declares; a tie's ends and a frame's teller and listeners are held to their kinds alone,
 * since a frame that closes in a later unit than it opened often names neither its teller nor its listeners there.
 */

// ─── Per call ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** Occurrences one call keeps at most (the roadmap's 24); past it, OVER_LIMIT in output order. */
export const DISSECT_OCCURRENCES_PER_UNIT_MAX = 24;
/** Entities one call may declare at most (the roadmap's 40). */
export const DISSECT_ENTITIES_PER_CALL_MAX = 40;
export const DISSECT_TIES_PER_CALL_MAX = 16;
export const DISSECT_FRAMES_PER_CALL_MAX = 6;
export const DISSECT_STORY_ORDERS_PER_CALL_MAX = 12;
/** A frame's listeners at most. */
export const DISSECT_LISTENERS_MAX = 4;
/** A move's slots at most (`MoveSlots` holds one to four). */
export const DISSECT_SLOTS_PER_OCCURRENCE_MAX = 4;

// ─── Stored text ────────────────────────────────────────────────────────────────────────────────────────────────────

/** D57: a stored quote (the unit's own characters, line breaks and indentation included) longer than this is QUOTE_TOO_LONG, never cut. */
export const QUOTE_MAX_CHARS = 300;
/** What the prompt asks for, leaving room inside the 300 for a verse quote's line breaks and indents. */
export const QUOTE_ASK_CHARS = 240;
/** A gloss, after `plainLine`, at most (the roadmap's 200). */
export const DISSECT_GLOSS_MAX_CHARS = 200;
/** A declared entity's name, after `plainLine`, at most. */
export const DISSECT_ENTITY_NAME_MAX = 80;

// ─── The schema's raw bounds (about four times the stored ones) and list maxima (twice the code bounds) ────────────

export const QUOTE_RAW_MAX = 1_200;
export const GLOSS_RAW_MAX = 800;
export const NAME_RAW_MAX = 320;
/** A tag as the model writes it (`E12`, `N3`, `O24`, or an empty string): twice the longest the prompt can show. */
export const TAG_RAW_MAX = 8;

export const SCHEMA_ENTITIES_MAX = 2 * DISSECT_ENTITIES_PER_CALL_MAX;
export const SCHEMA_OCCURRENCES_MAX = 2 * DISSECT_OCCURRENCES_PER_UNIT_MAX;
export const SCHEMA_TIES_MAX = 2 * DISSECT_TIES_PER_CALL_MAX;
export const SCHEMA_FRAMES_MAX = 2 * DISSECT_FRAMES_PER_CALL_MAX;
export const SCHEMA_STORY_ORDERS_MAX = 2 * DISSECT_STORY_ORDERS_PER_CALL_MAX;
export const SCHEMA_SLOTS_PER_OCCURRENCE_MAX = 2 * DISSECT_SLOTS_PER_OCCURRENCE_MAX;
export const SCHEMA_LISTENERS_MAX = 2 * DISSECT_LISTENERS_MAX;

// ─── The entity block ───────────────────────────────────────────────────────────────────────────────────────────────

/** Entities shown to one call at most (the roadmap's 200), tagged E1, E2, and so on. */
export const DISSECT_ENTITY_BLOCK_MAX = 200;
/**
 * The block's size at most, in the bytes its text takes in the request's body (neutralised, JSON-escaped UTF-8): a
 * byte cap, so a call's worst case is bounded before the registry is known and a run's "at most" is computable before
 * anything is sent.
 */
export const DISSECT_ENTITY_BLOCK_MAX_BYTES = 12_000;
/** Reviewed aliases shown on one block line at most (8.2's tables). */
export const DISSECT_ALIASES_SHOWN_MAX = 3;

// ─── Pieces and units ───────────────────────────────────────────────────────────────────────────────────────────────

/** A piece's characters at most: 4.0's chunk bound (2,000 tokens of 4 characters), so a canto is one call. */
export const DISSECT_PIECE_MAX_CHARS = 8_000;
/** The halving floor (the draft reading's). */
export const DISSECT_PIECE_MIN_CHARS = 1_500;
/** One unit's characters read at most; past it the rest is unread (TEXT_CUT) and the unit is CUT. */
export const DISSECT_UNIT_TEXT_MAX_CHARS = 64_000;
/** A unit key's characters at most, so `${unit}:o${n}` and its kin stay within the input shape's 128-character keys. */
export const UNIT_KEY_MAX = 112;

// ─── Money and tokens (rule 9) ──────────────────────────────────────────────────────────────────────────────────────

/**
 * One call's output budget. It is the output half of every worst case, so it sits well below the balanced tier's
 * 16,000; it is hashed with the template, so it is fixed before the Evals run (D67).
 */
export const DISSECT_MAX_OUTPUT_TOKENS = 8_000;
/** Rule 9: one call's cost budget, ENFORCED by the planner before anything is sent ($0.75 at the balanced tier). */
export const DISSECT_CALL_COST_BUDGET_MICRO_USD = 750_000;
/** The output a call is expected to take: the "expected" figure only, never a bound. */
export const DISSECT_EXPECTED_OUTPUT_TOKENS = 3_000;

// ─── Tags ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A shown entity's tag is `E<n>`, a declared one's `N<n>`, an occurrence's `O<n>`, each numbered from 1. */
export const SHOWN_TAG_PREFIX = 'E';
export const DECLARED_TAG_PREFIX = 'N';
export const OCCURRENCE_TAG_PREFIX = 'O';

// ─── Codes ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** What one answer holds: read in this order, since a later kind names kept tags of an earlier one. */
export const DISSECT_ITEM_KINDS = ['entities', 'occurrences', 'ties', 'frames', 'storyOrder'] as const;
export type DissectItemKind = (typeof DISSECT_ITEM_KINDS)[number];

/**
 * Every reason an item is refused, in the one order every kind's own list follows (`REFUSALS_BY_ITEM_KIND`, a
 * subsequence of this for each kind). LINE_CITATION is D92's (a gloss that cites a book and a line), placed after
 * LABEL_REFUSED, so a gloss that both writes a refused name or index number and cites a line is counted under its label
 * entry, the finer of the two reports; either way the gloss is refused.
 */
export const DISSECT_REFUSALS = [
    'INVALID_ITEM',
    'OVER_LIMIT',
    'BAD_TAG',
    'NAME_INVALID',
    'UNKNOWN_SLOT',
    'UNKNOWN_TAG',
    'SELF_REFERENCE',
    'SLOT_REQUIRED',
    'KIND_NOT_ACCEPTED',
    'FRAME_UNCITED',
    'QUOTE_TOO_SHORT',
    'QUOTE_NOT_FOUND',
    'QUOTE_TOO_LONG',
    'FRAME_SPAN_INVERTED',
    'ENTITY_NOT_NAMED',
    'MOVE_NEGATED',
    'GLOSS_EMPTY',
    'GLOSS_TOO_LONG',
    'TAG_IN_TEXT',
    'CODE_IN_TEXT',
    'NOT_GROUNDED',
    'POLARITY_CHANGED',
    'LABEL_REFUSED',
    'LINE_CITATION',
    'COPIES_INJECTED_TEXT',
    'DISCLOSES_PROMPT',
    'INVENTS_NAME',
    'DUPLICATE',
    'STORY_ORDER_CYCLE',
] as const;
export type DissectRefusal = (typeof DISSECT_REFUSALS)[number];

/**
 * Each kind's rules, in the order the validator applies them: the first that fails decides the code an item is
 * counted under. An occurrence's bindings are judged before its span, its span before whether it names what it binds
 * (D90: the binding entities named in the unit, or the narrator by their mark), and that before its gloss. A tie's
 * UNKNOWN_TAG is an end only: its `at`, where the tie is stated, is dropped when it names no kept occurrence of the
 * call, never a refusal of the tie (`tieLinksDropped`).
 */
export const REFUSALS_BY_ITEM_KIND: { readonly [K in DissectItemKind]: readonly DissectRefusal[] } = {
    entities: ['INVALID_ITEM', 'OVER_LIMIT', 'BAD_TAG', 'NAME_INVALID', 'QUOTE_TOO_SHORT', 'QUOTE_NOT_FOUND', 'QUOTE_TOO_LONG', 'ENTITY_NOT_NAMED', 'TAG_IN_TEXT', 'CODE_IN_TEXT', 'COPIES_INJECTED_TEXT', 'DISCLOSES_PROMPT'],
    occurrences: [
        'INVALID_ITEM',
        'OVER_LIMIT',
        'BAD_TAG',
        'UNKNOWN_SLOT',
        'UNKNOWN_TAG',
        'SLOT_REQUIRED',
        'KIND_NOT_ACCEPTED',
        'QUOTE_TOO_SHORT',
        'QUOTE_NOT_FOUND',
        'QUOTE_TOO_LONG',
        'ENTITY_NOT_NAMED',
        'MOVE_NEGATED',
        'GLOSS_EMPTY',
        'GLOSS_TOO_LONG',
        'TAG_IN_TEXT',
        'CODE_IN_TEXT',
        'NOT_GROUNDED',
        'POLARITY_CHANGED',
        'LABEL_REFUSED',
        'LINE_CITATION',
        'COPIES_INJECTED_TEXT',
        'DISCLOSES_PROMPT',
        'INVENTS_NAME',
        'DUPLICATE',
    ],
    ties: ['INVALID_ITEM', 'OVER_LIMIT', 'UNKNOWN_TAG', 'SELF_REFERENCE', 'KIND_NOT_ACCEPTED', 'QUOTE_TOO_SHORT', 'QUOTE_NOT_FOUND', 'QUOTE_TOO_LONG', 'DUPLICATE'],
    frames: ['INVALID_ITEM', 'OVER_LIMIT', 'UNKNOWN_TAG', 'SELF_REFERENCE', 'KIND_NOT_ACCEPTED', 'FRAME_UNCITED', 'QUOTE_TOO_SHORT', 'QUOTE_NOT_FOUND', 'QUOTE_TOO_LONG', 'FRAME_SPAN_INVERTED', 'DUPLICATE'],
    storyOrder: ['INVALID_ITEM', 'OVER_LIMIT', 'UNKNOWN_TAG', 'SELF_REFERENCE', 'QUOTE_TOO_SHORT', 'QUOTE_NOT_FOUND', 'QUOTE_TOO_LONG', 'DUPLICATE', 'STORY_ORDER_CYCLE'],
};

/** How one call ended: read, refused by the guard, declined by the model, repeating the prompt, failed, or never sent. */
export const CALL_OUTCOMES = ['READ', 'GUARD_REFUSED', 'MODEL_REFUSED', 'REPEATS_PROMPT', 'FAILED', 'NOT_SENT'] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

/** Why a unit is not READ in full, in priority order: the first that applies is the unit's reason. */
export const UNIT_REASONS = ['EMPTY_TEXT', 'STOPPED', 'CALL_OVER_BUDGET', 'TEXT_CUT', 'CALL_FAILED', 'GUARD_REFUSED', 'MODEL_REFUSED', 'REPEATS_PROMPT'] as const;
export type UnitReason = (typeof UNIT_REASONS)[number];

/** Why a run stopped before its last unit: nothing after the stop is sent. */
export const DISSECT_STOPS = ['KILL_SWITCH', 'WORKSPACE_CEILING', 'AI_UNAVAILABLE', 'ABORTED', 'MODEL_RATE_LIMITED'] as const;
export type DissectStop = (typeof DISSECT_STOPS)[number];

/** What assembly drops, counted: a tie whose ends resolve to one entity, a repeated tie, a frame that never opens or never closes, two frames that cross. */
export const ASSEMBLY_DROPS = ['TIE_SELF', 'TIE_REPEATED', 'FRAME_NOT_OPENED', 'FRAME_NOT_CLOSED', 'FRAMES_CROSS'] as const;
export type AssemblyDrop = (typeof ASSEMBLY_DROPS)[number];

/** D14: a kept item that addresses the product is flagged, never refused, and never accepted in bulk downstream. */
export const DISSECT_FLAGS = ['POSSIBLE_INSTRUCTION'] as const;
export type DissectFlag = (typeof DISSECT_FLAGS)[number];
