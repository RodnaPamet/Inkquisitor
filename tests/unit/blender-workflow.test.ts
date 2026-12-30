/**
 * The `Blender` workflow keeps its shape (Phase 14.2): the runner in a real Blender, as the `bpy` wheel when the bridge
 * changes and as the program in bubblewrap every night. Each download is pinned by hash and checked before it is used,
 * the job reads the repository and leaves nothing but the night's engine record and its pictures, no test is skipped, and neither job is a
 * required check.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parse } from 'yaml';
import { REPO_ROOT, repoRelativeFiles } from '../helpers/repo-files';

const read = (file: string) => fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');
const text = read('.github/workflows/blender.yml');
const ci = parse(read('.github/workflows/ci.yml')) as { jobs: Record<string, { name: string }> };

interface Step {
    name?: string;
    uses?: string;
    run?: string;
    if?: string;
    env?: Record<string, string>;
    with?: Record<string, string>;
}
interface Workflow {
    name: string;
    on: { workflow_dispatch: null; schedule: Array<{ cron: string }>; pull_request: { paths: string[] } };
    permissions: Record<string, string>;
    jobs: Record<'wheel' | 'program', { name: string; if: string; 'runs-on': string; 'timeout-minutes': number; permissions?: unknown; steps: Step[] }>;
}
const wf = parse(text) as Workflow;
const jobs = Object.values(wf.jobs);
const stepOf = (run: string) => wf.jobs.program.steps.find((s) => s.run?.startsWith(run));
const runsOf = (job: { steps: Step[] }) => job.steps.map((s) => s.run ?? '').filter(Boolean);

it('is named Blender: the wheel for a change, the program every night, and both by hand', () => {
    expect(wf.name).toBe('Blender');
    expect(Object.keys(wf.jobs)).toEqual(['wheel', 'program']);
    expect(Object.keys(wf.on).sort()).toEqual(['pull_request', 'schedule', 'workflow_dispatch']);
    expect(wf.on.schedule).toEqual([{ cron: expect.stringMatching(/^\d+ \d+ \* \* \*$/) }]);
    expect(wf.jobs.wheel.if).toBe("github.event_name != 'schedule'");
    expect(wf.jobs.program.if).toBe("github.event_name != 'pull_request'");
    for (const job of jobs) {
        expect(job['runs-on']).toBe('ubuntu-latest');
        expect(job['timeout-minutes']).toBeLessThanOrEqual(60);
        expect(Object.values(ci.jobs).map((j) => j.name)).not.toContain(job.name);
    }
});

it('runs when the bridge, a script it fetches with or this file changes: each a path git lists', () => {
    expect(wf.on.pull_request.paths).toEqual(['bridges/blender/**', 'scripts/fetch-bpy.sh', 'scripts/fetch-blender.sh', '.github/workflows/blender.yml']);
    const files = repoRelativeFiles();
    expect(wf.on.pull_request.paths.filter((p) => !files.some((f) => f === p || (p.endsWith('/**') && f.startsWith(p.slice(0, -2)))))).toEqual([]);
});

it('reads the repository and nothing more: no secret, nothing uploaded but the record of the night and its pictures, no token kept', () => {
    expect(wf.permissions).toEqual({ contents: 'read' });
    for (const job of jobs) {
        expect(job.permissions).toBeUndefined();
        expect(job.steps.find((s) => s.uses?.startsWith('actions/checkout@'))?.with).toEqual({ 'persist-credentials': false });
    }
    expect(text).not.toMatch(/\bsecrets\.|\bvars\.|GITHUB_TOKEN|github\.token|pull_request_target/);
    const uploads = jobs.flatMap((j) => j.steps).filter((s) => s.uses?.startsWith('actions/upload-artifact@'));
    expect(uploads.map((s) => s.with)).toEqual([
        { name: 'blender-engine-record', path: 'engine-record', 'if-no-files-found': 'error', 'retention-days': 30 },
        { name: 'blender-engine-pictures', path: 'engine-pictures', 'if-no-files-found': 'error', 'retention-days': 30 },
    ]);
    // one action at one commit for both, the last two steps of the program's job, the record first
    expect(new Set(uploads.map((s) => s.uses)).size).toBe(1);
    expect(wf.jobs.program.steps.slice(-2)).toEqual(uploads);
    expect(text.split('\n').filter((l) => l.includes('actions/upload-artifact@')).map((l) => l.trim())).toEqual(Array(2).fill(`- uses: ${uploads[0].uses} # v7.0.2`));
});

it('lets nothing pass by not running: no step has a condition, no failure is swallowed, no test is ever skipped', () => {
    expect(text).not.toMatch(/continue-on-error|\|\| true|set \+e/);
    expect(jobs.flatMap((j) => j.steps).filter((s) => s.if !== undefined)).toEqual([]);
    const tests = repoRelativeFiles().filter((f) => /^bridges\/blender\/tests\/.*\.py$/.test(f));
    expect(tests.length).toBeGreaterThan(5);
    expect(tests.filter((f) => /\b(?:skip|skipif|importorskip|xfail)\b/.test(read(f)))).toEqual([]);
});

it('runs every test there is, over the two jobs', () => {
    const folders = [...new Set(repoRelativeFiles().map((f) => /^bridges\/blender\/(tests\/[^/]+)\/test_[^/]+\.py$/.exec(f)?.[1]).filter((f) => f !== undefined))].sort();
    expect(folders).toEqual(['tests/blender', 'tests/program', 'tests/unit']);
    expect(runsOf(wf.jobs.wheel).at(-1)).toBe('cd bridges/blender && pytest tests/unit tests/blender');
    expect(runsOf(wf.jobs.program)).toContain('cd bridges/blender && pytest tests/blender tests/program');
    // the program's tests take the program and the sandbox by these two names, and the wheel's must not have them
    expect(stepOf('cd bridges/blender && pytest')?.env).toEqual({ INK_BLENDER: '${{ github.workspace }}/.tools/blender/blender', INK_BWRAP: '${{ github.workspace }}/.tools/bubblewrap/usr/bin/bwrap' });
    expect(JSON.stringify(wf.jobs.wheel)).not.toContain('INK_BLENDER');
});

it('drives our own adapter on that Blender, and makes the record of the night as the nightly job', () => {
    const runs = runsOf(wf.jobs.program);
    expect(runs.slice(runs.indexOf('node scripts/check-lock.js'))).toEqual([
        'node scripts/check-lock.js',
        'npm ci',
        'npm run test:blender -- --ci',
        'PATH="$GITHUB_WORKSPACE/.tools/blender:$PATH" npm run engine:record -- --tool blender --role NIGHTLY_JOB --pictures engine-pictures',
        "mkdir engine-record && git ls-files -z --others --exclude-standard -- docs/engine-records | xargs -0 -I '{}' cp '{}' engine-record/",
    ]);
    const bwrap = '${{ github.workspace }}/.tools/bubblewrap/usr/bin/bwrap';
    expect(stepOf('npm run test:blender')?.env).toEqual({ INK_BLENDER: '${{ github.workspace }}/.tools/blender/blender', EXPORT_BWRAP_PATH: bwrap });
    expect(stepOf('PATH=')?.env).toEqual({ EXPORT_BWRAP_PATH: bwrap });
    const tests = repoRelativeFiles().filter((f) => /^tests\/blender\/.*\.ts$/.test(f));
    expect(tests.length).toBeGreaterThan(0);
    expect(tests.filter((f) => /\.skip\b|\bxit\b|\btodo\b/.test(read(f)))).toEqual([]);
});

it('asks for the libraries by name before it starts Blender', () => {
    for (const job of jobs) {
        const at = runsOf(job).findIndex((r) => r.startsWith('bash bridges/blender/check-libs.sh '));
        expect(at).toBeGreaterThan(0);
        expect(runsOf(job)[at + 1]).toMatch(/^cd bridges\/blender && pytest /);
    }
});

it('fetches both forms of one version, pinned by the hashes the proof recorded, and unpacks nothing it has not checked', () => {
    const wheel = read('scripts/fetch-bpy.sh');
    const program = read('scripts/fetch-blender.sh');
    const proof = read('docs/game/research/blender-runner-proof.md');
    const pin = (script: string, name: string) => new RegExp(`^${name}=(\\S+)$`, 'm').exec(script)?.[1];
    expect(pin(wheel, 'BPY_VERSION')).toBe(pin(program, 'BLENDER_VERSION'));
    for (const sha of [pin(wheel, 'BPY_SHA256'), pin(program, 'BLENDER_SHA256')]) {
        expect(sha).toMatch(/^[0-9a-f]{64}$/);
        expect(proof).toContain(sha);
    }
    expect(program.indexOf('sha256sum -c -')).toBeGreaterThan(0);
    expect(program.indexOf('tar -xJf')).toBeGreaterThan(program.indexOf('sha256sum -c -'));
});

const BLENDER = /^BLENDER_VERSION=(\S+)$/m.exec(read('scripts/fetch-blender.sh'))?.[1] ?? '';
const ARCHIVE = `blender-${BLENDER}-linux-x64.tar.xz`;

/**
 * The script itself, with a `curl` of our own in front of the real one: Blender's server refuses, as it refuses a GitHub
 * runner, and every other server gives a file that is not Blender. `given` is what a server hands over.
 */
