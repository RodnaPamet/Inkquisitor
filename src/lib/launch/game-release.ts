/**
 * WHAT STANDS BETWEEN GAME PROJECTS AND THEIR RELEASE (Phase 12; D74): every refusal, by name, that must be answered
 * before a commit may set `GAME_RELEASED` (`src/lib/game/release.ts`) true. `tests/unit/game/release.test.ts` asks this
 * at HEAD and fails a commit that sets it true while any refusal stands: counsel's sign-off of the game wording
 * (`docs/launch-reviews/game-review.md`, over `GAME_REVIEWED_PATHS`), the penetration test (7.H item 1) and counsel's
 * launch sign-off (7.H item 12). How each is judged is `dark-release.ts`, which the pattern feature shares.
 */
import { releaseRefusals, releaseRefusalText, type DarkFeature, type ReleaseOptions, type ReleaseRefusal } from './dark-release';
import { gameCommitStanding, GAME_REVIEW_PATH } from './repo-facts';

/** The three things a release waits on, in the order they are reported. */
export const GAME_RELEASE_GATES = ['game-review', 'pen-test', 'trademark-review'] as const;
export type GameReleaseRefusal = ReleaseRefusal<'game-review'>;

const GAMES: DarkFeature<'game-review'> = { gate: 'game-review', briefPath: GAME_REVIEW_PATH, briefName: 'The game review brief', standing: gameCommitStanding };

/** A refusal in plain English (`releaseRefusalText`). */
export const gameReleaseRefusalText = (r: GameReleaseRefusal): string => releaseRefusalText(GAMES, r);

/** Every refusal at `root`'s HEAD, in `GAME_RELEASE_GATES` order; empty when the release is allowed. */
export const gameReleaseRefusals = (root: string, options: ReleaseOptions): Promise<GameReleaseRefusal[]> => releaseRefusals(GAMES, root, options);
