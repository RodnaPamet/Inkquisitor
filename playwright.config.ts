import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { STUB_BASE_URL, STUB_PORT } from './tests/e2e/stub-server';

/**
 * Playwright end-to-end tests (tests/e2e).
 *
 * Runs against `next start` — a production build — on a dedicated port so it
 * never collides with `npm run dev` on 3000. Run `npm run build` first; the
 * web server below only starts the built app. Setting URL points the suite at
 * an already-running server instead. `E2E_PORT` moves the port (default 3100)
 * for a machine where that one is taken; the refusal spec starts its own,
 * short-lived server one above it.
 */
const port = Number(process.env.E2E_PORT || 3100);
const isCI = !!process.env.CI;

/**
 * Optional override for the Chromium binary. CI runs `npx playwright install`
 * and never sets it. It exists for machines whose pre-installed browsers are a
 * different build from the one this @playwright/test version expects (the
 * launch then fails with "Executable doesn't exist"), and where downloading
 * the expected build is not possible. Unset, Playwright's own browser is used.
 */
const chromiumExecutable = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;

/**
 * The exporter's Chromium (Phase 6.2): production requires `EXPORT_CHROMIUM_PATH`, so the E2E exporter is handed
 * one that exists — the shell's own, else the override above, else the newest headless shell `npx playwright
 * install --only-shell chromium` put in Playwright's browser folder. Undefined when none is found: the exporter then
 * refuses to start, by name, and so does the run.
 */
function exporterChromium(): string | undefined {
    if (process.env.EXPORT_CHROMIUM_PATH) return process.env.EXPORT_CHROMIUM_PATH;
    if (chromiumExecutable) return chromiumExecutable;
    const root = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(os.homedir(), '.cache', 'ms-playwright');
    let builds: string[] = [];
    try {
        builds = fs.readdirSync(root).filter((d) => /^chromium_headless_shell-\d+$/.test(d));
    } catch {
        return undefined;
    }
    builds.sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const build of builds) {
        for (const platform of ['chrome-headless-shell-linux64', 'chrome-linux', 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell-mac-x64']) {
            const file = path.join(root, build, platform, 'chrome-headless-shell');
            if (fs.existsSync(file)) return file;
        }
    }
    return undefined;
}

const exporterChromiumPath = exporterChromium();

/**
 * A stable, obviously-fake value for a production secret the E2E server needs
 * to boot. Stable (not random per run) because the database outlives a run:
 * a workspace's data key is wrapped under DATA_ENCRYPTION_KEY. Assembled here
 * rather than written as a literal so no secret-shaped string sits in the tree.
 */
function e2eOnlyValue(name: string): string {
    return ['e2e', 'only', name, 'not', 'a', 'real', 'value'].join('-').padEnd(48, '-x');
}

// The owner's decision B of 2026-12-03: the prose-check review stays off in a production build unless the operator
// sets PROSE_REVIEW. The servers inherit this process's environment, so a shell's own value is dropped here, and
// tests/e2e/prose-review-gate.spec.ts sees the default production deployment.
delete process.env.PROSE_REVIEW;

