/**
 * WHETHER GAME PROJECTS ARE RELEASED (Phase 12; D68, D74). A plain source constant, never configuration: games are
 * built dark, and the `GAME` switch (`src/lib/game/switch.ts`) may be on in production only while this is true, or on
 * a test server (`isTestServer`, `src/lib/edition.ts`: the end-to-end suite and the DAST). It turns true only in a
 * commit of its own (12.H), which `tests/unit/game/release.test.ts` refuses unless, at that commit, counsel's game
 * sign-off stands (`docs/launch-reviews/game-review.md`), the launch record holds a passing penetration test (7.H item
 * 1, its `pen-test` entry) and counsel's launch sign-off stands in the trademark brief's Sign-off table (7.H item 12,
 * `docs/launch-reviews/trademark-review.md`), each judged as the launch checklist judges it (`gameReleaseRefusals` in
 * `src/lib/launch/game-release.ts`). While it stays true every later commit is judged the same way.
 *
 * This module imports nothing, so any module may read it.
 */
export const GAME_RELEASED: boolean = false;