function fetchWith(given: string, kept?: string) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fetch-blender-'));
    try {
        const bin = path.join(dir, 'bin');
        const asked = path.join(dir, 'asked.txt');
        const downloads = path.join(dir, 'kept');
        fs.mkdirSync(bin);
        fs.mkdirSync(downloads);
        fs.writeFileSync(asked, '');
        fs.writeFileSync(
            path.join(bin, 'curl'),
            [
                '#!/usr/bin/env bash',
                'url="${!#}"',
                `printf '%s\\n' "$*" >> '${asked}'`,
                'case "$url" in https://download.blender.org/*) exit 22 ;; esac',
                'out=""',
                'while [ $# -gt 0 ]; do if [ "$1" = "-o" ]; then out="$2"; fi; shift; done',
                `printf '%s' '${given}' > "$out"`,
                '',
            ].join('\n'),
            { mode: 0o755 },
        );
        const archive = ARCHIVE;
        if (kept !== undefined) fs.writeFileSync(path.join(downloads, archive), kept);
        const run = spawnSync('bash', [path.join(REPO_ROOT, 'scripts/fetch-blender.sh'), path.join(dir, 'out', 'blender'), downloads], {
            env: { PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}`, NODE_ENV: 'test' },
            encoding: 'utf8',
        });
        return {
            status: run.status,
            said: run.stderr,
            calls: fs.readFileSync(asked, 'utf8').split('\n').filter(Boolean),
            unpacked: fs.existsSync(path.join(dir, 'out', 'blender')),
            left: fs.readdirSync(downloads),
        };
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

it('asks the next server when one refuses, each over HTTPS for the same file, and unpacks nothing that is not the pinned file', () => {
    const program = read('scripts/fetch-blender.sh');
    const servers = /^SERVERS=\(\n([\s\S]*?)\n\)$/m.exec(program)?.[1].split('\n').map((l) => l.trim()) ?? [];
    expect(BLENDER).toMatch(/^\d+\.\d+\.\d+$/);
    expect(servers.length).toBeGreaterThan(2);
    expect(servers[0]).toBe('https://download.blender.org');
    for (const s of servers) expect(s).toMatch(/^https:\/\/[a-z0-9.-]+(?:\/[a-z0-9/-]+)?$/);
    expect(new Set(servers).size).toBe(servers.length);

    const run = fetchWith('not blender');
    // Blender's own server refused, and that did not end it: every server after it was asked, in the order of the list.
    expect(run.calls.map((c) => c.split(' ').pop())).toEqual(servers.map((s) => `${s}/release/Blender${BLENDER.split('.').slice(0, 2).join('.')}/${ARCHIVE}`));
    for (const c of run.calls) expect(c).toContain("--proto =https --proto-redir =https");
    // What they gave is not the file: nothing is kept, nothing unpacked, and the job fails.
    expect(run.status).toBe(1);
    expect(run.said).toContain('no server gave');
    expect(run.said).toContain('https://download.blender.org did not give the file');
    expect(run.said).toContain(`what ${servers[1]} gave is not the file this script names`);
    expect(run.unpacked).toBe(false);
    expect(run.left).toEqual([]);
});

it('does not trust a file its cache kept: one that is not the pinned file is removed and fetched again', () => {
    const run = fetchWith('still not blender', 'something a cache kept');
    expect(run.said).toContain(`the kept ${ARCHIVE} is not the file this script names`);
    expect(run.calls.length).toBeGreaterThan(1);
    expect(run.status).toBe(1);
    expect(run.unpacked).toBe(false);
    expect(run.left).toEqual([]);
});

it('installs by hash alone, names its Python, and keeps only the two downloads in a cache', () => {
    const installs = runsOf(wf.jobs.wheel).concat(runsOf(wf.jobs.program)).flatMap((r) => r.split('\n')).filter((l) => /\bpip install\b/.test(l));
    expect(installs).toEqual([
        'python -m pip install --require-hashes --only-binary :all: -r bridges/blender/requirements.lock',
        'python -m pip install --no-deps --no-index .tools/bpy/bpy-*.whl',
        'python -m pip install --require-hashes --only-binary :all: -r bridges/checks.lock',
    ]);
    expect(text).not.toMatch(/\bapt(?:-get)?\b|\bcurl\b|\bwget\b/);
    for (const job of jobs) expect(job.steps.find((s) => s.uses?.startsWith('actions/setup-python@'))?.with).toEqual({ 'python-version': '3.13' });
    const caches = jobs.map((j) => j.steps.find((s) => s.uses?.startsWith('actions/cache@'))?.with);
    expect(caches).toEqual([
        { path: '.tools/bpy', key: "bpy-${{ hashFiles('scripts/fetch-bpy.sh') }}" },
        { path: '.tools/downloads', key: "blender-${{ hashFiles('scripts/fetch-blender.sh') }}" },
    ]);
});

it('runs every action by full commit SHA with its release in a comment', () => {
    const uses = text.split('\n').filter((l) => /^\s*(-\s+)?uses:/.test(l));
    expect(uses).toHaveLength(9);
    for (const l of uses) expect(l.replace(/^\s*-?\s*/, '')).toMatch(/^uses: actions\/[a-z0-9-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
});
