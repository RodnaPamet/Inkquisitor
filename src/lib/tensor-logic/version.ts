/**
 * THE ENGINE'S VERSION (Phase 8.0, `docs/patterns/ROADMAP.md`, DETERMINISM).
 *
 * Recorded on everything that stores an engine result, so a stored result names the semantics it was computed
 * under. It moves whenever what an evaluation answers can move: `tests/unit/tensor-logic/version.test.ts` hashes
 * every module `src/lib/tensor-logic/index.ts` imports (this file aside) and fails when they change without this
 * number moving: bump it by one and record the new hash beside it there, in the same change.
 */
export const TENSOR_LOGIC_VERSION = 1;
