/**
 * `next build` gives its type check a heap that holds the project (next.config.mjs, `BUILD_TYPE_CHECK_HEAP_MB`;
 * owner decision 2026-12-30). The check is a `tsc` child process that takes the build process's NODE_OPTIONS, so
 * the config sets it there for `next build` alone: a heap the caller set is kept, and `next dev`,
 * `next start` and any other process that loads the file are left as they were.
 *
 * Each case runs in a child Node, the config loaded as Next loads it, from a script whose name is `next` (the
 * argv Next's own binary has), with the NODE_OPTIONS the case names.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

const CONFIG = pathToFileURL(path.resolve(__dirname, '../../../next.config.mjs')).href;
let dir: string;
let bin: string;

beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'next-build-heap-'));
    bin = path.join(dir, 'next');
    writeFileSync(bin, `await import(${JSON.stringify(CONFIG)});\nprocess.stdout.write(JSON.stringify(process.env.NODE_OPTIONS ?? null));\n`);
    writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** NODE_OPTIONS as the config leaves it, for `next <command>` started with `nodeOptions` (null: unset). */
function after(command: string, nodeOptions: string | null): string | null {
    const env: NodeJS.ProcessEnv = { NODE_ENV: 'test', PATH: process.env.PATH, SKIP_ENV_VALIDATION: '1', ...(nodeOptions === null ? {} : { NODE_OPTIONS: nodeOptions }) };
    return JSON.parse(execFileSync(process.execPath, [bin, command], { env, encoding: 'utf8', timeout: 60_000 })) as string | null;
}

describe("the type check's heap", () => {
    it('is set for next build when nobody set one', () => {
        expect(after('build', null)).toBe('--max-old-space-size=8192');
        expect(after('build', '')).toBe('--max-old-space-size=8192');
    });

    it('keeps the other options the build was started with', () => {
        expect(after('build', '--enable-source-maps')).toBe('--enable-source-maps --max-old-space-size=8192');
    });

    it('keeps a heap the caller chose, smaller or larger, in either spelling', () => {
        expect(after('build', '--max-old-space-size=2048')).toBe('--max-old-space-size=2048');
        expect(after('build', '--max_old_space_size=12000')).toBe('--max_old_space_size=12000');
    });

    it('leaves next dev and next start as they were', () => {
        expect(after('start', null)).toBeNull();
        expect(after('dev', '--enable-source-maps')).toBe('--enable-source-maps');
    });
});
