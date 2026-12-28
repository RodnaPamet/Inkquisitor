/**
 * The engine's bounds (Phase 8.0; `docs/patterns/ROADMAP.md`, BOUNDS).
 *
 * Two sets of caps: the JOB's, for the worker, and the REQUEST path's, a tenth of each, for a plan's check on a page.
 * A cap reached truncates the head that reached it, with its reason, and no other (Phase 8.0: "Truncation is marked
 * per head, so one pattern that explodes voids no other"). So the work cap is an ALLOWANCE per head's evaluation (a
 * recursive stratum's heads share one, and loading has one, its building steps asked before they start): a head that
 * spends it is truncated and the next starts with its own. An evaluation spends loading's allowance, one allowance per
 * stratum, and two things no cap cuts: a cut head's salvage (sorting and merging the rows it already holds, so bounded
 * by them) and the answer's formatting (a unit an element written). The byte cap bounds what the evaluation
 * holds AT ONCE: a head that would pass it is truncated and its intermediates are freed, so the room is the next
 * head's. Every figure is a plain integer: the Boolean path is all integer, and nothing here is read from a clock or
 * an environment.
 */

/** Rows one rule's join may hold at once (an intermediate), per head. */
export const TL_JOIN_ROWS_MAX = 250_000;
/** Tuples a head may hold (true and unknown together). */
export const TL_DERIVED_TUPLES_MAX = 100_000;
/** Work units one head's evaluation may spend (a work unit is defined in `engine.ts`'s header). */
export const TL_WORK_MAX = 5_000_000;
/** Rounds a recursive stratum may take, beside the domain-size bound; also the closure built-in's layers. */
export const TL_FIXPOINT_ROUNDS_MAX = 256;
/** Bytes of typed arrays a job evaluation may hold at once (ours: ten times the request path's). */
export const TL_BYTES_MAX = 160 * 1024 * 1024;

/** The request path's caps: a tenth of the job's. */
export const TL_REQUEST_JOIN_ROWS_MAX = TL_JOIN_ROWS_MAX / 10;
export const TL_REQUEST_DERIVED_TUPLES_MAX = TL_DERIVED_TUPLES_MAX / 10;
export const TL_REQUEST_WORK_MAX = TL_WORK_MAX / 10;
export const TL_REQUEST_FIXPOINT_ROUNDS_MAX = Math.floor(TL_FIXPOINT_ROUNDS_MAX / 10);
/** Bytes of typed arrays a request evaluation may hold at once (the spec's 16 MiB). */
export const TL_REQUEST_BYTES_MAX = 16 * 1024 * 1024;

/** Support saturates here: a count at this value reads "at least TL_SUPPORT_MAX". Its square is an exact double. */
export const TL_SUPPORT_MAX = 1_000_000;
/** `evaluateYielding` gives the event loop back each time this many work units have been spent. */
export const TL_YIELD_EVERY_WORK = 50_000;
/**
 * Elements one native sort takes at a time (`sort.ts`): the longest step the engine takes between two chances to give
 * the event loop back, so no stretch of work between two such chances passes TL_YIELD_EVERY_WORK + TL_SORT_RUN.
 */
export const TL_SORT_RUN = 16_384;
/** Further witnesses (beyond the least) given on request for one tuple. */
export const TL_FURTHER_WITNESSES_MAX = 8;
/**
 * Code units a stable key may hold (a relation's or a rank's key, a coverage unit's, a program's constant): a key past it
 * is refused, so one comparison, and with it one sort run of TL_SORT_RUN keys, is bounded in time as well as in units.
 */
export const TL_KEY_MAX_CHARS = 512;

/** Compile bounds (refusals RULE_TOO_LARGE, PROGRAM_TOO_LARGE, ARITY_TOO_LARGE). A rule's atoms, positive and negated. */
export const TL_RULE_ATOMS_MAX = 16;
export const TL_PROGRAM_EQUATIONS_MAX = 64;
export const TL_HEAD_ARITY_MAX = 4;
export const TL_INPUT_ARITY_MAX = 2;

export interface TlCaps {
    /** Rows read of one input relation; an input with more is cut to this many and is truncated. */
    readonly inputRows: number;
    readonly joinRows: number;
    readonly derivedTuples: number;
    readonly work: number;
    readonly fixpointRounds: number;
    readonly bytes: number;
}

export const TL_JOB_CAPS: TlCaps = Object.freeze({
    inputRows: TL_JOIN_ROWS_MAX,
    joinRows: TL_JOIN_ROWS_MAX,
    derivedTuples: TL_DERIVED_TUPLES_MAX,
    work: TL_WORK_MAX,
    fixpointRounds: TL_FIXPOINT_ROUNDS_MAX,
    bytes: TL_BYTES_MAX,
});

export const TL_REQUEST_CAPS: TlCaps = Object.freeze({
    inputRows: TL_REQUEST_JOIN_ROWS_MAX,
    joinRows: TL_REQUEST_JOIN_ROWS_MAX,
    derivedTuples: TL_REQUEST_DERIVED_TUPLES_MAX,
    work: TL_REQUEST_WORK_MAX,
    fixpointRounds: TL_REQUEST_FIXPOINT_ROUNDS_MAX,
    bytes: TL_REQUEST_BYTES_MAX,
});
