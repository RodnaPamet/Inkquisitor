/**
 * THE `PATTERNS` SWITCH (Phase 8.2, D65): whether the story-pattern pages, links and routes exist here. `on` | `off`,
 * unset by default.
 *
 *   on a test server (`isTestServer`)   on unless set `off`
 *   anywhere else                       off unless set `on`, and `on` is a start-up refusal while `PATTERNS_RELEASED`
 *                                       is false (`patternsConfigProblems`, asked by `src/lib/startup-checks.ts`); the
 *                                       switch reads off there whatever it holds, so no process that skipped the check
 *                                       opens it
 *
 * The loopback question is `isTestServer`'s and nobody's copy (D65, D70): a desktop edition is always on loopback and
 * must not get this exemption, and `isTestServer` answers it by the edition.
 *
 * Off, every pattern page, link and route is a 404, the catalogue is not mounted and no WARN is written about it.
 *
 * Pure: the setting is passed in (`env.PATTERNS`), the kind of server is `isTestServer`'s answer.
 */
import { isTestServer, testServerRule, type EditionEnvRecord } from '@/lib/edition';
import { PATTERNS_RELEASED } from './release';

/** Whether the pattern pages are offered here, by the switch's value and the kind of server. `released` is a seam for the test. */
export function patternsSwitchOn(value: string | undefined, e: EditionEnvRecord = process.env, released: boolean = PATTERNS_RELEASED): boolean {
    const v = value?.trim();
    if (isTestServer(e)) return v !== 'off';
    return released && v === 'on';
}

/** Why this environment's switch is not fit to run; empty when it is. */
export function patternsConfigProblems(e: EditionEnvRecord, released: boolean = PATTERNS_RELEASED): string[] {
    if (e.PATTERNS?.trim() !== 'on' || released || isTestServer(e)) return [];
    return [`PATTERNS=on turns on the story-pattern pages, which are not released (PATTERNS_RELEASED in src/lib/patterns/release.ts is false): only a test server may (${testServerRule(e)}). Unset it.`];
}
