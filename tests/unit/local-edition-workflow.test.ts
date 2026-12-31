/**
 * The `Local` workflow keeps its shape (Phase 10.3): the local edition's own tests over the PRODUCTION build, and the
 * integration files that depend on the edition in its test lane. It reads the repository and nothing more, holds no
 * secret, skips nothing, checks the lock before it installs, and is no required check: ci.yml is untouched by it.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse } from 'yaml';
import { REPO_ROOT, repoRelativeFiles } from '../helpers/repo-files';

const text = fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/local-edition.yml'), 'utf8');
const ci = parse(fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8')) as { jobs: Record<string, { name: string }> };
const packageJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const jestConfig = require(path.join(REPO_ROOT, 'jest.config.js')) as { projects: Array<{ displayName: string; testMatch: string[] }> };

interface Step {
    name?: string;
    uses?: string;
    run?: string;
    if?: string;
    env?: Record<string, string>;
    with?: Record<string, unknown>;
}
interface Workflow {
    name: string;
    on: { workflow_dispatch: null; push: { branches: string[]; paths: string[] }; pull_request: { paths: string[] } };
    permissions: Record<string, string>;
    jobs: Record<string, { name: string; 'runs-on': string; 'timeout-minutes': number; permissions?: unknown; env: Record<string, string>; steps: Step[] }>;
}
const wf = parse(text) as Workflow;
const job = wf.jobs['local-edition'];
const runs = job.steps.map((s) => s.run ?? '');
const at = (re: RegExp) => {
    const i = runs.findIndex((r) => re.test(r));
    expect([String(re), i >= 0]).toEqual([String(re), true]);
    return i;
};

it('is named Local, one job on Linux, under a name no job of ci.yml has', () => {
    expect(wf.name).toBe('Local');
    expect(Object.keys(wf.jobs)).toEqual(['local-edition']);
    expect(job['runs-on']).toBe('ubuntu-latest');
    expect(job['timeout-minutes']).toBeLessThanOrEqual(60);
    expect(Object.values(ci.jobs).map((j) => j.name)).not.toContain(job.name);
    expect(JSON.stringify(ci)).not.toMatch(/local-edition|test:local|INKQUISITOR_EDITION/);
});

it('reads the repository and nothing more: no secret, nothing uploaded, no token kept', () => {
    expect(wf.permissions).toEqual({ contents: 'read' });
    expect(job.permissions).toBeUndefined();
    expect(job.steps.find((s) => s.uses?.startsWith('actions/checkout@'))?.with).toEqual({ 'persist-credentials': false });
    expect(text).not.toMatch(/\bsecrets\.|\bvars\.|GITHUB_TOKEN|github\.token|upload-artifact|pull_request_target/);
});

it('lets nothing pass by not running: no condition, no swallowed failure', () => {
    expect(text).not.toMatch(/continue-on-error|\|\| true|set \+e/);
    expect(job.steps.filter((s) => s.if !== undefined)).toEqual([]);
});

it('runs by hand and when what it judges changes: each path it names is a file or a folder git lists', () => {
    expect(Object.keys(wf.on).sort()).toEqual(['pull_request', 'push', 'workflow_dispatch']);
    expect(wf.on.push.branches).toEqual(['main']);
    expect(wf.on.push.paths).toEqual(wf.on.pull_request.paths);
    expect(wf.on.push.paths).toEqual(expect.arrayContaining(['src/lib/edition.ts', 'src/lib/startup-checks.ts', 'src/lib/ai/model-stub.ts', 'src/lib/auth/social-providers.ts', 'src/lib/interview/pack-records-config.ts', 'tests/local/**', 'scripts/tool-host.ts', 'src/app-layer/tool-host/**', 'src/components/engine/**', 'src/components/assets/**', 'src/lib/game/**', 'src/components/tools/**', 'src/lib/tools/**']));
    const files = repoRelativeFiles();
    expect(wf.on.push.paths.filter((p) => !files.some((f) => f === p || (p.endsWith('/**') && f.startsWith(p.slice(0, -2)))))).toEqual([]);
});

it('checks the lock before it installs, builds for production, then runs the local project and the integration files', () => {
    const order = [at(/^node scripts\/check-lock\.js$/), at(/^npm ci$/), at(/^npm run migrate:deploy$/), at(/^npm run build$/), at(/^npm run test:local$/), at(/^npx playwright install --only-shell chromium$/), at(/^npm run test:local:browser$/), at(/^npm run test:integration -- /)];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(runs.filter((r) => /\bnpm (?:ci|install|i)\b/.test(r))).toEqual(['npm ci']);
});

it('runs the integration files as the local edition in its test lane, and the servers of tests/local name their own', () => {
    const step = job.steps[at(/^npm run test:integration -- /)];
    expect(step.env).toEqual({ INKQUISITOR_EDITION: 'local', INKQUISITOR_LOCAL_TEST_LANE: '1' });
    // nowhere else: the build is the hosted service's too, and tests/local says for each server what it is
    expect(JSON.stringify({ ...job, steps: job.steps.filter((s) => s !== step) })).not.toMatch(/INKQUISITOR_/);
    const named = step.run!.trim().split(/\s+/).slice(4);
    expect(named.length).toBeGreaterThanOrEqual(5);
    const files = new Set(repoRelativeFiles());
    expect(named.filter((f) => !/^tests\/integration\/.*\.test\.ts$/.test(f) || !files.has(f))).toEqual([]);
});

it('`test:local` is the Jest project over tests/local, which `npm test` does not run', () => {
    expect(packageJson.scripts['test:local']).toBe('jest --selectProjects local --runInBand');
    expect(packageJson.scripts.test).toBe('jest --selectProjects unit rendered');
    expect(jestConfig.projects.find((p) => p.displayName === 'local')?.testMatch).toEqual(['<rootDir>/tests/local/**/*.test.ts?(x)']);
    expect(repoRelativeFiles().filter((f) => f.startsWith('tests/local/') && f.endsWith('.test.ts')).length).toBeGreaterThan(0);
});

it('`test:local:browser` is Playwright over tests/local/browser, which Jest does not take', () => {
    expect(packageJson.scripts['test:local:browser']).toBe('playwright test --config tests/local/browser/playwright.config.ts');
    expect(repoRelativeFiles().filter((f) => f.startsWith('tests/local/browser/')).filter((f) => /\.test\.tsx?$/.test(f))).toEqual([]);
    expect(repoRelativeFiles()).toEqual(expect.arrayContaining(['tests/local/browser/assets.spec.ts', 'tests/local/browser/engine.spec.ts', 'tests/local/browser/tools.spec.ts']));
});

it('runs every action by full commit SHA with its release in a comment, and Postgres from the repository’s Dockerfile', () => {
    const uses = text.split('\n').filter((l) => /^\s*(-\s+)?uses:/.test(l));
    expect(uses.length).toBeGreaterThanOrEqual(4);
    for (const l of uses) expect(l.replace(/^\s*-?\s*/, '')).toMatch(/^uses: [a-z0-9-]+\/[a-z0-9-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
    expect(job.steps.find((s) => s.uses?.startsWith('docker/build-push-action@'))?.with).toMatchObject({ file: 'deploy/postgres/Dockerfile', push: false, load: true });
    expect(text).toMatch(/redis:7[^\s]*@sha256:[0-9a-f]{64}/);
});
