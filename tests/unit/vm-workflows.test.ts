/**
 * The VM check and VM apply workflows (7.4, D47): the only ways a run on GitHub reaches the VM. Dispatch only, from
 * main, behind the `production` environment (its secret, its approval), each picking from a FIXED list that is the
 * VM script's own; no free-text input reaches a shell, and the key is removed whatever happens. Neither is a CI check.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse } from 'yaml';

const ROOT = path.resolve(__dirname, '../..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

interface Input {
    type: string;
    options?: string[];
    required?: boolean;
}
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
    on: { workflow_dispatch: { inputs: Record<string, Input> } } & Record<string, unknown>;
    permissions: Record<string, string>;
    jobs: Record<string, { if?: string; environment?: string; permissions?: unknown; steps: Step[] }>;
}

/** The actions or checks a VM script's `case` accepts, read from the script itself. */
function scriptList(rel: string): string[] {
    const src = read(rel);
    const last = src.slice(src.lastIndexOf('case "'));
    return [...last.matchAll(/^\s{4}([a-z-]+)(?:\|[a-z-]+)*\)/gm)].map((m) => m[1]);
}

const WORKFLOWS = [
    { file: '.github/workflows/vm-check.yml', name: 'VM check', listInput: 'check', script: 'deploy/vm-check/remote.sh' },
    { file: '.github/workflows/vm-apply.yml', name: 'VM apply', listInput: 'action', script: 'deploy/vm-apply/remote.sh' },
];

describe.each(WORKFLOWS)('$file', ({ file, name, listInput, script }) => {
    const text = read(file);
    const wf = parse(text) as Workflow;
    const jobs = Object.values(wf.jobs);

    it('is dispatched by a person and nothing else, from main', () => {
        expect(wf.name).toBe(name);
        expect(Object.keys(wf.on)).toEqual(['workflow_dispatch']);
        expect(jobs).toHaveLength(1);
        expect(jobs[0].if).toBe("github.ref == 'refs/heads/main'");
    });

    it('runs in the `production` environment, which holds its key and its approval, and reads the repository only', () => {
        expect(jobs[0].environment).toBe('production');
        expect(wf.permissions).toEqual({ contents: 'read' });
        expect(jobs[0].permissions).toBeUndefined();
        expect(jobs[0].steps.find((s) => s.uses?.startsWith('actions/checkout@'))?.with).toMatchObject({ 'persist-credentials': false });
    });

    it('takes choices only, and its list is the VM script\'s own', () => {
        const inputs = wf.on.workflow_dispatch.inputs;
        for (const [k, input] of Object.entries(inputs)) expect([k, input.type]).toEqual([k, 'choice']);
        expect(inputs.environment_name.options!.slice().sort()).toEqual(['production', 'staging']);
        const list = inputs[listInput].options!;
        // every choice is an action the script takes; VM apply's `preflight` is an apply without CONFIRM
        const accepted = scriptList(script);
        for (const option of list) expect([option, option === 'preflight' || accepted.includes(option)]).toEqual([option, true]);
        if (listInput === 'check') expect(list.slice().sort()).toEqual(accepted.slice().sort());
    });

    it('passes every input to its shell through the environment, never by expression in the script', () => {
        for (const step of jobs[0].steps) expect(step.run ?? '').not.toMatch(/\$\{\{/);
    });

    it('uses one secret, the SSH key, pins the host key, and removes the key whatever happens', () => {
        expect([...new Set(text.match(/secrets\.[A-Z_]+/g))]).toEqual(['secrets.VM_SSH_PRIVATE_KEY']);
        expect(text).toContain('StrictHostKeyChecking=yes');
        expect(text).not.toMatch(/StrictHostKeyChecking=no|accept-new/);
        const last = jobs[0].steps[jobs[0].steps.length - 1];
        expect(last.if).toBe('always()');
        expect(last.run).toContain('rm -rf "$RUNNER_TEMP/ssh"');
    });
});

describe('VM apply', () => {
    const wf = parse(read('.github/workflows/vm-apply.yml')) as Workflow;
    const run = Object.values(wf.jobs)[0].steps.find((s) => s.name === 'Run the action')!;

    it('deploys the commit it was dispatched from, with the public log on, and applies only with CONFIRM=1 named', () => {
        expect(run.env).toMatchObject({ COMMIT: '${{ github.sha }}', APPLY_PUBLIC_LOG: '1' });
        expect(run.run).toContain('preflight) ACTION=apply CONFIRM=0 bash deploy/apply.sh');
        expect(run.run).toMatch(/apply\|rollback\|backup-now\|restore-drill\|retire-embeddings\) ACTION="\$ACTION_NAME" CONFIRM=1 bash deploy\/apply\.sh/);
    });

    it('shares one concurrency group with VM check: one hand on the VM at a time', () => {
        for (const f of ['.github/workflows/vm-apply.yml', '.github/workflows/vm-check.yml']) expect((parse(read(f)) as { concurrency: unknown }).concurrency).toEqual({ group: 'vm', 'cancel-in-progress': false });
    });
});

describe('ci.yml is untouched by the deployment', () => {
    it('keeps its eight job names, and no CI job reaches the VM', () => {
        const ci = parse(read('.github/workflows/ci.yml')) as { jobs: Record<string, { name: string }> };
        expect(Object.values(ci.jobs).map((j) => j.name)).toEqual(['Lint', 'Typecheck', 'Test', 'Build', 'Security', 'CodeQL', 'Docker', 'E2E']);
        expect(read('.github/workflows/ci.yml')).not.toMatch(/VM_SSH|deploy\/apply\.sh|environment:\s*production/);
    });
});
