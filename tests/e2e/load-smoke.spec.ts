import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';
import { STUB_BASE_URL } from './stub-server';

/**
 * The HTTP load test's smoke (Phase 7.H-b, 7.H item 3): the harness (`npm run load:http`, scripts/load-test/) driven
 * at five authors against the stub server (the production build with the test sign-in and the stubbed model, both
 * loopback-only), so every pull request proves the harness still walks the product end to end. The owner runs it at a
 * hundred (docs/operations/load-test.md); this only proves it runs and judges.
 */
const run = promisify(execFile);

test('the load-test harness walks five authors through the product and passes', async () => {
    test.setTimeout(180_000);
    const out = path.join(mkdtempSync(path.join(tmpdir(), 'load-smoke-')), 'report.json');
    await run('npx', ['tsx', 'scripts/load-test/run.ts', '--target', STUB_BASE_URL, '--authors', '5', '--ramp-seconds', '1', '--out', out], { timeout: 170_000 });
    const report = JSON.parse(readFileSync(out, 'utf8'));
    expect(report).toMatchObject({ format: 'inkquisitor-load-test/1', authors: 5, authorsCompleted: 5, problems: [] });
    expect(report.streams.completed).toBeGreaterThanOrEqual(5);
    for (const step of ['sign-in', 'create-book', 'read-board', 'save-fields', 'interview-stream', 'answer', 'save-scene-text', 'search']) {
        expect(report.steps[step].ok).toBeGreaterThan(0);
    }
});

test('the harness refuses a target that is not loopback, and the production host whatever the flags', async () => {
    for (const args of [['--target', 'https://load.example.test'], ['--target', 'https://prosveta.club', '--allow-remote']]) {
        const failed = await run('npx', ['tsx', 'scripts/load-test/run.ts', ...args], { timeout: 60_000 }).then(
            () => null,
            (err: { code?: number; stderr?: string }) => err,
        );
        expect(failed?.code).toBe(2);
        expect(failed?.stderr).toMatch(/refusing the target/);
    }
});
