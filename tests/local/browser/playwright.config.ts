import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { localServerEnv } from '../../helpers/local-server';
import { REPO_ROOT } from '../../helpers/repo-files';

/**
 * The LOCAL (desktop) edition in a browser (Phase 13.2): tests/local/browser, for the pages the hosted service has not
 * got, so that the root's `playwright.config.ts`, which starts that service, cannot open them. The same production build
 * (`npm run build` first), started as the desktop application will start it, in the edition's test lane, with the tool host
 * beside it from source. `npm run test:local:browser`; the Local workflow runs it.
 *
 * LOCAL_E2E_PORT moves the port. PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH: as the root's config has it.
 */
const port = Number(process.env.LOCAL_E2E_PORT || 3110);
const baseURL = `http://localhost:${port}`;
const chromium = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;

/** WebGL in software (14.5): a runner has no graphics card, and Chromium draws on the processor only where it is told to. */
const DRAWS_WITHOUT_A_CARD = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

// One folder for the server and the tool host. This file is read again by each worker, which finds it named already.
process.env.LOCAL_E2E_APP_DATA ||= fs.mkdtempSync(path.join(os.tmpdir(), 'inkq-local-browser-'));
// Every spec signs up an account of its own, and the sign-in tier allows one address ten sign-in starts in fifteen minutes
// (`LOGIN_LIMIT`): an eleventh spec was refused and stayed on /signup. As the hosted E2E servers (`tests/e2e/server-env.ts`),
// these run with the rate-limit tiers off unless the shell turns them on.
const env = localServerEnv(port, process.env.LOCAL_E2E_APP_DATA, { INKQUISITOR_LOCAL_TEST_LANE: '1', AUTH_TEST_SIGN_IN: '1', AI_MODEL_STUB: '1', RATE_LIMIT_ENABLED: process.env.RATE_LIMIT_ENABLED || '0' }) as Record<string, string>;

export default defineConfig({
    testDir: '.',
    outputDir: path.join(REPO_ROOT, 'test-results/local'),
    globalTeardown: './global-teardown.ts',
    // One tool host, one run at a time.
    workers: 1,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
    reporter: 'list',
    use: { baseURL, trace: 'retain-on-failure' },
    projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: { args: DRAWS_WITHOUT_A_CARD, ...(chromium ? { executablePath: chromium } : {}) } } }],
    webServer: [
        // By NAME, never `-H 127.0.0.1` (dast.yml says why).
        { name: 'local server', cwd: REPO_ROOT, command: `node node_modules/next/dist/bin/next start -H localhost -p ${port}`, env, url: `${baseURL}/api/health`, reuseExistingServer: false, timeout: 120_000 },
        { name: 'tool host', cwd: REPO_ROOT, command: 'node --import tsx scripts/tool-host.ts', env: { ...env, LOG_LEVEL: 'info' }, wait: { stdout: /tool host ready/ }, reuseExistingServer: false, timeout: 120_000, gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 } },
    ],
});
