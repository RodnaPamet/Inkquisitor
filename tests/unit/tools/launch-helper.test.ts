/** THE SECOND FORM OF THE LAUNCH POLICY (Phase 13.6): a small program of a step's own, such as Git, on real programs. */
/** While true, the watch over a running program sees nothing: what leaves its tree is not found again. */
let blind = false;
jest.mock('@/lib/tools/host/processes', () => {
    const real = jest.requireActual<typeof import('@/lib/tools/host/processes')>('@/lib/tools/host/processes');
    return { ...real, remember: (async (...of) => (blind ? undefined : real.remember(...of))) as typeof real.remember };
});

import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startOf } from '@/lib/tools/host/processes';
import { takeMachineLock } from '@/lib/tools/host/machine-lock';
import { askTool, startHelper, type HelperPlace, type HelperProfile } from '@/lib/tools/launch';

let top: string;
let place: HelperPlace;
const never = new AbortController().signal;
beforeEach(() => {
    top = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'ink-helper-')));
    mkdirSync(path.join(top, 'Project'));
    place = { executable: process.execPath, folder: top, projectRoot: path.join(top, 'Project') };
});
afterEach(() => {
    blind = false;
    rmSync(top, { recursive: true, force: true });
});
const node = (code: string, over: Partial<HelperProfile> = {}): HelperProfile => ({ id: 'test', args: ['-e', code], memoryMaxBytes: 1_024 ** 3, timeMaxMs: 60_000, ...over });

it('is given its arguments whole, our constants and nothing of ours, and both of its outputs come back', async () => {
    const h = await startHelper(node('console.log(JSON.stringify([process.argv.slice(1), process.env])); console.error("beside"); process.stdin.on("end", () => process.exit(3)).resume()', { environment: { GIT_LFS_SKIP_SMUDGE: '1', PATH: '/ours' } }), place, {
        signal: never,
        environment: { HOME: '/home/author', DATABASE_URL: 'postgresql://a', NODE_OPTIONS: '--require /evil.js', GIT_DIR: '/elsewhere' },
    });
    expect(await h.over).toMatchObject({ end: 'EXITED', exitCode: 3 });
    const [args, env] = JSON.parse(h.output().toString()) as [string[], Record<string, string>];
    expect(args).toEqual([]);
    expect(env).toMatchObject({ HOME: '/home/author', GIT_LFS_SKIP_SMUDGE: '1', PATH: '/ours' });
    expect(Object.keys(env)).not.toEqual(expect.arrayContaining([expect.stringMatching(/DATABASE_URL|NODE_OPTIONS|GIT_DIR/)]));
    expect(h.said()).toBe('beside\n');
});

it('is written to while it lives, and takes nothing after its end', async () => {
    const pieces: string[] = [];
    let first: () => void;
    const answered = new Promise<void>((r) => (first = r));
    const h = await startHelper(node('process.stdin.on("data", (d) => process.stdout.write("> " + d)).on("end", () => process.exit(0))'), place, { signal: never, input: true, onOutput: (p) => (pieces.push(p.toString()), first()) });
    expect(h.write('one\n')).toBe(true);
    await answered;
    h.endInput();
    expect(h.write('two\n')).toBe(false);
    expect(await h.over).toMatchObject({ end: 'EXITED', exitCode: 0 });
    expect([pieces.join(''), h.output().length, h.write('three\n')]).toEqual(['> one\n', 0, false]);
});

it('one that no longer listens does not break us', async () => {
    const h = await startHelper(node('process.stdin.destroy(); setTimeout(() => process.exit(0), 300)'), place, { signal: never, input: true });
    for (let i = 0; i < 50; i++) h.write('x'.repeat(100_000));
    expect(await h.over).toMatchObject({ end: 'EXITED' });
});

