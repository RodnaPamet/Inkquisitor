/**
 * The launch checklist in words and as a command: the generated document stays in sync with the checklist; no
 * configured value ever reaches the report, in the pure renderer or through the real script; and the script refuses
 * an env file git tracks.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { REPO_ROOT } from '../../helpers/repo-files';
import { fakeSecret, fullRecord, passingEnv, passingRepo, TEST_OWNER, TODAY } from '../../helpers/launch';
import { runChecklist } from '@/lib/launch/checklist';
import { parseLaunchRecord } from '@/lib/launch/record';
import { CHECKLIST_DOC, DETAIL_WITHHELD, freeText, renderChecklistDoc, reportLines } from '@/lib/launch/render';
import { EnvFileFormatError, envPathRefusal, isOutside, parseEnvText } from '@/lib/launch/env-file';
import { RECORD_GATE_INPUT_PATHS, uncommittedUnder } from '@/lib/launch/repo-facts';

/**
 * What the real script says of real-model-records over THIS checkout: every committed evaluation record is a real
 * model's, which production accepts (D11), so it passes on a clean tree (CI's checkout); on a working tree that differs
 * from HEAD where the packs and records live, it fails for exactly that reason (A-94), whatever the records say.
 */
function expectRealModelRecordsOverThisCheckout(stdout: string): void {
    const uncommitted = uncommittedUnder(REPO_ROOT, RECORD_GATE_INPUT_PATHS);
    if (uncommitted !== null && uncommitted.length === 0) {
        expect(stdout).toMatch(/PASS\s+real-model-records/);
    } else {
        expect(stdout).toMatch(/FAIL\s+real-model-records/);
        expect(stdout).toContain('differs from HEAD where they live');
    }
}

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
        const { results } = runChecklist({ today: TODAY, env: planted, repo: passingRepo(), record: parseLaunchRecord(fullRecord(), TODAY, TEST_OWNER), repoPathCommitted: () => true });
        expect(results.filter((r) => r.status === 'FAIL').length).toBeGreaterThan(5);
        const text = reportLines(results, { today: TODAY, scope: 'ALL', envFileGiven: true, envVariableCount: 1, recordedCount: 0, recordDirty: false }, planted).join('\n');
        for (const s of secretish) expect(text).not.toContain(s);
    });

    it('free text holding a value is withheld WHOLE; the enumerated values the checklist names are not values', () => {
        const e = { ANTHROPIC_API_KEY: 'abcdef-planted', AI_RETENTION_MODE: 'standard-beta', AI_DISABLED: '1' };
        expect(freeText('key abcdef-planted here', e)).toBe(DETAIL_WITHHELD);
        expect(freeText('mode standard-beta, 1 gate', e)).toBe('mode standard-beta, 1 gate');
    });

    it('a weak value that is a word of the fixed wording neither garbles the report nor shows where it matched', () => {
        const weak = { ...passingEnv(), GOOGLE_CLIENT_SECRET: 'record', AI_RETENTION_MODE: 'standard-beta' };
        const { results } = runChecklist({ today: TODAY, env: weak, repo: passingRepo(), record: parseLaunchRecord(fullRecord(), TODAY, TEST_OWNER), repoPathCommitted: () => true });
        const text = reportLines(results, { today: TODAY, scope: 'ALL', envFileGiven: true, envVariableCount: 1, recordedCount: 0, recordDirty: false }, weak).join('\n');
        expect(text).toMatch(/real-model-records/);
        expect(text).toMatch(/RECORD — read from the launch record/);
        expect(text).not.toContain('[value withheld]');
        // every fixed line is printed whole: only a free-text detail line may be withheld, and then wholly
        for (const line of text.split('\n').filter((l) => l.includes('withheld'))) expect([`- ${DETAIL_WITHHELD}`, DETAIL_WITHHELD]).toContain(line.trim());
    });

    it('the real script: an env file outside the repository, nothing of it printed, exit 1', () => {
        const dir = mkdtempSync(path.join(os.tmpdir(), 'launch-check-'));
        const file = path.join(dir, 'production.env');
        // a value Compose would trim (the embedding prefixes end in a space) is single-quoted, as the env-file format asks
        writeFileSync(file, Object.entries(planted).map(([k, v]) => (v.trim() === v ? `${k}=${v}` : `${k}='${v}'`)).join('\n') + '\n');
        const r = spawnSync(TSX, ['scripts/launch-checklist.ts', '--', '--env-file', file], {
            cwd: REPO_ROOT,
            env: scriptEnv,
            encoding: 'utf8',
            timeout: 120_000,
        });
        expect(r.status).toBe(1);
        expect(r.stdout).toMatch(/^Launch checklist, \d{4}-\d{2}-\d{2}$/m);
        expect(r.stdout).toMatch(/FAIL\s+zero-retention/);
        expectRealModelRecordsOverThisCheckout(r.stdout);
        expect(r.stdout).toMatch(/NOT READY for public launch\./);
        for (const s of secretish) {
            expect(r.stdout).not.toContain(s);
            expect(r.stderr).not.toContain(s);
        }
    }, 180_000);

    it('the real script refuses an env file git tracks (exit 2, nothing judged)', () => {
        const r = spawnSync(TSX, ['scripts/launch-checklist.ts', '--', '--env-file', '.env.example'], {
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

describe('--no-config (the Launch check workflow\'s run, D45)', () => {
    const judged = () => runChecklist({ today: TODAY, env: null, repo: passingRepo(), record: parseLaunchRecord(fullRecord(), TODAY, TEST_OWNER), repoPathCommitted: () => true });
    const ctx = { today: TODAY, scope: 'REPO_AND_RECORD' as const, envFileGiven: false, envVariableCount: 0, recordedCount: 0, recordDirty: false };

    it('with every REPO and RECORD gate passing, says so, and never says the product is ready for launch', () => {
        const { results, ready } = judged();
        expect(ready).toBe(false);
        expect(results.filter((r) => r.kind === 'CONFIG').every((r) => r.status === 'NOT_CHECKED')).toBe(true);
        expect(results.filter((r) => r.kind !== 'CONFIG' && r.status !== 'PASS').map((r) => [r.id, r.status])).toEqual([['sign-in-providers-live', 'NOT_CHECKED']]);
        const text = reportLines(results, ctx, null).join('\n');
        expect(text).toMatch(/^REPO and RECORD: every gate this run can judge passes, \d+ of \d+ \(1 more need the env file and are NOT CHECKED\)\.$/m);
        expect(text).toMatch(/CONFIG was not checked: this run does not answer whether the product is ready for launch/);
        expect(text).not.toMatch(/ready for public launch|Every gate passes/);
    });

    it('with a REPO or RECORD gate failing, says NOT READY for those groups', () => {
        const { results } = runChecklist({ today: TODAY, env: null, repo: passingRepo(), record: parseLaunchRecord({ format: 'inkquisitor-launch-record/1', gates: {} }, TODAY, TEST_OWNER), repoPathCommitted: () => true });
        expect(reportLines(results, ctx, null).join('\n')).toMatch(/^REPO and RECORD: \d+ of \d+ gates pass; NOT READY\.$/m);
    });

    it('the real script: reads no env file, every CONFIG gate NOT CHECKED, never a launch verdict; refused beside --env-file', () => {
        const r = spawnSync(TSX, ['scripts/launch-checklist.ts', '--', '--no-config'], { cwd: REPO_ROOT, env: scriptEnv, encoding: 'utf8', timeout: 120_000 });
        expect(r.status).toBe(1); // the committed launch record records nothing
        expect(r.stdout).toMatch(/--no-config: no env file is read/);
        expect(r.stdout).toMatch(/NOT CHECKED\s+zero-retention/);
        expectRealModelRecordsOverThisCheckout(r.stdout);
        expect(r.stdout).toMatch(/^REPO and RECORD: \d+ of \d+ gates pass; NOT READY\.$/m);
        expect(r.stdout).not.toMatch(/ready for public launch/);
        const both = spawnSync(TSX, ['scripts/launch-checklist.ts', '--', '--no-config', '--env-file', path.join(os.tmpdir(), 'x.env')], { cwd: REPO_ROOT, env: scriptEnv, encoding: 'utf8', timeout: 120_000 });
        expect(both.status).toBe(2);
        expect(both.stderr).toMatch(/--no-config reads no env file/);
    }, 240_000);
});

describe('the env file', () => {
    /** A throwaway repository: a tracked `tracked.env`, an ignored `ignored.env`, an untracked one, and `..prod.env`. */
    function scratchRepo() {
        const root = mkdtempSync(path.join(os.tmpdir(), 'launch-repo-'));
        const git = (...args: string[]) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...args], { cwd: root, encoding: 'utf8' });
        git('init', '-q');
        writeFileSync(path.join(root, '.gitignore'), 'ignored.env\n');
        writeFileSync(path.join(root, 'tracked.env'), 'A=1\n');
        git('add', '.gitignore', 'tracked.env');
        git('commit', '-q', '-m', 'init');
        writeFileSync(path.join(root, 'ignored.env'), 'A=1\n');
        writeFileSync(path.join(root, 'loose.env'), 'A=1\n');
        writeFileSync(path.join(root, '..prod.env'), 'A=1\n');
        return root;
    }

    it('is refused when git tracks it, or would let it be committed; allowed when ignored, or outside the repository', () => {
        const root = scratchRepo();
        const outside = mkdtempSync(path.join(os.tmpdir(), 'launch-outside-'));
        writeFileSync(path.join(outside, 'production.env'), 'A=1\n');
        try {
            expect(envPathRefusal(path.join(root, 'tracked.env'), root)).toBe('TRACKED_BY_GIT');
            expect(envPathRefusal(path.join(root, 'loose.env'), root)).toBe('NOT_IGNORED_BY_GIT');
            expect(envPathRefusal(path.join(root, 'ignored.env'), root)).toBeNull();
            expect(envPathRefusal(path.join(outside, 'production.env'), root)).toBeNull();
            expect(envPathRefusal(root, root)).toBe('NOT_A_FILE');
            // this repository's own tracked example
            expect(envPathRefusal(path.join(REPO_ROOT, '.env.example'), REPO_ROOT)).toBe('TRACKED_BY_GIT');
        } finally {
            rmSync(root, { recursive: true, force: true });
            rmSync(outside, { recursive: true, force: true });
        }
    });

    it('a name inside the repository that starts with `..` is inside (refused when git does not ignore it)', () => {
        const root = scratchRepo();
        try {
            expect(isOutside('..prod.env')).toBe(false);
            expect(isOutside(path.join('..', 'x'))).toBe(true);
            expect(isOutside('..')).toBe(true);
            expect(envPathRefusal(path.join(root, '..prod.env'), root)).toBe('NOT_IGNORED_BY_GIT');
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it('is judged by its real path: a link outside the repository to a tracked file, and a linked repository directory, are refused', () => {
        const root = scratchRepo();
        const outside = mkdtempSync(path.join(os.tmpdir(), 'launch-outside-'));
        try {
            symlinkSync(path.join(root, 'tracked.env'), path.join(outside, 'innocent.env'));
            expect(envPathRefusal(path.join(outside, 'innocent.env'), root)).toBe('TRACKED_BY_GIT');
            symlinkSync(root, path.join(outside, 'repo-link'));
            expect(envPathRefusal(path.join(outside, 'repo-link', 'tracked.env'), root)).toBe('TRACKED_BY_GIT');
            expect(envPathRefusal(path.join(outside, 'repo-link', 'loose.env'), root)).toBe('NOT_IGNORED_BY_GIT');
            // and the repository named through a link is the repository
            expect(envPathRefusal(path.join(root, 'tracked.env'), path.join(outside, 'repo-link'))).toBe('TRACKED_BY_GIT');
        } finally {
            rmSync(root, { recursive: true, force: true });
            rmSync(outside, { recursive: true, force: true });
        }
    });

    it('is parsed into a record as Compose reads it, without touching process.env', () => {
        const name = 'LAUNCH_CHECK_PARSE_PROBE';
        const e = parseEnvText(`${name}=one\n# a comment\n\nPREFIX='search_query: '\nHASHED=ab#cd\nDOLLAR='a$b'\nEMPTY=\nURL=https://x.test/?a=b\r\n`);
        expect(e).toEqual({ [name]: 'one', PREFIX: 'search_query: ', HASHED: 'ab#cd', DOLLAR: 'a$b', EMPTY: '', URL: 'https://x.test/?a=b' });
        expect(process.env[name]).toBeUndefined();
    });

    it('refuses what Compose would read differently from the text, by line and name, never quoting the value', () => {
        const text = [
            'QUOTED="planted-value-one"',
            "SINGLE='planted-value-two",
            'INLINE=planted-value-three # note',
            'SPACED= planted-value-four',
            'export EXPORTED=1',
            'BARE',
            '1BAD=x',
            'DUP=a',
            'DUP=b',
            'TRAIL=planted-value-five ',
            'EXPANDS=planted$value',
            "SLASH='planted\\value'",
            "AFTER='planted-value-six'x",
        ].join('\n');
        let caught: unknown;
        try {
            parseEnvText(text);
        } catch (err) {
            caught = err;
        }
        expect(caught).toBeInstanceOf(EnvFileFormatError);
        const problems = (caught as EnvFileFormatError).problems;
        expect(problems).toEqual([
            { line: 1, code: 'DOUBLE_QUOTED_VALUE', key: 'QUOTED' },
            { line: 2, code: 'UNTERMINATED_QUOTE', key: 'SINGLE' },
            { line: 3, code: 'INLINE_COMMENT', key: 'INLINE' },
            { line: 4, code: 'LEADING_WHITESPACE', key: 'SPACED' },
            { line: 5, code: 'EXPORT_PREFIX' },
            { line: 6, code: 'NO_EQUALS', key: 'BARE' },
            { line: 7, code: 'BAD_KEY' },
            { line: 9, code: 'DUPLICATE_KEY', key: 'DUP' },
            { line: 10, code: 'TRAILING_WHITESPACE', key: 'TRAIL' },
            { line: 11, code: 'UNQUOTED_DOLLAR', key: 'EXPANDS' },
            { line: 12, code: 'QUOTE_BACKSLASH', key: 'SLASH' },
            { line: 13, code: 'TEXT_AFTER_QUOTE', key: 'AFTER' },
        ]);
        expect(JSON.stringify(problems) + (caught as Error).message).not.toMatch(/planted/);
    });

    it("agrees with Compose's own reader on every line it accepts (docker compose config, where Compose is installed)", () => {
        const accepted = ['PLAIN=one', 'ESCAPED=line one\\nline two+/=', "PREFIX='search_query: '", 'HASHED=ab#cd', "DOLLAR='a$b'", 'EMPTY=', 'URL=https://x.test/?a=b&c=d', "SPACES='a b  c'"].join('\n') + '\n';
        const parsed = parseEnvText(accepted);
        const probe = spawnSync('docker', ['compose', 'version'], { encoding: 'utf8' });
        if (probe.status !== 0) {
            // CI's runners carry Compose, so there the cross-check is never skipped.
            expect(process.env.CI).toBeFalsy();
            return;
        }
        const dir = mkdtempSync(path.join(os.tmpdir(), 'env-compose-'));
        try {
            writeFileSync(path.join(dir, 'e.env'), accepted);
            const keys = Object.keys(parsed);
            writeFileSync(
                path.join(dir, 'c.yml'),
                `services:\n  s:\n    image: alpine\n    env_file: e.env\n    labels:\n${keys.map((k) => `      ${k}: \${${k}}`).join('\n')}\n`,
            );
            const r = spawnSync('docker', ['compose', '--env-file', 'e.env', '-f', 'c.yml', 'config', '--format', 'json'], { cwd: dir, encoding: 'utf8' });
            expect(r.status).toBe(0);
            const svc = JSON.parse(r.stdout).services.s;
            for (const k of keys) {
                // `env_file:` (the container's environment) and `--env-file` (interpolation) both read the same value.
                expect([k, String(svc.environment[k] ?? '').replace(/\$\$/g, '$')]).toEqual([k, parsed[k]]);
                expect([k, String(svc.labels[k]).replace(/\$\$/g, '$')]).toEqual([k, parsed[k]]);
            }
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('the real script names a malformed line and its key, and prints no value (exit 2)', () => {
        const dir = mkdtempSync(path.join(os.tmpdir(), 'launch-check-'));
        const file = path.join(dir, 'production.env');
        writeFileSync(file, `AI_RETENTION_MODE=zdr\nANTHROPIC_API_KEY="${fakeSecret('quoted')}"\n`);
        const r = spawnSync(TSX, ['scripts/launch-checklist.ts', '--', '--env-file', file], { cwd: REPO_ROOT, env: scriptEnv, encoding: 'utf8', timeout: 120_000 });
        expect(r.status).toBe(2);
        expect(r.stderr).toMatch(/line 2 \(ANTHROPIC_API_KEY\): a double-quoted value/);
        expect(r.stdout + r.stderr).not.toContain('quoted-not-a-secret');
        rmSync(dir, { recursive: true, force: true });
    }, 180_000);

    it('the npm script ends with `--`, so Node never reads --env-file as its own flag', () => {
        const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
        expect(pkg.scripts['launch:check']).toMatch(/tsx scripts\/launch-checklist\.ts --$/);
    });
});
