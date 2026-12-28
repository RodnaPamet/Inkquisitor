/**
 * The engine is deterministic (Phase 8.0, DETERMINISM).
 *
 * Its answers — tuples, supports, least witnesses, further witnesses, absences, truncation, counted work — are a
 * function of the program and of the input as a set: shuffling every tuple, rank entry, coverage unit and the order
 * relations are listed in changes nothing, in this process or in two child processes started with other environments
 * and other shuffles. And by construction: the engine's modules read no clock, no random source, no process state and
 * no Node built-in, import only each other and Zod, and do no floating arithmetic a platform could round differently.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { compile, evaluate } from '@/lib/tensor-logic';
import { repoRelativeFiles } from '../../helpers/repo-files';
import { randomCase, randomHubCase, shuffleInput } from './random-programs';

const ROOT = path.join(__dirname, '../../..');

describe('the answer does not depend on input order', () => {
    it('over 600 seeded programs and 300 hub programs, shuffled inputs give equal evaluations', () => {
        let compared = 0;
        for (let seed = 1; seed <= 900; seed++) {
            const c = seed <= 600 ? randomCase(seed, { cut: seed % 3 === 0 }) : randomHubCase(seed);
            const compiled = compile(c.program);
            if (!compiled.ok) continue;
            const a = evaluate(compiled.program, c.input);
            const b = evaluate(compiled.program, shuffleInput(c.input, seed));
            expect({ heads: b.heads, inputs: b.inputs, work: b.stats.work }).toEqual({ heads: a.heads, inputs: a.inputs, work: a.stats.work });
            compared++;
        }
        expect(compared).toBeGreaterThan(850);
    });
});

describe('the answer does not depend on the process', () => {
    const run = (orderSeed: number, extraEnv: Record<string, string>) => {
        const r = spawnSync(process.execPath, [path.resolve(ROOT, 'node_modules/tsx/dist/cli.mjs'), path.join(__dirname, 'fixtures/print-evaluations.ts'), String(orderSeed)], {
            cwd: ROOT,
            encoding: 'utf8',
            maxBuffer: 256 * 1024 * 1024,
            env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'test', SKIP_ENV_VALIDATION: '1', LOG_LEVEL: 'silent', ...extraEnv } as unknown as NodeJS.ProcessEnv,
        });
        if (r.status !== 0) throw new Error(`the fixture failed: ${r.stderr}`);
        return r.stdout;
    };

    it('two child processes, with other shuffles, time zones and locales, print the same answers', () => {
        const a = run(1, { TZ: 'UTC', LANG: 'C', LC_ALL: 'C' });
        const b = run(2, { TZ: 'Pacific/Chatham', LANG: 'tr_TR.UTF-8', LC_ALL: 'tr_TR.UTF-8' });
        const lines = a.trim().split('\n');
        expect(lines.length).toBe(300);
        expect(b).toBe(a);
        // The children answer what this process answers.
        const here = JSON.parse(lines[0]) as { heads?: unknown };
        const c = randomCase(1);
        const compiled = compile(c.program);
        if (compiled.ok) expect(here.heads).toEqual(JSON.parse(JSON.stringify(evaluate(compiled.program, c.input).heads)));
        // Not vacuous: the programs hold witnesses and further witnesses.
        expect(a.match(/"witness":/g)?.length ?? 0).toBeGreaterThan(500);
        expect(a.match(/"status":"OK"/g)?.length ?? 0).toBeGreaterThan(100);
    }, 120_000);
});

describe('the engine reads nothing a run could vary', () => {
    const files = repoRelativeFiles().filter((f) => f.startsWith('src/lib/tensor-logic/'));
    const sources = files.map((f) => ({ f, src: readFileSync(path.join(ROOT, f), 'utf8') }));
    /** The source without comments and string literals, so a word in a comment is no finding and one in code is. */
    const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g, "''");

    it('scans every module of the engine', () => {
        expect(files.map((f) => path.basename(f)).sort()).toEqual(
            expect.arrayContaining(['closure.ts', 'compile.ts', 'compiled.ts', 'constants.ts', 'engine.ts', 'index.ts', 'load.ts', 'reference.ts', 'results.ts', 'schema.ts', 'version.ts']),
        );
        expect(files.every((f) => f.endsWith('.ts'))).toBe(true);
    });

    it.each([
        ['a random source', /\bMath\.random\b|\bcrypto\b/],
        ['a clock', /\bDate\b|\bperformance\b|\bhrtime\b/],
        ['process state or the environment', /\bprocess\b|\bglobalThis\b|\bwindow\b/],
        ['a dynamic load', /\brequire\s*\(|\bimport\s*\(/],
        ['floating arithmetic a platform may round differently', /\bMath\.(?:exp|expm1|log|log1p|log2|log10|pow|sqrt|cbrt|hypot|sin|cos|tan|asin|acos|atan|atan2|sinh|cosh|tanh|asinh|acosh|atanh|fround)\b|\*\*/],
        ['iteration over an object’s own keys', /\bfor\s*\(\s*(?:const|let|var)\s+\w+\s+in\b|\bObject\.(?:keys|values|entries)\b/],
    ])('no module uses %s', (_what, pattern) => {
        const found = sources.filter(({ src }) => pattern.test(code(src))).map(({ f }) => f);
        expect(found).toEqual([]);
    });

    it('a module imports only the engine’s own modules and Zod (no Node built-in, no other package)', () => {
        for (const { f, src } of sources) {
            const specs = [...src.matchAll(/\bfrom\s+'([^']+)'/g)].map((m) => m[1]);
            for (const s of specs) expect({ file: f, spec: s, ok: s.startsWith('./') || s === 'zod' }).toEqual({ file: f, spec: s, ok: true });
        }
    });
});
