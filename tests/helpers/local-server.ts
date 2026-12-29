/**
 * The local edition's production build, started as the desktop application will start it (10.3): `next start` on this
 * computer by name, with the local edition's environment and nothing of the shell's but PATH, HOME, the database and
 * Redis. Used by tests/local; `npm run build` first.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { REPO_ROOT } from './repo-files';

/** Obviously fake values of the right length, assembled at run time. */
const fake = (name: string) => ['local', 'edition', name, 'not', 'a', 'secret'].join('-').padEnd(48, '-x');

export async function freePort(): Promise<number> {
    const server = net.createServer();
    await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, 'localhost', resolve));
    const { port } = server.address() as net.AddressInfo;
    await new Promise((resolve) => server.close(resolve));
    return port;
}

/** A production build demands a password on its Redis; a server that has none set takes one anyway (with a warning). */
function withPassword(raw: string): string {
    const url = new URL(raw);
    if (!url.password) url.password = 'none-set';
    return url.toString();
}

export function localServerEnv(port: number, storage: string, over: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
    if (!process.env.REDIS_URL || !process.env.DATABASE_URL) throw new Error('tests/local needs a real PostgreSQL and Redis: set DATABASE_URL and REDIS_URL.');
    const env: Record<string, string | undefined> = {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
        NODE_OPTIONS: '--dns-result-order=ipv4first',
        INKQUISITOR_EDITION: 'local',
        DATABASE_URL: process.env.DATABASE_URL,
        REDIS_URL: withPassword(process.env.REDIS_URL),
        FILE_STORAGE_ROOT: storage,
        AV_SCAN_MODE: 'disabled',
        APP_URL: `http://localhost:${port}`,
        NEXTAUTH_URL: `http://localhost:${port}`,
        AUTH_SECRET: fake('auth'),
        DATA_ENCRYPTION_KEY: fake('kek'),
        LOG_LEVEL: 'warn',
        ...over,
    };
    return Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined)) as NodeJS.ProcessEnv;
}

export interface LocalServer {
    url: string;
    stderr: () => string;
    stop: () => Promise<void>;
}

function launch(port: number, env: NodeJS.ProcessEnv): { child: ChildProcess; output: () => string; stderr: () => string; exited: Promise<number | null> } {
    if (!fs.existsSync(path.join(REPO_ROOT, '.next', 'BUILD_ID'))) throw new Error('tests/local starts the production build: run `npm run build` first.');
    // Node on Next's own entry, never `npx`: a signal then reaches the server and not a wrapper that leaves it running.
    const child = spawn(process.execPath, [path.join(REPO_ROOT, 'node_modules/next/dist/bin/next'), 'start', '-H', 'localhost', '-p', String(port)], { cwd: REPO_ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout!.on('data', (d: Buffer) => (out += d.toString()));
    child.stderr!.on('data', (d: Buffer) => (err += d.toString()));
    const exited = new Promise<number | null>((resolve) => child.once('close', resolve));
    return { child, output: () => out + err, stderr: () => err, exited };
}

/** Start it and wait until it answers. A server that exits, or never answers, fails with what it said. */
export async function startLocalServer(over: Record<string, string | undefined> = {}): Promise<LocalServer> {
    const port = await freePort();
    const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'inkq-local-'));
    const { child, output, stderr, exited } = launch(port, localServerEnv(port, storage, over));
    const stop = async () => {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
        const killer = setTimeout(() => child.kill('SIGKILL'), 15_000);
        await exited;
        clearTimeout(killer);
        fs.rmSync(storage, { recursive: true, force: true });
    };
    const url = `http://localhost:${port}`;
    for (let i = 0; i < 240; i++) {
        if (child.exitCode !== null) break;
        const answer = await fetch(`${url}/api/health`, { headers: { connection: 'close' } }).then((r) => r.text().then(() => r.ok), () => false);
        if (answer) return { url, stderr, stop };
        await new Promise((r) => setTimeout(r, 250));
    }
    await stop();
    throw new Error(`the local server did not start:\n${output().slice(-4000)}`);
}

/** Start it expecting a refusal: its exit code and its FATAL lines. */
export async function refusedLocalServer(over: Record<string, string | undefined>): Promise<{ code: number | null; fatal: string[] }> {
    const port = await freePort();
    const { child, stderr, exited } = launch(port, localServerEnv(port, '/nonexistent/inkquisitor-local-refusal', over));
    const killer = setTimeout(() => child.kill('SIGKILL'), 60_000);
    const code = await exited;
    clearTimeout(killer);
    return { code, fatal: stderr().split('\n').filter((l) => l.startsWith('[startup] FATAL:')) };
}
