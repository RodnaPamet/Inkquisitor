/**
 * `npm run patterns:dissect` (Phase 8.1; `scripts/patterns-dissect.ts`): the offline reading of one catalogue work.
 * What it refuses, and in what order, is behaviour a careless edit undoes:
 *   - the real model outside an Evals run (and the right refusal: the Evals workflow, on GitHub, with a run id);
 *   - one cantica (the Divine Comedy is read whole, one registry across its 100 cantos);
 *   - texts that are not the pinned files (their SHA-256 is asked before a byte is used);
 *   - a budget the run cannot finish on, refused after the price is printed and before anything is sent.
 * Its cap is the Evals workflow's own, held equal here, and its ceiling is set before any module that reads it loads.
 *
 * The success path needs the two pinned files, which the repository does not hold (they are fetched, by design: D53);
 * it is run by hand against them (docs/implementation-notes/2026-12-28-8.1-dissect-and-abstract.md, "The offline
 * reading"), and `dissectWork`'s own tests hold the candidate it writes.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { EVAL_RUN_BUDGET_MAX_USD, patternRunMonthRefusal } from '@/lib/interview/evals/run-evaluations';

const ROOT = path.resolve(__dirname, '../../..');
const SCRIPT = 'scripts/patterns-dissect.ts';
const source = fs.readFileSync(path.join(ROOT, SCRIPT), 'utf8');

function run(args: readonly string[], env: Record<string, string> = {}) {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/tsx/dist/cli.mjs'), SCRIPT, ...args], {
        cwd: ROOT,
        encoding: 'utf8',
        env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'test', SKIP_ENV_VALIDATION: '1', LOG_LEVEL: 'silent', ...env } as unknown as NodeJS.ProcessEnv,
    });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

let dir: string;
beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-patterns-dissect-'));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('what the offline reading refuses before anything is sent', () => {
    it('the real model outside an Evals run, however much of one the environment claims', () => {
        const out = path.join(dir, 'model.json');
        const envs: Record<string, string>[] = [{}, { GITHUB_ACTIONS: 'true', GITHUB_RUN_ID: '123' }, { GITHUB_ACTIONS: 'true', GITHUB_WORKFLOW: 'Evals' }, { GITHUB_ACTIONS: 'true', GITHUB_WORKFLOW: 'CI', GITHUB_RUN_ID: '123' }];
        for (const env of envs) {
            const r = run(['--work', 'odyssey', '--sources', dir, '--budget-usd', '23', '--generator', 'model', '--out', out], env);
            expect([JSON.stringify(env), r.status, r.stderr]).toEqual([JSON.stringify(env), 2, expect.stringContaining('only inside an Evals run')]);
            expect(r.stdout).toBe('');
        }
        expect(fs.existsSync(out)).toBe(false);
    });

    it('one cantica, by name: the Divine Comedy is one work with one registry', () => {
        for (const cantica of ['inferno', 'purgatorio', 'paradiso']) {
            const r = run(['--work', cantica, '--sources', dir, '--budget-usd', '23']);
            expect([cantica, r.status, r.stderr]).toEqual([cantica, 2, expect.stringContaining('read whole, one registry across its 100 cantos')]);
        }
        expect(run(['--work', 'iliad', '--sources', dir, '--budget-usd', '23']).stderr).toContain('--work must be odyssey or commedia');
    });

    it('texts that are not the pinned files, and texts that are missing, before any price is printed', () => {
        const planted = path.join(dir, 'planted');
        fs.mkdirSync(planted);
        fs.writeFileSync(path.join(planted, '1004.txt'), 'Inferno: Canto I\nMidway upon the journey of our life\n');
        fs.writeFileSync(path.join(planted, '1727.txt'), 'Book I\nTell me, O Muse\n');
        const wrong = run(['--work', 'commedia', '--sources', planted, '--budget-usd', '23']);
        expect([wrong.status, wrong.stderr, wrong.stdout]).toEqual([2, expect.stringContaining('1004.txt is not the pinned file (its SHA-256 differs)'), '']);
        // Both files are read whichever work is asked for: each strip is held to the other's counts too.
        fs.rmSync(path.join(planted, '1004.txt'));
        const missing = run(['--work', 'odyssey', '--sources', planted, '--budget-usd', '23']);
        expect([missing.status, missing.stderr, missing.stdout]).toEqual([2, expect.stringContaining('1004.txt is not in'), '']);
    });

    it('a malformed budget, an unknown argument and a missing sources directory', () => {
        expect(run(['--work', 'odyssey', '--sources', dir, '--budget-usd', '0']).stderr).toContain('--budget-usd must be a number of US dollars, more than 0');
        expect(run(['--work', 'odyssey', '--sources', dir, '--budget-usd', '1e3']).stderr).toContain('--budget-usd must be');
        expect(run(['--work', 'odyssey', '--sources', dir, '--budget-usd', '23', '--units', '3']).stderr).toContain('unknown argument "--units"');
        expect(run(['--work', 'odyssey', '--budget-usd', '23']).stderr).toContain('--sources must name the directory');
        expect(run(['--work', 'odyssey', '--sources', dir, '--budget-usd', '23', '--generator', 'judge']).stderr).toContain('--generator must be structural, stub or model');
    });
});

describe('the budget', () => {
    it('is capped at the Evals workflow’s own cap (the two held equal: the script may not import the runner)', () => {
        expect(Number(/^const PATTERNS_DISSECT_BUDGET_MAX_USD = (\d+);$/m.exec(source)?.[1])).toBe(EVAL_RUN_BUDGET_MAX_USD);
        expect(source).not.toMatch(/from '[^']*run-evaluations'|import\(\s*'[^']*run-evaluations/);
    });

    it('becomes the ceiling before any module that reads it is imported (the ledger reads it at module load)', () => {
        const set = source.indexOf('process.env.AI_MONTHLY_CEILING_USD_DEFAULT = String(ceilingUsd);');
        const firstDynamic = source.search(/\bimport\(/);
        expect(set).toBeGreaterThan(0);
        expect(firstDynamic).toBeGreaterThan(set);
        // Its static imports are Node's and the strip's alone, none of which reads the ceiling.
        expect([...source.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1])).toEqual(['node:crypto', 'node:fs', 'node:path', './patterns/build-gold-excerpts.js']);
    });
});

describe('the catalogue reading under a model (8.2; D90, D111)', () => {
    const EVALS = { GITHUB_ACTIONS: 'true', GITHUB_WORKFLOW: 'Evals', GITHUB_RUN_ID: '123' };

    it('passes the owner’s review of the alias and figure tables (D111, reviewed 2026-12-31) and stops only at a text it cannot read', () => {
        // The refusal itself (an unreviewed or stale table) is catalogueTablesRefusal's, tested in catalogue-tables.test.ts;
        // its place before anything is read is the next test's. Here the committed tables pass, so the reading goes on
        // to the pinned texts, which this directory does not hold.
        // The script reads the real clock, and near a UTC month's end it refuses for that before it reads a text (the rule
        // has its own test, on a pinned clock). Both come after the tables; one of these two instants is the script's.
        const out = path.join(dir, 'reviewed.json');
        const before = patternRunMonthRefusal(new Date());
        const r = run(['--work', 'commedia', '--sources', dir, '--budget-usd', '20', '--generator', 'model', '--out', out], EVALS);
        expect([r.status, r.stdout]).toEqual([2, '']);
        expect(r.stderr).not.toContain("waits for the owner's review");
        const crossing = [before, patternRunMonthRefusal(new Date())].filter((refusal) => refusal !== null);
        const refusals = crossing.length === 2 ? crossing : ['1004.txt is not in', ...crossing];
        expect(refusals.filter((refusal) => r.stderr.includes(refusal))).not.toEqual([]);
        expect(fs.existsSync(out)).toBe(false);
    });

    it('asks the tables before the month rule, and both before the texts and the price', () => {
        const tables = source.indexOf('const unreviewed = catalogueTablesRefusal();');
        const month = source.indexOf('const crossing = patternRunMonthRefusal(new Date(startedAt));');
        const texts = source.indexOf('const units = cutUnits(');
        expect(tables).toBeGreaterThan(0);
        expect(month).toBeGreaterThan(tables);
        expect(texts).toBeGreaterThan(month);
    });

    it('aborts the reading at the run’s deadline or the next UTC month, whichever is first, and hands the signal to the reading', () => {
        expect(source).toContain('setTimeout(() => stop.abort(), Math.max(0, patternRunStopAt(startedAt) - Date.now()))');
        expect(source).toMatch(/dissectWork\(ctx, \{ \.\.\.request, generator: \{ kind: 'model', id \} \}, \{ gate: \(domain\) => patternDissectGate\(mode, domain\), signal: stop\.signal \}\)/);
        // The month rule is the runner's own, from the module both read, never a copy.
        expect(source).toContain("import('../src/lib/patterns/evals/run-month')");
    });

    it('reads with the narrator seeded and the reviewed lookup, the Commedia’s narrator marked by code (D90)', () => {
        expect(source).toContain('const narrator = catalogueNarrator(catalogueWork);');
        expect(source).toMatch(/units, bookId: null, lookup, seed: narrator\.seed, narratorKey: narrator\.narratorKey \}/);
    });
});
