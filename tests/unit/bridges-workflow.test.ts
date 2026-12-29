/**
 * The `Bridges` workflow keeps its shape (Phase 14.2): every folder under bridges/ that holds Python has its style, its
 * types and its tests checked with no tool started, by checkers pinned by hash. It reads the repository and nothing more,
 * holds no secret, lets nothing pass by not running, and is no required check yet.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse } from 'yaml';
import { REPO_ROOT, repoRelativeFiles } from '../helpers/repo-files';

const read = (file: string) => fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');
const text = read('.github/workflows/bridges.yml');
const ci = parse(read('.github/workflows/ci.yml')) as { jobs: Record<string, { name: string }> };

interface Step {
    name?: string;
    uses?: string;
    run?: string;
    if?: string;
    with?: Record<string, unknown>;
}
interface Workflow {
    name: string;
    on: { workflow_dispatch: null; push: { branches: string[]; paths: string[] }; pull_request: { paths: string[] } };
    permissions: Record<string, string>;
    jobs: Record<string, { name: string; if?: string; 'runs-on': string; 'timeout-minutes': number; permissions?: unknown; steps: Step[] }>;
}
const wf = parse(text) as Workflow;
const job = wf.jobs.bridges;
const runs = job.steps.map((s) => s.run ?? '').filter(Boolean);

it('is named Bridges, one job on Linux, under a name no job of ci.yml has', () => {
    expect(wf.name).toBe('Bridges');
    expect(Object.keys(wf.jobs)).toEqual(['bridges']);
    expect([job['runs-on'], job.if]).toEqual(['ubuntu-latest', undefined]);
    expect(job['timeout-minutes']).toBeLessThanOrEqual(15);
    expect(Object.values(ci.jobs).map((j) => j.name)).not.toContain(job.name);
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

it('runs by hand and when a bridge or this workflow changes', () => {
    expect(Object.keys(wf.on).sort()).toEqual(['pull_request', 'push', 'workflow_dispatch']);
    expect(wf.on.push.branches).toEqual(['main']);
    expect(wf.on.push.paths).toEqual(['bridges/**', '.github/workflows/bridges.yml']);
    expect(wf.on.pull_request.paths).toEqual(wf.on.push.paths);
});

it('checks every folder of bridges/ that holds Python, in both of its steps, and starts no tool', () => {
    const withPython = [...new Set(repoRelativeFiles().filter((f) => /^bridges\/[^/]+\/.+\.pyi?$/.test(f)).map((f) => f.split('/')[1]))].sort();
    expect(withPython).toContain('blender');
    const loops = runs.flatMap((r) => [...r.matchAll(/^for bridge in ([a-z ]+); do$/gm)].map((m) => m[1].split(' ').sort()));
    expect(loops).toEqual([withPython, withPython]);
    expect(runs.slice(1)).toEqual([
        expect.stringMatching(/\n {2}\(cd "bridges\/\$bridge" && ruff check \. && ruff format --check \. && mypy\)\ndone\n$/),
        expect.stringMatching(/\n {2}\(cd "bridges\/\$bridge" && pytest\)\ndone\n$/),
    ]);
    // a bare `pytest` is the tests that need no tool, and `mypy` reads the runner and the tests, strictly
    const settings = read('bridges/blender/pyproject.toml');
    expect(settings).toMatch(/^testpaths = \["tests\/unit"\]$/m);
    expect(settings).toMatch(/^strict = true$/m);
    expect(settings).toMatch(/^files = \["runner", "tests"\]$/m);
});

it('installs the checkers by hash, on the Python inside Blender, and takes nothing else', () => {
    expect(job.steps.find((s) => s.uses?.startsWith('actions/setup-python@'))?.with).toEqual({ 'python-version': '3.13' });
    expect(runs.filter((r) => /\b(?:pip|apt|apt-get|curl|npm)\b/.test(r))).toEqual(['python -m pip install --require-hashes --only-binary :all: -r bridges/checks.lock\n']);
    const lock = read('bridges/checks.lock');
    for (const tool of ['mypy', 'numpy', 'pytest', 'ruff']) expect(lock).toMatch(new RegExp(`^${tool}==\\S+.*\\\\$`, 'm'));
    const packages = lock.split(/^(?=[a-z0-9])/im).filter((p) => /^[a-z0-9]/i.test(p));
    expect(packages.filter((p) => !/--hash=sha256:[0-9a-f]{64}/.test(p))).toEqual([]);
});

it('runs every action by full commit SHA with its release in a comment', () => {
    const uses = text.split('\n').filter((l) => /^\s*(-\s+)?uses:/.test(l));
    expect(uses).toHaveLength(2);
    for (const l of uses) expect(l.replace(/^\s*-?\s*/, '')).toMatch(/^uses: actions\/[a-z0-9-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
});
