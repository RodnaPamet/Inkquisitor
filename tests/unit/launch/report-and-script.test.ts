/**
 * The launch checklist in words and as a command: the generated document stays in sync with the checklist; no
 * configured value ever reaches the report, in the pure renderer or through the real script; and the script refuses
 * an env file git tracks.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { REPO_ROOT } from '../../helpers/repo-files';
import { fakeSecret, fullRecord, passingEnv, passingRepo, TODAY } from '../../helpers/launch';
import { runChecklist } from '@/lib/launch/checklist';
import { parseLaunchRecord } from '@/lib/launch/record';
import { CHECKLIST_DOC, renderChecklistDoc, reportLines, scrubValues } from '@/lib/launch/render';
import { envPathRefusal, parseEnvText } from '@/lib/launch/env-file';

const TSX = path.join(REPO_ROOT, 'node_modules', '.bin', 'tsx');
/** The script's environment: nothing of this process's but what tsx needs to start. */
const scriptEnv = { PATH: process.env.PATH, HOME: process.env.HOME, SKIP_ENV_VALIDATION: '1', LOG_LEVEL: 'silent' } as unknown as NodeJS.ProcessEnv;

describe('the generated checklist document', () => {
    it('is in sync with src/lib/launch/checklist.ts (regenerate: npm run launch:check -- --write-doc)', () => {
        expect(readFileSync(path.join(REPO_ROOT, CHECKLIST_DOC), 'utf8')).toBe(renderChecklistDoc());
    });
});

describe('no configured value reaches the report', () => {
    /** Planted values in every variable a judge reads, each failing its gate so its reason is printed. */
    const planted = {
        ...passingEnv(),
        AI_RETENTION_MODE: 'standard-beta',
        ANTHROPIC_API_KEY: fakeSecret('planted-model'),
        STRIPE_SECRET_KEY: ['sk', 'test', 'plantedvalue0001'].join('_'),
        STRIPE_WEBHOOK_SECRET: ['planted', 'webhook', 'not', 'whsec'].join('-'),
        MICROSOFT_CLIENT_ID: 'planted-microsoft-client-id',
        DATA_ENCRYPTION_KEY: 'planted-short',
        AUTH_SECRET: ['planted', 'auth', 'short'].join('-'),
        REDIS_URL: 'redis://:plantedREDISpassword@redis.internal:6379',
        EMBEDDING_TEI_BASE_URL: 'https://planted-embeddings.example.com',
        APP_URL: 'http://planted-app.example.test',
    };
    const secretish = ['planted-model', 'plantedvalue0001', 'planted-webhook-not-whsec', 'planted-microsoft-client-id', 'planted-short', 'planted-auth-short', 'plantedREDISpassword', 'planted-embeddings', 'planted-app'];

    it('the pure report', () => {
        const { results } = runChecklist({ today: TODAY, env: planted, repo: passingRepo(), record: parseLaunchRecord(fullRecord(), TODAY), repoPathExists: () => true });
        expect(results.filter((r) => r.status === 'FAIL').length).toBeGreaterThan(5);
        const text = reportLines(results, { today: TODAY, envFileGiven: true, envVariableCount: 1, recordPath: 'x', recordedCount: 0 }, planted).join('\n');
        for (const s of secretish) expect(text).not.toContain(s);
    });

    it('the scrubber withholds any value it finds, but not the enumerated values the checklist names', () => {
        const e = { ANTHROPIC_API_KEY: 'abcdef-planted', AI_RETENTION_MODE: 'standard-beta', AI_DISABLED: '1' };
        expect(scrubValues('key abcdef-planted, mode standard-beta, 1 gate', e)).toBe('key [value withheld], mode standard-beta, 1 gate');
    });

    it('the real script: an env file outside the repository, nothing of it printed, exit 1', () => {
        const dir = mkdtempSync(path.join(os.tmpdir(), 'launch-check-'));
        const file = path.join(dir, 'production.env');
        writeFileSync(file, Object.entries(planted).map(([k, v]) => `${k}="${v}"`).join('\n') + '\n');
        const r = spawnSync(TSX, ['scripts/launch-checklist.ts', '--env-file', file], {
            cwd: REPO_ROOT,
            env: scriptEnv,
            encoding: 'utf8',
            timeout: 120_000,
        });
        expect(r.status).toBe(1);
        expect(r.stdout).toMatch(/^Launch checklist, \d{4}-\d{2}-\d{2}$/m);
        expect(r.stdout).toMatch(/FAIL\s+zero-retention/);
        expect(r.stdout).toMatch(/NOT READY for public launch\./);
        for (const s of secretish) {
            expect(r.stdout).not.toContain(s);
            expect(r.stderr).not.toContain(s);
        }
    }, 180_000);

    it('the real script refuses an env file git tracks (exit 2, nothing judged)', () => {
        const r = spawnSync(TSX, ['scripts/launch-checklist.ts', '--env-file', '.env.example'], {
            cwd: REPO_ROOT,
            env: scriptEnv,
            encoding: 'utf8',
            timeout: 120_000,
        });
        expect(r.status).toBe(2);
        expect(r.stderr).toMatch(/tracked by git/);
        expect(r.stdout).toBe('');
    }, 180_000);
});

describe('the env file', () => {
    it('is refused when git tracks it, or would let it be committed; allowed outside the repository or ignored', () => {
        expect(envPathRefusal(path.join(REPO_ROOT, '.env.example'), REPO_ROOT)).toBe('TRACKED_BY_GIT');
        expect(envPathRefusal(path.join(REPO_ROOT, 'src/lib/launch/production.conf'), REPO_ROOT)).toBe('NOT_IGNORED_BY_GIT');
        expect(envPathRefusal(path.join(REPO_ROOT, '.env.production'), REPO_ROOT)).toBeNull();
        expect(envPathRefusal(path.join(os.tmpdir(), 'production.env'), REPO_ROOT)).toBeNull();
    });

    it('is parsed into a record without touching process.env', () => {
        const name = 'LAUNCH_CHECK_PARSE_PROBE';
        const e = parseEnvText(`${name}=one\nQUOTED="two words"\n# a comment\n`);
        expect(e).toEqual({ [name]: 'one', QUOTED: 'two words' });
        expect(process.env[name]).toBeUndefined();
    });
});
