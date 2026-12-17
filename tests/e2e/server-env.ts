import os from 'node:os';
import path from 'node:path';

/**
 * The environment a production E2E server boots with (playwright.config.ts's servers, and the servers a spec starts
 * itself: tests/e2e/dast-launch.spec.ts).
 */

/**
 * A stable, obviously-fake value for a production secret the E2E server needs
 * to boot. Stable (not random per run) because the database outlives a run:
 * a workspace's data key is wrapped under DATA_ENCRYPTION_KEY. Assembled here
 * rather than written as a literal so no secret-shaped string sits in the tree.
 */
export function e2eOnlyValue(name: string): string {
    return ['e2e', 'only', name, 'not', 'a', 'real', 'value'].join('-').padEnd(48, '-x');
}

/** What an E2E server needs to boot as production, unless the shell already has it. */
export function serverEnv(origin: string): Record<string, string> {
    return {
        REDIS_URL: process.env.REDIS_URL || 'redis://:e2e@localhost:6379',
        AV_SCAN_MODE: process.env.AV_SCAN_MODE || 'disabled',
        // Local storage needs an explicit root in production; the smoke uploads
        // nothing, so a temp folder is the right one.
        FILE_STORAGE_ROOT: process.env.FILE_STORAGE_ROOT || path.join(os.tmpdir(), 'inkquisitor-e2e-uploads'),
        DATABASE_URL: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/inkquisitor_test?schema=public',
        // Identity and encryption (Phase 0.3), which production requires.
        // Obviously-fake values built here, never real secrets; a shell that
        // exports its own wins.
        AUTH_SECRET: process.env.AUTH_SECRET || e2eOnlyValue('auth'),
        NEXTAUTH_URL: origin,
        APP_URL: origin,
        // Sign-in is social only (owner decision 2026-12-10), and the specs reach no provider: the TEST sign-in is
        // their way in. Production registers it only on a loopback server (APP_URL and NEXTAUTH_URL above), and
        // warns at every start; the refusal on a real host is production-refusal.spec.ts.
        AUTH_TEST_SIGN_IN: '1',
        DATA_ENCRYPTION_KEY: process.env.DATA_ENCRYPTION_KEY || e2eOnlyValue('kek'),
        // Every spec signs up and in from one address within a minute, which
        // the auth tier (10 a minute) and the sign-in budget would
        // refuse. The tiers are covered by the unit and integration suites; the
        // smoke covers the flow.
        RATE_LIMIT_ENABLED: process.env.RATE_LIMIT_ENABLED || '0',
    };
}
