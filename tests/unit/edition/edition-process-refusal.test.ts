/**
 * The worker and the exporter refuse the edition's rules as real processes, in development too (10.3): the pure rules
 * are edition-startup.test.ts, the web server's own start is tests/local/local-edition.test.ts (it needs the build).
 * Nothing listens on the addresses given: each process must exit before it would dial one.
 */
import { spawnSync } from 'node:child_process';
import * as path from 'node:path';
import { REPO_ROOT } from '../../helpers/repo-files';

const TSX = path.join(REPO_ROOT, 'node_modules', '.bin', 'tsx');
const fake = (name: string) => ['refusal', 'test', name, 'not', 'a', 'secret'].join('-').padEnd(48, '-x');

const LOCAL = {
    NODE_ENV: 'development',
    INKQUISITOR_EDITION: 'local',
    DATABASE_URL: 'postgresql://nobody:nothing@127.0.0.1:1/none',
    REDIS_URL: 'redis://127.0.0.1:1',
    APP_URL: 'http://localhost:4100',
    NEXTAUTH_URL: 'http://localhost:4100',
    AUTH_SECRET: fake('auth'),
    DATA_ENCRYPTION_KEY: fake('kek'),
    LOG_LEVEL: 'silent',
};

function start(script: string, over: Record<string, string>) {
    const env = { PATH: process.env.PATH, HOME: process.env.HOME, SKIP_ENV_VALIDATION: '1', ...LOCAL, ...over } as unknown as NodeJS.ProcessEnv;
    const r = spawnSync(TSX, [script], { cwd: REPO_ROOT, env, encoding: 'utf8', timeout: 60_000 });
    return { status: r.status, fatal: (r.stderr ?? '').split('\n').filter((l) => l.startsWith('[startup] FATAL:')) };
}

it.each(['scripts/worker.ts', 'scripts/exporter.ts'])('%s exits 1 and says which rule', (script) => {
    expect(start(script, { SMTP_HOST: 'mail.example' })).toEqual({ status: 1, fatal: [expect.stringContaining('SMTP_HOST is refused in the local edition')] });
    expect(start(script, { INKQUISITOR_EDITION: 'desktop' })).toEqual({ status: 1, fatal: [expect.stringContaining('INKQUISITOR_EDITION must be online or local')] });
}, 120_000);
