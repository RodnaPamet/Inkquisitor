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
import { CRATE, checkLayout, checkPart, memoryDesk, type MemoryDesk } from '@/lib/tools/adapters/blender/check-level';
import { WrittenLedger } from '@/lib/tools/adapters/blender/ledger';
import { COMMANDS } from '@/lib/tools/catalogue';
import { sha256Of } from '@/lib/tools/command';
import type { Command, ProjectPath, Session } from '@/lib/tools/contract';
import { RECORDERS, runRecorder } from '@/lib/tools/record-run';
import { takeMachineLock, type MachineLock } from '@/lib/tools/host/machine-lock';
import { askTool, launchTool } from '@/lib/tools/launch';
import { aCall, carriedOut, connected, CONTRACT_CHECKS, dryRunOf, planned } from '../helpers/adapter-contract';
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
        const seen = await s.adapter.observe(await connected(s), { id, version: COMMANDS[id].version, args: args as never, plan: null } as Command, call);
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

describe('an FBX, on Blender itself', () => {
    const TO = 'Models/gate.fbx' as ProjectPath;
    it.each(['unity', 'unreal'] as const)('one for %s is written, opens again, and is known for the same one when it was made at another time', async (engine) => {
        const s = await makeBlenderSubject({ real: { executable, version } });
        const other = await makeBlenderSubject({ real: { executable, version } });
        try {
            const command = { ...exportOf(1), args: { ...exportOf(1).args, engine, to: TO } } as Command;
            const session = await connected(s);
            expect((await carriedOut(s, session, await planned(s, command))).outcome.outcome).toBe('EXECUTED');
            expect(await s.adapter.readBack(session, await planned(s, command), aCall())).toMatchObject({ ok: true, value: { verdict: 'MATCHED' } });
            // Another Blender, a while later: other bytes, and nothing to change.
            expect((await carriedOut(other, await connected(other), await planned(other, command))).outcome.outcome).toBe('EXECUTED');
            const [one, two] = await Promise.all([s, other].map((o) => readFile(path.join(o.projectRoot, TO))));
            expect(one!.equals(two!)).toBe(false);
            await writeFile(path.join(s.projectRoot, TO), two!);
            await new WrittenLedger(s.dataFolder, s.projectRoot).note(TO, sha256Of(two!));
            expect(await dryRunOf(s, await connected(s), await planned(s, command))).toMatchObject({ changes: [], writes: [] });
        } finally {
            await s.dispose();
            await other.dispose();
        }
    });
});

