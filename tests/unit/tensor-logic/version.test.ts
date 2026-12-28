/**
 * The engine's version moves with its semantics (Phase 8.0, DETERMINISM: TENSOR_LOGIC_VERSION).
 *
 * A dissection's support, witnesses and refusals are a function of the engine as well as of its input, so a stored
 * result says which engine made it. This test hashes the files that decide an evaluation — the public module and
 * everything it imports at run time — and fails when they change without the version: bump `TENSOR_LOGIC_VERSION` by
 * one and add the new hash under it in `RECORDED` (the old entries stay: they are the history). The mechanism is
 * `tests/unit/ai/guard-rules-version.test.ts`'s. The test oracle (`reference.ts`) is not in the closure and does not
 * move the version.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { resolveSpecifier } from '../../helpers/client-import-graph';
import { TENSOR_LOGIC_VERSION } from '@/lib/tensor-logic';

/** The files whose content decides an evaluation. The closure test below holds this list to the import graph. */
const ENGINE_FILES = [
    'src/lib/tensor-logic/index.ts',
    'src/lib/tensor-logic/closure.ts',
    'src/lib/tensor-logic/compile.ts',
    'src/lib/tensor-logic/compiled.ts',
    'src/lib/tensor-logic/constants.ts',
    'src/lib/tensor-logic/engine.ts',
    'src/lib/tensor-logic/load.ts',
    'src/lib/tensor-logic/results.ts',
    'src/lib/tensor-logic/schema.ts',
    'src/lib/tensor-logic/sort.ts',
] as const;
/** The version file itself: changing the number is not a change of semantics. */
const VERSION_FILE = 'src/lib/tensor-logic/version.ts';
const ROOT = path.join(__dirname, '../../..');

/** Each version and the hash of the engine files it names. */
const RECORDED: Readonly<Record<number, string>> = {
    // Phase 8.0: the engine as first released (its review's fixes made before any result was stored or committed).
    1: 'sha256:e9bdd4a160aa0f7731c4615e581bbe5e728a6711160df4a7f44ab1051650ea53',
};

function engineHash(): string {
    const h = createHash('sha256');
    for (const f of ENGINE_FILES) {
        h.update(`${f}\0`);
        h.update(readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n'));
        h.update('\0');
    }
    return `sha256:${h.digest('hex')}`;
}

it('the engine files hash to what the current version records (else bump TENSOR_LOGIC_VERSION and record the hash)', () => {
    expect(Number.isInteger(TENSOR_LOGIC_VERSION) && TENSOR_LOGIC_VERSION >= 1).toBe(true);
    expect({ version: TENSOR_LOGIC_VERSION, hash: engineHash() }).toEqual({ version: TENSOR_LOGIC_VERSION, hash: RECORDED[TENSOR_LOGIC_VERSION] });
});

it('versions only move forward: every recorded version up to the current one, and none past it', () => {
    const versions = Object.keys(RECORDED).map(Number).sort((a, b) => a - b);
    expect(versions).toEqual(Array.from({ length: TENSOR_LOGIC_VERSION }, (_, i) => i + 1));
});

/** The source files `file` imports at run time (relative or `@/`), resolved to repository paths. */
function importsOf(file: string): string[] {
    const src = readFileSync(path.join(ROOT, file), 'utf8');
    const out: string[] = [];
    for (const m of src.matchAll(/^(?:import|export)\s+(?!type\b)[^'";]*?from\s+'([^']+)'/gm)) {
        const found = resolveSpecifier(m[1], path.join(ROOT, file));
        if (found) out.push(path.relative(ROOT, found).split(path.sep).join('/'));
    }
    return out;
}

it('the hashed files are exactly the public module and everything it imports (a new import cannot change answers unseen)', () => {
    const seen = new Set<string>();
    const queue = ['src/lib/tensor-logic/index.ts'];
    while (queue.length > 0) {
        const f = queue.pop()!;
        if (seen.has(f)) continue;
        seen.add(f);
        queue.push(...importsOf(f));
    }
    seen.delete(VERSION_FILE);
    expect([...seen].sort()).toEqual([...ENGINE_FILES].sort());
    expect(seen.has('src/lib/tensor-logic/reference.ts')).toBe(false);
});
