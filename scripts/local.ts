/**
 * `npm run local`: the local (desktop) edition from source (10.3, D70), for whoever works on it. The web server and the
 * worker, against `docker compose up -d` until 11.1 and 11.2 bring the app its own database and queue.
 *
 *   npm run local                                                          as a person's own copy runs
 *   INKQUISITOR_LOCAL_TEST_LANE=1 AUTH_TEST_SIGN_IN=1 npm run local        its test lane: the test sign-in, the only way in
 *                                                                          until the local owner's (11.3)
 *   npm run tool-host                                                      the tool host alone, in a second terminal, with
 *                                                                          this same environment (13.2; it needs
 *                                                                          FILE_STORAGE_ROOT, and until the tools are
 *                                                                          released the test lane)
 *
 * Needs AUTH_SECRET and DATA_ENCRYPTION_KEY in `.env.local` (`openssl rand -base64 48`, each); the start-up check says
 * which is missing. PORT moves it. What it sets is `localEnvironment` (./local-environment.ts).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { startupProblems } from '../src/lib/startup-checks';
import { localEnvironment, localPort } from './local-environment';

const port = localPort(process.env);
if (port === null) {
    process.stderr.write('PORT must be a port number.\n');
    process.exit(1);
}
const env = localEnvironment(process.env, port) as NodeJS.ProcessEnv;

// Asked here once, so a refusal is one list and not the same list from two processes; each asks it again for itself.
const problems = startupProblems(env);
if (problems.length > 0) {
    for (const p of problems) process.stderr.write(`[local] ${p}\n`);
    process.exit(1);
}

const toolHostAlone = process.argv.includes('tool-host');
const start = (args: string[]): ChildProcess => spawn(process.execPath, args, { env, stdio: 'inherit' });
// By NAME, never `-H 127.0.0.1`: Next would then proxy its own rewrites back to itself over HTTP (dast.yml says why).
const children: ChildProcess[] = toolHostAlone
    ? [start(['--import', 'tsx', 'scripts/tool-host.ts'])]
    : [start(['node_modules/next/dist/bin/next', 'dev', '-H', 'localhost', '-p', String(port)]), start(['--import', 'tsx', 'scripts/worker.ts'])];

let stopping = false;
/** One ends, both end: half of the app is not the app. */
function stop(code: number): void {
    if (stopping) return;
    stopping = true;
    process.exitCode = code;
    for (const child of children) if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
}
for (const child of children) {
    child.on('error', () => stop(1));
    child.on('exit', (code) => stop(code ?? 1));
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => stop(0));