/** What either E2E server needs to boot as production, unless the shell already has it. */
function serverEnv(origin: string): Record<string, string> {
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

export default defineConfig({
    testDir: './tests/e2e',
    // Warms each server's cold public routes before the first spec (issue #36, item 8: the cause of the auth cold-start timeouts).
    globalSetup: './tests/e2e/global-setup.ts',
    fullyParallel: true,
    forbidOnly: isCI,
    retries: isCI ? 2 : 0,
    workers: isCI ? 2 : undefined,
    reporter: isCI ? [['list'], ['html', { open: 'never' }]] : 'list',
    use: {
        baseURL: process.env.URL || `http://localhost:${port}`,
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
    },
    projects: [
        {
            name: 'chromium',
            use: {
                ...devices['Desktop Chrome'],
                ...(chromiumExecutable
                    ? { launchOptions: { executablePath: chromiumExecutable } }
                    : {}),
            },
        },
    ],
    webServer: process.env.URL
        ? undefined
        : [
              {
                  command: `npx next start -p ${port}`,
                  // `next start` runs as production, and production refuses to
                  // start without what it requires (src/lib/startup-checks.ts).
                  // The smoke serves pages and probes only, so it supplies the
                  // required values (no scanner: scanning disabled) unless the
                  // shell already has them.
                  env: {
                      ...serverEnv(`http://localhost:${port}`),
                      // No test reaches a model provider, so the server holds no
                      // ANTHROPIC_API_KEY; production refuses to start without
                      // one unless AI is switched off (src/lib/ai/config.ts). So
                      // the operator's kill switch is on: a session that would
                      // need the model pauses KILL_SWITCH, named, and nothing is
                      // faked. The start-up refusal for the missing key is
                      // production-refusal.spec.ts.
                      AI_DISABLED: process.env.AI_DISABLED || '1',
                  },
                  url: `http://localhost:${port}/api/health`,
                  reuseExistingServer: !isCI,
                  timeout: 120_000,
              },
              {
                  // The interview server (Phase 2.4, tests/e2e/stub-server.ts):
                  // the stubbed model answers every call in-process, so a whole
                  // session runs with nothing sent anywhere. Production accepts
                  // AI_MODEL_STUB=1 only with APP_URL and NEXTAUTH_URL on a
                  // loopback address and no provider key; the refusal on a real
                  // host is production-refusal.spec.ts.
                  command: `npx next start -p ${STUB_PORT}`,
                  env: { ...serverEnv(STUB_BASE_URL), APP_URL: STUB_BASE_URL, AI_MODEL_STUB: '1', AI_DISABLED: '0' },
                  url: `${STUB_BASE_URL}/api/health`,
                  reuseExistingServer: !isCI,
                  timeout: 120_000,
              },
              {
                  // The EXPORTER (Phase 6.2, D39): the export queue's only consumer, from source (tsx, as `npm run
                  // exporter`), as production, beside the main server whose Exports page queues the builds. Production
                  // requires EPUBCheck's jar and a Chromium by name: CI's E2E job fetches the pinned jar into
                  // .tools/epubcheck (scripts/fetch-epubcheck.sh) and installs the headless shell. The specs build a
                  // DOCX and a Markdown bible, neither of which runs either tool.
                  name: 'exporter',
                  command: 'npx tsx scripts/exporter.ts',
                  env: {
                      ...serverEnv(`http://localhost:${port}`),
                      AI_DISABLED: '1',
                      NODE_ENV: 'production',
                      LOG_LEVEL: 'info',
                      EPUBCHECK_JAR: process.env.EPUBCHECK_JAR || path.resolve('.tools/epubcheck/epubcheck.jar'),
                      ...(exporterChromiumPath ? { EXPORT_CHROMIUM_PATH: exporterChromiumPath } : {}),
                      // 6.H-b (D42): production refuses to start without a working bubblewrap; CI fetches the pinned one.
                      ...(process.env.EXPORT_BWRAP_PATH ? { EXPORT_BWRAP_PATH: process.env.EXPORT_BWRAP_PATH } : {}),
                  },
                  wait: { stdout: /listening for exports/ },
                  stdout: 'pipe',
                  reuseExistingServer: !isCI,
                  timeout: 120_000,
              },
              {
                  // The research worker (Phase 2.6): a research run is a BullMQ
                  // job, so the stub server's runs need a worker. It runs from
                  // source (tsx, as `npm run worker`), as production, with the
                  // same stubbed model and loopback URLs as the stub server, so
                  // the run's gather turn is answered by the stub's fake web and
                  // nothing is sent anywhere. Ready when it logs that it listens.
                  name: 'worker',
                  command: 'npx tsx scripts/worker.ts',
                  env: { ...serverEnv(STUB_BASE_URL), APP_URL: STUB_BASE_URL, AI_MODEL_STUB: '1', AI_DISABLED: '0', NODE_ENV: 'production', LOG_LEVEL: 'info' },
                  wait: { stdout: /listening for jobs/ },
                  stdout: 'pipe',
                  reuseExistingServer: !isCI,
                  timeout: 120_000,
              },
          ],
});
