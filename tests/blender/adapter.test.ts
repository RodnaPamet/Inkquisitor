/**
 * THE ADAPTER ON A REAL BLENDER (Phase 14.2): `npm run test:blender`, which needs `INK_BLENDER` (the program) and, on
 * Linux, bubblewrap (`EXPORT_BWRAP_PATH`). The nightly `Blender` workflow runs it. It never skips: without a Blender it
 * fails. The faults of the channel are the fake runner's (`tests/unit/tools/blender`), because Blender has none to offer.
 */
import { copyFile, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { boxGlb } from '@/lib/tools/adapters/blender/check-box';
import { BLENDER_MEMORY_MAX_BYTES, blenderProfile, startBlender } from '@/lib/tools/adapters/blender/launch';
import type { Command } from '@/lib/tools/contract';
import { RECORDERS, runRecorder } from '@/lib/tools/record-run';
import { takeMachineLock, type MachineLock } from '@/lib/tools/host/machine-lock';
import { askTool, launchTool } from '@/lib/tools/launch';
import { aCall, carriedOut, connected, CONTRACT_CHECKS, planned } from '../helpers/adapter-contract';
import { EXPORTED, exportOf, makeBlenderSubject, type BlenderSubject } from '../helpers/blender-tool';

jest.setTimeout(300_000);

const executable = process.env.INK_BLENDER ?? '';
const never = new AbortController().signal;
let version = '';

beforeAll(async () => {
    if (!path.isAbsolute(executable)) throw new Error('INK_BLENDER has to name the Blender to test, by its full path');
    const at = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ink-blender-version-')));
    const lock = await takeMachineLock(at);
    const job = path.join(at, 'job');
    await mkdir(job);
    const said = await askTool({ args: ['--version'], timeMaxMs: 60_000 }, { executable, apart: [], jobFolder: job }, { lock, signal: never });
    lock.release();
    await rm(at, { recursive: true, force: true });
    version = /^Blender (\d+\.\d+\.\d+)/m.exec(said.text)?.[1] ?? '';
    expect(version).toMatch(/^5\.2\./);
});

describe('the contract of a tool adapter: Blender itself', () => {
    let s: BlenderSubject;
    beforeEach(async () => {
        s = await makeBlenderSubject({ real: { executable, version } });
    });
    afterEach(() => s.dispose());

    const checks = CONTRACT_CHECKS.filter((c) => !/ under /.test(c.name));
    it('there are checks to run', () => expect(checks.length).toBeGreaterThan(8));
    for (const check of checks) it(check.name, () => check.run(s));

    const observe = async (id: Command['id'], args: object) => {
        const call = aCall({ deadlineMs: 120_000 });
        const seen = await s.adapter.observe(await connected(s), { id, version: 1, args: args as never, plan: null }, call);
        if (!seen.ok) throw new Error(`${id}: ${seen.error.code} ${seen.error.detail ?? ''}`);
        return { ...seen.value, folder: path.join(s.jobsRoot, call.callId) };
    };
    const reportOf = async (r: Awaited<ReturnType<typeof observe>>) => JSON.parse(await readFile(path.join(r.folder, r.outputs[0]!.jobPath), 'utf8')) as Record<string, unknown>;

    it('it measures a box it knows, says what is in a model by the model’s own names, and checks it', async () => {
        expect(await reportOf(await observe('project.check', {}))).toEqual({ tool: 'BLENDER', toolVersion: version, metresPerUnit: 1, up: 'Z', unsaved: false, warnings: [] });
        expect(await reportOf(await observe('scene.describe', { file: 'box-2.glb', inkIds: null, limit: 10 }))).toMatchObject({ triangles: 12, sizeMetres: [2, 1, 1], truncated: false, objects: [{ name: 'Cube.002', type: 'MESH' }] });
        const checked = await reportOf(await observe('asset.validate', { file: 'box-1.glb' }));
        expect(checked).toMatchObject({ triangles: 12 });
        expect((checked.checks as { id: string }[]).map((c) => c.id)).toEqual(expect.arrayContaining(['loose-points', 'pivot']));
    });

    it('it draws the sheet that was asked for', async () => {
        const drawn = await observe('views.capture', { file: 'box-1.glb', views: ['FRONT', 'THREE_QUARTER'], width: 96, height: 96 });
        const png = await readFile(path.join(drawn.folder, drawn.outputs[0]!.jobPath));
        expect([png.subarray(1, 4).toString(), png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual(['PNG', 480, 96]);
    });

    it('the file it wrote opens again, holds the same triangles, and is the same bytes from another start', async () => {
        const session = await connected(s);
        const done = await carriedOut(s, session, await planned(s, exportOf(1)));
        expect(done.outcome.outcome).toBe('EXECUTED');
        const first = await readFile(path.join(s.projectRoot, EXPORTED));
        const other = await makeBlenderSubject({ real: { executable, version } });
        try {
            expect((await carriedOut(other, await connected(other), await planned(other, exportOf(1)))).outcome.outcome).toBe('EXECUTED');
            expect((await readFile(path.join(other.projectRoot, EXPORTED))).equals(first)).toBe(true);
        } finally {
            await other.dispose();
        }
        // nothing of a dry run or a read-back is left behind
        expect((await readdir(s.jobsRoot)).filter((n) => n.startsWith('own-') || n.endsWith('.home'))).toEqual([]);
    });
});

describe('what Blender is started with, by a program in the place of ours', () => {
    let top: string;
    let lock: MachineLock;
    const at = (...p: string[]) => path.join(top, ...p);
    beforeEach(async () => {
        top = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ink-blender-start-')));
        for (const n of ['Project', 'runner', 'app']) await mkdir(at(n));
        lock = await takeMachineLock(at('app'));
        await writeFile(at('Project', 'box.glb'), boxGlb([1, 1, 1]));
    });
    afterEach(async () => {
        lock.release();
        await rm(top, { recursive: true, force: true });
    });
    async function place() {
        const [jobFolder, privateFolder] = [at('job'), at('job.home')];
        await mkdir(jobFolder);
        await mkdir(privateFolder);
        return { jobFolder, privateFolder };
    }

    it('its environment is ours alone, the job folder is all it can write in, and it reaches no address', async () => {
        await copyFile(path.join(__dirname, 'probe.py'), at('runner', 'runner.py'));
        const planted = { INK_PLANTED: 'a secret', DATABASE_URL: 'postgresql://a:b@c/d', PYTHONPATH: at('Project'), BLENDER_USER_SCRIPTS: at('Project') };
        const before = Object.fromEntries(Object.keys(planted).map((n) => [n, process.env[n]]));
        Object.assign(process.env, planted);
        try {
            const folders = await place();
            const ended = await startBlender({ runner: at('runner'), projectRoot: at('Project'), lock, mayStart: async () => true })(executable, folders, { seconds: 120, signal: never });
            expect(ended).toMatchObject({ end: 'EXITED', exitCode: 0, gone: true });
            const seen = JSON.parse(await readFile(path.join(folders.jobFolder, 'seen.json'), 'utf8')) as { environment: Record<string, string>; wrote: string[]; readable: string[]; network: boolean; pid1: string };
            expect(Object.keys(seen.environment).filter((n) => n in planted)).toEqual([]);
            expect(seen.environment).toMatchObject({ HOME: folders.privateFolder, TMPDIR: folders.privateFolder, LANG: 'C.UTF-8', TZ: 'UTC', PYTHONHASHSEED: '0' });
            expect(seen.wrote).toEqual(['job', 'home']);
            expect(seen.readable).toEqual([]);
            expect(seen.network).toBe(false);
            expect(await readdir(at('Project'))).toEqual(['box.glb']);
        } finally {
            for (const [n, v] of Object.entries(before)) if (v === undefined) delete process.env[n];
            else process.env[n] = v;
        }
    });

    it.each([
        ['its time', 'import time\ntime.sleep(600)\n', { timeMaxMs: 6_000 }, 'TOO_LONG'],
        ['its memory', "import subprocess, sys, time\nsubprocess.Popen(['/bin/sleep', '600'])\nheld = []\nwhile True:\n    held.append(bytearray(64 * 1024 * 1024))\n    time.sleep(0.01)\n", { memoryMaxBytes: 1_024 ** 3 }, 'TOO_MUCH_MEMORY'],
    ])('over %s it is ended with all it started, and says which', async (_, code, over, end) => {
        await writeFile(at('runner', 'runner.py'), code);
        const tool = await launchTool({ ...blenderProfile(at('runner'), 120), ...over }, { executable, projectRoot: at('Project'), ...(await place()) }, { lock, signal: never });
        expect(await tool.over).toMatchObject({ end, gone: true });
        expect(lock.busy()).toBe(false);
    });

    it('an error in Python ends it with 3', async () => {
        await writeFile(at('runner', 'runner.py'), "raise RuntimeError('no')\n");
        const ended = await startBlender({ runner: at('runner'), projectRoot: at('Project'), lock, mayStart: async () => true })(executable, await place(), { seconds: 120, signal: never });
        expect(ended).toMatchObject({ end: 'EXITED', exitCode: 3 });
        expect(BLENDER_MEMORY_MAX_BYTES).toBe(4 * 1_024 ** 3);
    });
});

it('every command the engine recorder drives holds on this Blender (no record is written here)', async () => {
    const before = process.env.PATH;
    process.env.PATH = `${path.dirname(executable)}${path.delimiter}${before}`;
    try {
        const run = await runRecorder(await RECORDERS.BLENDER!(), (found) => found.find((i) => i.toolVersion === version) ?? null, { signal: never, deadlineMs: 120_000 });
        expect(run?.installation).toMatchObject({ tool: 'BLENDER', toolVersion: version, supported: 'YES' });
        expect(Object.fromEntries(run!.results)).toEqual({ 'project.check': 'PASS', 'scene.describe': 'PASS', 'views.capture': 'PASS', 'asset.validate': 'PASS', 'asset.export': 'PASS' });
        expect(run!.pictures).toHaveLength(1);
        await rm(run!.jobsRoot, { recursive: true, force: true });
    } finally {
        process.env.PATH = before;
    }
});
