/**
 * THE `GAME` SWITCH (12.1, D74): whether a person may MAKE a game project here. `on` | `off`, unset by default.
 *
 *   on a test server (`isTestServer`)   on unless set `off`
 *   anywhere else                       off unless set `on`, and `on` is a start-up refusal while `GAME_RELEASED` is
 *                                       false (`gameConfigProblems`, asked by `src/lib/startup-checks.ts`); the switch
 *                                       reads off there whatever it holds, so no process that skipped the check opens it
 *
 * IT GATES MAKING ONE, NOTHING ELSE. Off, the choice is not shown and creating a game is 403 `GAME_NOT_AVAILABLE`; a
 * game that already exists still opens, saves, exports and deletes. A release never locks an author out of their data,
 * so nothing but the two creation paths asks this.
 *
 * Pure: the setting is passed in (`env.GAME`), the kind of server is `isTestServer`'s answer.
 */
import { isTestServer, type EditionEnvRecord } from '@/lib/edition';
import { GAME_RELEASED } from './release';

/** Why creating a game was refused (403): the switch is off here. */
export const GAME_NOT_AVAILABLE = 'GAME_NOT_AVAILABLE';

/** Whether a game may be made here, by the switch's value and the kind of server. `released` is a seam for the test. */
export function gameSwitchOn(value: string | undefined, e: EditionEnvRecord = process.env, released: boolean = GAME_RELEASED): boolean {
    const v = value?.trim();
    if (isTestServer(e)) return v !== 'off';
    return released && v === 'on';
}

/** Why this environment's switch is not fit to run; empty when it is. */
export function gameConfigProblems(e: EditionEnvRecord, released: boolean = GAME_RELEASED): string[] {
    if (e.GAME?.trim() !== 'on' || released || isTestServer(e)) return [];
    return ['GAME=on turns on game projects, which are not released (GAME_RELEASED in src/lib/game/release.ts is false): only a local test server may (APP_URL and NEXTAUTH_URL both loopback). Unset it.'];
}
