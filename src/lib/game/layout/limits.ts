/**
 * THE FIGURES OF A LEVEL'S LAYOUT (Phase 14.3, D77). Ours: none of them has a source, so each is a named constant here and
 * nowhere else. Metres unless the name says otherwise. Pure and client-safe.
 *
 * A change to a figure the solver reads changes where things stand, so it moves `LAYOUT_SOLVER_VERSION` (`solve.ts`).
 */

export const LAYOUT_PIECES_MAX = 2_000;
export const LAYOUT_MARKERS_MAX = 2_000;
export const LAYOUT_RULES_MAX = 4_000;

/** The room of one layout. A level larger than this is laid out in parts, or in the engine. */
export const ROOM_SIDE_MIN_M = 1;
export const ROOM_SIDE_MAX_M = 200;
export const ROOM_HEIGHT_MIN_M = 1;
export const ROOM_HEIGHT_MAX_M = 200;
/** What a level with no size is OFFERED, as a button; never taken silently. */
export const OFFERED_ROOM = Object.freeze({ width: 20, length: 20, height: 4 });
/** The walls stand outside the level's own width and length, and the top of the floor is where people walk. */
export const WALL_THICK_M = 0.25;
export const FLOOR_THICK_M = 0.25;

export const PIECE_SIDE_MIN_M = 0.01;
export const PIECE_SIDE_MAX_M = 1_000;
export const RADIUS_MAX_M = 200;
/** How far a pin may stand from the middle of its frame. */
export const PIN_REACH_MAX_M = 10_000;
/** The largest `value` of NEAR, FAR_FROM and NEXT_TO. */
export const RULE_METRES_MAX = 1_000;
export const RULE_DEGREES_MAX = 180;

/** Free things stand on this grid, turned by quarters. */
export const GRID_M = 0.25;
/** What one solve may do in all: a place looked at, two things compared, a rule asked, a square of floor walked, each one step. */
export const SOLVE_STEPS_MAX = 2_000_000;

/** Whoever walks the level: as wide, as tall, stepping up this much, seeing from here, touching this far. */
export const BODY_WIDTH_M = 0.5;
export const BODY_HEIGHT_M = 1.8;
export const STEP_UP_M = 0.4;
export const EYE_HEIGHT_M = 1.6;
export const ARM_M = 0.5;
/** How tall a marker stands that nobody stands at: a thing to pick up, a sound. */
export const LOW_MARKER_HEIGHT_M = 0.5;
/** ALIGNED_WITH: two middles are on one line when they are no further off it than half a square of the grid. */
export const ALIGNED_WITHIN_M = GRID_M / 2;

/** "Put its model here": how wide and deep the grey box is, of the height its entry says. The model's own shape is not known yet. */
export const MODEL_WIDTH_OF_HEIGHT = 0.5;
/** How near its marker the model's box is asked to stand. */
export const MODEL_BESIDE_M = 0.5;

/** Problems one refusal names. */
export const LAYOUT_PROBLEMS_MAX = 50;