it('ends when it prints more than it may, when its time is up, and when it is called off', async () => {
    const much = await startHelper(node('setInterval(() => process.stdout.write("x".repeat(1000)), 1)', { outputMaxBytes: 5_000 }), place, { signal: never });
    expect(await much.over).toMatchObject({ end: 'TOO_MUCH_OUTPUT' });
    expect(much.output().length).toBe(5_000);
    expect(await (await startHelper(node('setInterval(() => {}, 1000)', { timeMaxMs: 300 }), place, { signal: never })).over).toMatchObject({ end: 'TOO_LONG' });
    const off = new AbortController();
    const h = await startHelper(node('console.log(process.pid); setInterval(() => {}, 1000)'), place, { signal: off.signal });
    while (h.output().length === 0) await new Promise((r) => setTimeout(r, 20));
    off.abort();
    expect((await h.over).end).not.toBe('EXITED');
    expect(await startOf(Number(h.output().toString()))).toBeNull();
    await expect(startHelper(node(''), place, { signal: off.signal })).rejects.toThrow();
});

it('one that ends by itself after printing more than it may is not taken for one that said it all', async () => {
    for (let i = 0; i < 5; i++) {
        const h = await startHelper(node('process.stdout.write("x".repeat(5_001))', { outputMaxBytes: 5_000 }), place, { signal: never });
        expect(await h.over).toMatchObject({ end: 'TOO_MUCH_OUTPUT' });
    }
    // At the bound it is whole.
    const h = await startHelper(node('process.stdout.write("x".repeat(5_000))', { outputMaxBytes: 5_000 }), place, { signal: never });
    expect([await h.over, h.output().length]).toEqual([expect.objectContaining({ end: 'EXITED', exitCode: 0 }), 5_000]);
});

it('one whose output was still open when we stopped reading is not taken for one that said it all', async () => {
    // Another program, out of the first one's group, holds the pipe for longer than we wait. The watch would find it in time
    // or not, by chance, and one that is found is ended, and its output whole.
    blind = true;
    const code = 'const c = require("node:child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { detached: true, stdio: ["ignore", "inherit", "ignore"] }); c.unref(); process.stdout.write(String(c.pid), () => process.exit(0))';
    const h = await startHelper(node(code), place, { signal: never });
    const over = await h.over;
    const other = Number(h.output().toString());
    try {
        process.kill(other);
    } catch {
        // It went with the tree.
    }
    expect(over).toMatchObject({ end: 'TOO_LONG', exitCode: 0 });
});

it('a question whose answer was still open when we stopped reading is a cut one, however short (13.4, joined with 13.6)', async () => {
    mkdirSync(path.join(top, 'app data'));
    mkdirSync(path.join(top, 'job'));
    const lock = await takeMachineLock(path.join(top, 'app data'));
    try {
        const ask = (code: string) => askTool({ args: ['-e', code], timeMaxMs: 20_000 }, { executable: process.execPath, apart: [place.projectRoot!], jobFolder: path.join(top, 'job') }, { lock, signal: never });
        expect(await ask('process.stdout.write("5.2.6")')).toEqual({ end: 'EXITED', exitCode: 0, text: '5.2.6', cut: false });
        // Another program, out of the first one's group, holds the pipe for longer than we wait.
        blind = true;
        const held = await ask('const c = require("node:child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { detached: true, stdio: ["ignore", "inherit", "ignore"] }); c.unref(); process.stdout.write(String(c.pid), () => process.exit(0))');
        try {
            process.kill(Number(held.text));
        } catch {
            // It went with the tree.
        }
        expect(held).toMatchObject({ exitCode: 0, cut: true });
    } finally {
        lock.release();
    }
});

it('is never a program of the project’s, nor one that is looked up', async () => {
    const own = path.join(place.projectRoot!, 'git');
    writeFileSync(own, '#!/bin/sh\n');
    chmodSync(own, 0o755);
    await expect(startHelper(node(''), { ...place, executable: own }, { signal: never })).rejects.toMatchObject({ reason: 'INSIDE_THE_PROJECT' });
    await expect(startHelper(node(''), { ...place, executable: 'git' }, { signal: never })).rejects.toMatchObject({ reason: 'NOT_A_FULL_PATH' });
    // One that is about no project may start anywhere of ours.
    expect(await (await startHelper(node(''), { ...place, projectRoot: null }, { signal: never })).over).toMatchObject({ exitCode: 0 });
});
