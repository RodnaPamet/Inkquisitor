/**
 * The `Windows checkout` workflow keeps its shape (Phase 10.1): a Windows runner whose Git rewrites line endings, as Git
 * for Windows is installed, checks the repository out and finds every migration byte for byte as git stored it. It is no
 * required check, holds no secret and reads the repository only. What it proves is acted out on Linux in
 * tests/unit/line-endings.test.ts; this is the same proof on the system itself.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse } from 'yaml';
import { REPO_ROOT, repoRelativeFiles } from '../helpers/repo-files';

const text = fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/windows-checkout.yml'), 'utf8');
const ci = fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8');

interface Workflow {
    name: string;
    on: { workflow_dispatch: null; push: { branches: string[]; paths: string[] }; pull_request: { paths: string[] } };
    permissions: Record<string, string>;
    jobs: Record<string, { name: string; 'runs-on': string; 'timeout-minutes': number; permissions?: unknown; steps: Array<{ uses?: string; run?: string; with?: Record<string, unknown> }> }>;
}
const wf = parse(text) as Workflow;
const job = wf.jobs['windows-checkout'];
const steps = job.steps.map((s) => (s.uses === undefined ? `run: ${s.run}` : `uses: ${s.uses}`));

it('is one job on Windows, under a name no job of ci.yml has', () => {
    expect(Object.keys(wf.jobs)).toEqual(['windows-checkout']);
    expect(job['runs-on']).toBe('windows-latest');
    expect(job['timeout-minutes']).toBeLessThanOrEqual(20);
    expect(ci).not.toContain('windows');
    expect(Object.values((parse(ci) as { jobs: Record<string, { name: string }> }).jobs).map((j) => j.name)).not.toContain(job.name);
});

it('reads the repository and nothing more, with no secret', () => {
    expect(wf.permissions).toEqual({ contents: 'read' });
    expect(job.permissions).toBeUndefined();
    expect(job.steps.find((s) => s.uses?.startsWith('actions/checkout@'))?.with).toEqual({ 'persist-credentials': false });
    // nothing is uploaded, npm's cache included: it would take room the required checks' own caches use
    expect(job.steps.find((s) => s.uses?.startsWith('actions/setup-node@'))?.with).toEqual({ 'node-version': '${{ env.NODE_VERSION }}' });
    expect(text).not.toMatch(/\bsecrets\.|\bvars\.|GITHUB_TOKEN|github\.token|upload-artifact|pull_request_target|continue-on-error/);
});

it('turns autocrlf on before the checkout, compares every migration with git’s blob, and runs the licence test', () => {
    expect(steps).toEqual([
        'run: git config --global core.autocrlf true',
        'uses: actions/checkout@v7',
        'uses: actions/setup-node@v7',
        'run: node scripts/compare-checkout.js',
        'run: node scripts/check-lock.js',
        'run: npm ci',
        'run: npx jest tests/unit/licence.test.ts --selectProjects unit',
    ]);
});

it('runs by hand, and when what it judges changes: each path it names is a file or a folder git lists', () => {
    expect(Object.keys(wf.on).sort()).toEqual(['pull_request', 'push', 'workflow_dispatch']);
    expect(wf.on.push.branches).toEqual(['main']);
    expect(wf.on.push.paths).toEqual(wf.on.pull_request.paths);
    expect(wf.on.push.paths).toEqual(expect.arrayContaining(['.gitattributes', 'prisma/migrations/**', 'LICENSE']));
    const files = repoRelativeFiles();
    expect(wf.on.push.paths.filter((p) => !files.some((f) => f === p || (p.endsWith('/**') && f.startsWith(p.slice(0, -2)))))).toEqual([]);
});