describe('a grey level, on Blender itself', () => {
    const FOLDER = 'Inkquisitor/levels/check';
    const [ONE, TWO] = ['documentone00001', 'documenttwo00001'];
    let s: BlenderSubject;
    let desk: MemoryDesk;
    let session: Session;
    beforeEach(async () => {
        const part = checkPart();
        desk = memoryDesk({ [ONE]: checkLayout(), [TWO]: checkLayout({ ...part, pieces: part.pieces.map((p) => (p.id === CRATE ? { ...p, size: [2, 0.8, 1.2] } : p)) }, 2) });
        s = await makeBlenderSubject({ real: { executable, version }, levels: desk });
        session = await connected(s);
    });
    afterEach(() => s.dispose());

    const long = () => aCall({ deadlineMs: 240_000 });
    async function build(documentId: string, handEdits: object[] = []) {
        const c = await planned(s, { id: 'level.greybox', version: COMMANDS['level.greybox'].version, args: { documentId, buildPartly: false, handEdits }, plan: null } as unknown as Command);
        const { outcome, dry } = await carriedOut(s, session, c, { call: long() });
        const back = outcome.outcome === 'EXECUTED' ? await s.adapter.readBack(session, c, long()) : null;
        return { dry, outcome, back: back?.ok ? back.value : null };
    }
    /** The author at work in the file: a program of the test's own, run in the same Blender. */
    async function byHand(code: string) {
        const at = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ink-blender-by-hand-')));
        const [app, runner, jobFolder, privateFolder] = ['app', 'runner', 'job', 'home'].map((n) => path.join(at, n)) as [string, string, string, string];
        for (const f of [app, runner, jobFolder, privateFolder]) await mkdir(f);
        const file = path.join(s.projectRoot, FOLDER, 'level.blend');
        await copyFile(file, path.join(jobFolder, 'level.blend'));
        await writeFile(path.join(runner, 'runner.py'), `import sys\nimport bpy\njob = sys.argv[sys.argv.index("--job") + 1]\nbpy.ops.wm.open_mainfile(filepath=job + "/level.blend")\nours = {o.get("ink_id"): o for o in bpy.data.objects}\n${code}\nbpy.ops.wm.save_mainfile()\n`);
        const lock = await takeMachineLock(app);
        const ended = await startBlender({ runner, projectRoot: s.projectRoot, lock, mayStart: async () => true })(executable, { jobFolder, privateFolder }, { seconds: 120, signal: never });
        lock.release();
        expect(ended).toMatchObject({ end: 'EXITED', exitCode: 0 });
        await copyFile(path.join(jobFolder, 'level.blend'), file);
        await rm(at, { recursive: true, force: true });
    }

    it('it is built, read back by a second Blender, and changes only what the layout changed', async () => {
        expect((await build(ONE)).back).toMatchObject({ verdict: 'MATCHED', checked: 9, expected: 9 });
        expect((await build(ONE)).dry).toMatchObject({ changes: [], writes: [] });
        const second = await build(TWO);
        expect(second.dry.changes.map((c) => [c.op, c.where, c.fields])).toEqual([['UPDATE', 'level.blend: BOX_000001', ['size']], ['UPDATE', `${FOLDER}/level.glb`, ['places']]]);
        expect(second.back).toMatchObject({ verdict: 'MATCHED' });
    });

    it('a crate moved by hand stops it; left there it stays, and the author’s own object with it', async () => {
        await build(ONE);
        await byHand(`ours["${CRATE}"].location = (0.0, 0.0, 0.0)\nbpy.ops.mesh.primitive_uv_sphere_add(location=(1, 2, 3))\nbpy.context.object.name = "My ball"`);
        const stopped = await build(ONE);
        expect(stopped.outcome).toMatchObject({ outcome: 'FAILED', error: { code: 'EDITED_BY_HAND' } });
        expect(stopped.dry.changes.filter((c) => c.editedByHand)).toMatchObject([{ op: 'UPDATE', inkId: CRATE, fields: ['position'] }]);
        const kept = await build(ONE, [{ inkId: CRATE, choice: 'LEAVE' }]);
        expect(kept.back).toMatchObject({ verdict: 'MATCHED' });
        expect(desk.builds.at(-1)).toMatchObject({ left: [CRATE] });
        await byHand('assert tuple(round(n, 4) for n in bpy.data.objects["My ball"].location) == (1.0, 2.0, 3.0)\nassert tuple(ours["checkcrate000001"].location) == (0.0, 0.0, 0.0)');
    });

    it.each([
        ['stretched', 'scale = (2, 1, 1)', ['size']],
        ['mirrored and moved', 'matrix_basis @= Matrix.Translation((1, 0, 0)) @ Matrix.Diagonal((-1, 1, 1, 1))', ['position']],
        ['made flat', 'scale = (1, 1, 0)', ['size']],
    ])('a crate %s by hand and left is in both files as it stands', async (_, code, fields) => {
        await build(ONE);
        await byHand(`from mathutils import Matrix\nours["${CRATE}"].${code}`);
        expect((await build(ONE)).dry.changes.filter((c) => c.editedByHand)).toMatchObject([{ op: 'UPDATE', inkId: CRATE, fields }]);
        expect((await build(ONE, [{ inkId: CRATE, choice: 'LEAVE' }])).back).toMatchObject({ verdict: 'MATCHED', differences: [] });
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
        expect(Object.fromEntries(run!.results)).toEqual({ 'project.check': 'PASS', 'scene.describe': 'PASS', 'views.capture': 'PASS', 'asset.validate': 'PASS', 'asset.prepare': 'PASS', 'asset.export': 'PASS', 'level.greybox': 'PASS' });
        // the sheet of a model, and of the level it built twice
        expect(run!.pictures).toHaveLength(3);
        await rm(run!.jobsRoot, { recursive: true, force: true });
    } finally {
        process.env.PATH = before;
    }
});
