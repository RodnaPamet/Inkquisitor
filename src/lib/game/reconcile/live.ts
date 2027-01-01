/**
 * WHETHER A GAME'S ROUNDS GO TO THE GAME'S RECONCILE (12.5, D11). False until the pull request that carries the game's
 * reconcile's first passing MODEL record (an Evals run's, landed by review) turns it true in the same change. Until then
 * `reconcilerFor` (`src/app-layer/usecases/enrichment-reconcile.ts`) keeps every round of a game on the book's
 * reconcile: one that asked about the game's story alone is reconciled as a book's is, so no game loses its proposals in
 * between, and one that asked about a game's own entry (or a link with one at an end) ends REFUSED
 * `RECONCILE_NOT_EVALUATED` with nothing sent, its answers waiting.
 *
 * Turned true, a game takes the game's reconcile for EVERY round, story kinds too, behind its own gate
 * (`record-gate.ts`), so one round never needs two calls. `tests/unit/game/reconcile/game-reconcile.test.ts` holds it false while
 * the committed record is not a model's that the model-mode gate mounts.
 */
export const GAME_RECONCILE_LIVE = false;
