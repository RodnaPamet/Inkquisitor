/**
 * The `Launch check` workflow keeps its shape (owner decision 2026-12-10, D45): a person dispatches it, it reads the
 * repository only (`contents: read`, a checkout that keeps no credential), it holds no secret and reads no env file,
 * and it runs the launch checklist with `--no-config`, so the CONFIG gates are NOT CHECKED and the run never says the
 * product is ready for launch. It is no CI check: no push, pull request or schedule triggers it, and ci.yml is
 * untouched by it.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse } from 'yaml';

const file = path.resolve(__dirname, '../../.github/workflows/launch-check.yml');
const text = fs.readFileSync(file, 'utf8');

interface Step {
    name?: string;
    uses?: string;
    run?: string;
    env?: Record<string, string>;
    with?: Record<string, unknown>;
}
interface Workflow {
    name: string;
    on: Record<string, unknown> | string;
    permissions: Record<string, string>;
    env?: Record<string, string>;
    jobs: Record<string, { name: string; permissions?: unknown; steps: Step[]; env?: Record<string, string> }>;
}

const wf = parse(text) as Workflow;
const jobs = Object.values(wf.jobs);

describe('.github/workflows/launch-check.yml', () => {
    it('is named Launch check, with one job', () => {
        expect(wf.name).toBe('Launch check');
        expect(Object.keys(wf.jobs)).toEqual(['launch-check']);
    });

    it('runs only when a person dispatches it: no push, pull request or schedule, and no inputs', () => {
        expect(wf.on).toEqual({ workflow_dispatch: null });
    });

    it('reads the repository and nothing more: contents read at the top, no job widens it', () => {
        expect(wf.permissions).toEqual({ contents: 'read' });
        for (const job of jobs) expect(job.permissions).toBeUndefined();
        const checkout = jobs[0].steps.find((s) => s.uses?.startsWith('actions/checkout@'))!;
        expect(checkout.with).toMatchObject({ 'persist-credentials': false });
        // the trademark gate asks whether the reviewed commit is an ancestor of HEAD: a shallow clone cannot answer
        expect(checkout.with).toMatchObject({ 'fetch-depth': 0 });
    });

    it('holds no secret and no repository variable, and uploads nothing', () => {
        expect(text).not.toMatch(/\bsecrets\./);
        expect(text).not.toMatch(/\bvars\./);
        expect(text).not.toMatch(/GITHUB_TOKEN|github\.token/);
        for (const step of jobs[0].steps) expect(step.uses ?? '').not.toMatch(/upload-artifact|download-artifact/);
    });

    it('runs the checklist with --no-config and never with an env file', () => {
        const runs = jobs[0].steps.map((s) => s.run ?? '').filter((r) => r.includes('launch:check'));
        expect(runs).toEqual(['npm run launch:check -- --no-config']);
        for (const step of jobs[0].steps) {
            expect(step.run ?? '').not.toMatch(/--env-file|\.env\b/);
            expect(step.env).toBeUndefined();
        }
    });
});
