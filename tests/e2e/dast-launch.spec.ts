import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { parse } from 'yaml';
import { serverEnv } from './server-env';

/**
 * The nightly DAST scan's sign-in, against a server started EXACTLY as `.github/workflows/dast.yml` starts it.
 *
 * From #139 (the entry redirects, #121) until the launch changed, every nightly run stopped at
 * `.zap/sign-in-and-seed.sh`'s "the sign-in made no workspace": the workflow bound `next start -H 127.0.0.1`, and
 * Next writes any loopback host in the proxy's URLs as `localhost`, so every rewrite the proxy made named another
 * origin than the server's and was proxied back to the server over HTTP as a new request. The entry rewrite reached
 * `/api/entry` without the header the proxy alone sets, and a signed-in `/` answered 404. This suite's own server is
 * started with no `-H` and never saw it.
 *
 * So the launch is READ from the workflow (its `next start` flags, `NODE_OPTIONS` and `GAME`, only the port moved), and the
 * workflow's sign-in step itself is run against it: it must get the 307 to its workspace and seed the scan.
 */

const DAST_PORT = Number(process.env.E2E_PORT || 3100) + 3;

interface Launch {
    readonly base: string;
    readonly args: readonly string[];
    readonly nodeOptions: string | undefined;
    readonly game: string | undefined;
}

function dastLaunch(): Launch {
    const wf = parse(readFileSync(join(process.cwd(), '.github/workflows/dast.yml'), 'utf8')) as {
        env: Record<string, string>;
        jobs: Record<string, { steps: Array<{ name?: string; run?: string }> }>;
    };
    const step = Object.values(wf.jobs)[0].steps.find((s) => /^Start the app/.test(s.name ?? ''));
    const run = (step?.run ?? '')
        .split('\n')
        .filter((l) => !/^\s*#/.test(l))
        .join('\n');
    const start = /npx next start((?: -[A-Za-z] \S+)+)/.exec(run);
    if (!start) throw new Error('dast.yml: no `npx next start` in its start step');
    const args = start[1].trim().split(/\s+/);
    const p = args.indexOf('-p');
    if (p < 0) throw new Error('dast.yml: the start step names no port');
    args[p + 1] = String(DAST_PORT);
    const base = new URL(wf.env.DAST_BASE_URL);
    base.port = String(DAST_PORT);
    return { base: base.origin, args, nodeOptions: /\bNODE_OPTIONS=(\S+)/.exec(run)?.[1], game: /\bGAME=(\S+)/.exec(run)?.[1] };
}

async function waitForHealth(base: string, child: ChildProcess, log: () => string): Promise<void> {
    const until = Date.now() + 90_000;
    while (Date.now() < until) {
        if (child.exitCode !== null) throw new Error(`the server exited ${child.exitCode}:\n${log()}`);
        try {
            if ((await fetch(`${base}/api/health`)).ok) return;
        } catch {
            // not listening yet
        }
        await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error(`the server did not answer ${base}/api/health:\n${log()}`);
}

test('the DAST scan’s sign-in step gets its workspace from a server started as the workflow starts it', async () => {
    test.setTimeout(180_000);
    const { base, args, nodeOptions, game } = dastLaunch();
    const env: NodeJS.ProcessEnv = {
        NODE_ENV: 'production',
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NEXT_TELEMETRY_DISABLED: '1',
        SKIP_ENV_VALIDATION: '1',
        ...serverEnv(base),
        AI_MODEL_STUB: '1',
        AI_DISABLED: '0',
        LOG_LEVEL: 'warn',
        ...(nodeOptions ? { NODE_OPTIONS: nodeOptions } : {}),
        ...(game ? { GAME: game } : {}),
    };
    const server = spawn(process.execPath, [require.resolve('next/dist/bin/next'), 'start', ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    server.stdout?.on('data', (d: Buffer) => (output += d.toString()));
    server.stderr?.on('data', (d: Buffer) => (output += d.toString()));
    const out = mkdtempSync(join(tmpdir(), 'inkquisitor-dast-launch-'));
    try {
        await waitForHealth(base, server, () => output);
        // The workflow's own step. No GITHUB_ENV: the script then writes the cookie to <out>/zap-auth.env, mode 600,
        // and never into this job's environment.
        const seeded = spawnSync('bash', ['.zap/sign-in-and-seed.sh', base, out], {
            env: { NODE_ENV: 'production', PATH: process.env.PATH, HOME: process.env.HOME },
            encoding: 'utf8',
            timeout: 120_000,
        });
        expect(seeded.stderr).toBe('');
        expect(seeded.status).toBe(0);
        expect(seeded.stdout).toMatch(/^sign-in-and-seed: signed in, \d+ URLs seeded$/m);
        expect(readFileSync(join(out, 'zap-target.url'), 'utf8').trim()).toMatch(new RegExp(`^${base}/w/[a-z0-9-]+/books$`));
    } finally {
        server.kill('SIGTERM');
        await new Promise((r) => (server.exitCode !== null ? r(null) : server.once('exit', r)));
        rmSync(out, { recursive: true, force: true });
    }
});
