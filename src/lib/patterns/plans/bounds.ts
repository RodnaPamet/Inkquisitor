/**
 * A story plan's bounds (Phase 8.3; 8.4's proposals), in a module of their own that imports nothing: the plan
 * repository reads them, and the research egress index reads plans through that repository, so an author-path seam
 * reaches these numbers and never the vocabulary's words or the catalogue (`tests/guards/catalogue-text-off-author-path.test.ts`).
 */

/** Bounds of one plan (8.3): patterns, roles and steps. */
export const PLAN_PATTERNS_MAX = 6;
export const PLAN_ROLES_MAX = 24;
export const PLAN_STEPS_MAX = 60;

/** At most this many proposals wait on a plan at once (8.4). */
export const PATTERN_PROPOSALS_PENDING_MAX = 60;
