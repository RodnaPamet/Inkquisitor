/**
 * A STAND-IN FOR BLENDER AND OUR RUNNER (Phase 14.2): it reads a real job folder and leaves a real result, and no program
 * starts. What it exports is the model it was given with the words "fake export" in its `asset`, so the same job gives the
 * same bytes, another model gives others, and the file opens. A test may put a fault of the runner's own in its way.
 *
 * ITS `.blend` is a line of JSON (`FakeScene`, 14.3): what stands in the scene, ours and the author's. `editScene` is the
 * author at work in it.
 *
 * A MODEL MADE READY (14.4) is that model again, a file for each level, each with its level among the same words; `notMade`
 * says from which level on there is none. Its materials get the names of the job. The shape to bump into is the model's own:
 * none is made here.
 *
 * ITS FBX is a line of JSON too, with the hour it was made in it: made twice, two files with one content.
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { StartRunner } from '@/lib/tools/adapters/blender/launch';
import { sha256Of } from '@/lib/tools/command';
import type { GreyPlace } from '@/lib/tools/adapters/blender/job';
import { fakePicture } from '@/lib/tools/fake/picture';
import { packGlb } from './glb';

export const FAKE_BLENDER = '5.2.6';

interface Params {
    file?: string;
    cellPixels?: number;
    earlier?: string;
    blend?: string;
    glb?: string;
    sheet?: string;
    places?: GreyPlace[];
    release?: string[];
    level?: number;
    ratios?: number[];
    names?: { mesh: string; material: string; texture: string };
    preset?: 'UNITY' | 'UNREAL';
    shape?: string;
}
type Turn = GreyPlace['rotation'];
export interface FakeThing {
    name: string;
    inkId: string | null;
    copyOf: string | null;
    kind: string | null;
    base: number[];
    rotation: Turn;
    size: number[] | null;
}
export interface FakeScene {
    things: FakeThing[];
}
const FBX = 'FAKE-FBX ';
let hour = 0;
export const fbxOf = (model: Buffer, preset: string): Buffer => Buffer.from(FBX + JSON.stringify({ hour: ++hour, triangles: trianglesOf(model), content: sha256Of(`${preset} ${sha256Of(model)}`) }));
const readFbx = (bytes: Buffer): { triangles: number; content: string } => JSON.parse(bytes.toString('utf8').slice(FBX.length)) as { triangles: number; content: string };

const HEAD = 'FAKE-BLEND ';
export const sceneOf = (blend: Buffer): FakeScene => JSON.parse(blend.toString('utf8').slice(HEAD.length)) as FakeScene;
/** What the author does in the scene, and saves. */
export function editScene(blend: Buffer, edit: (scene: FakeScene, thing: (inkId: string) => FakeThing) => void): Buffer {
    const scene = sceneOf(blend);
    edit(scene, (inkId) => scene.things.find((t) => t.inkId === inkId)!);
    return Buffer.from(HEAD + JSON.stringify(scene));
}
/** The other axes: this stand-in's own, and nothing of the product's. */
const glbOf = ({ things }: FakeScene): Buffer => {
    const ours = things.filter((t) => t.inkId);
    const sized = ours.filter((t) => t.size);
    return packGlb({
        asset: { version: '2.0' },
        nodes: ours.map((t) => ({
            name: t.name,
            translation: [t.base[0], t.base[2], -t.base[1]!],
            rotation: [t.rotation.x, t.rotation.z, -t.rotation.y, t.rotation.w],
            ...(t.size ? { mesh: sized.indexOf(t) } : {}),
            extras: { ink_id: t.inkId },
        })),
        meshes: sized.map((_, i) => ({ primitives: [{ attributes: { POSITION: i } }] })),
        accessors: sized.map(({ size }) => ({ min: [-size![0]! / 2, 0, -size![1]! / 2], max: [size![0]! / 2, size![2], size![1]! / 2] })),
    });
};
function built({ places, release }: Params, earlier: FakeScene | null, mirrored: boolean): FakeScene {
    const had = new Map((earlier?.things ?? []).flatMap((t) => (t.inkId ? [[t.inkId, t] as const] : [])));
    const theirs = (earlier?.things ?? []).flatMap((t) => (!t.inkId || release!.includes(t.inkId) ? [{ ...t, inkId: null, copyOf: null, kind: null }] : []));
    const ours = places!.map((p): FakeThing => (p.keep ? had.get(p.inkId)! : { name: `INK_${p.name}`, inkId: p.inkId, copyOf: null, kind: p.kind, base: mirrored ? [-p.position[0]!, p.position[1]!, p.position[2]!] : p.position, rotation: p.rotation, size: p.size }));
    return { things: [...ours, ...theirs] };
}

export interface GivenJob {
    jobId: string;
    inputs: { file: string }[];
    commands: { id: string; name: string; params: Params }[];
}
interface Written {
    result: Record<string, unknown> & { outputs: { file: string; sha256: string; bytes: number }[] };
    exitCode: number;
    /** The result stays as the test left it on the disk. */
    asLeft?: true;
}

const jsonOf = (glb: Buffer): { asset: Record<string, unknown>; nodes: { name: string }[]; materials?: { name?: string }[]; accessors: { count: number }[]; meshes: { primitives: { indices: number }[] }[] } => JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
const exported = (glb: Buffer, { level = 0, names }: Params): Buffer => {
    const json = jsonOf(glb);
    const text = Buffer.from(JSON.stringify({ ...json, ...(names && json.materials ? { materials: json.materials.map((m, i) => ({ ...m, name: names.material + (i ? `_${String(i + 1).padStart(2, '0')}` : '') })) } : {}), asset: { ...json.asset, generator: level ? `fake export, level ${level}` : 'fake export' } }));
    const padded = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
    const rest = glb.subarray(20 + glb.readUInt32LE(12));
    const head = Buffer.from(glb.subarray(0, 20));
    head.writeUInt32LE(20 + padded.length + rest.length, 8);
    head.writeUInt32LE(padded.length, 12);
    return Buffer.concat([head, padded, rest]);
};
const trianglesOf = (glb: Buffer): number => {
    const { accessors, meshes } = jsonOf(glb);
    return meshes.flatMap((m) => m.primitives).reduce((n, p) => n + accessors[p.indices]!.count / 3, 0);
};

export interface FakeRunner {
    readonly start: StartRunner;
    /** The job folders it was given, in order. */
    readonly jobs: string[];
    /** What each of them asked. */
    readonly asked: GivenJob[];
    /** Between the work and the answer: the folder may be changed, and what is said of it. Once. */
    next: ((folder: string, said: Written) => Promise<void> | void) | null;
    /** A fault: it takes left for right when it builds, in both files or in the GLB alone. */
    mirrored: boolean | 'GLB';
    /** The first smaller version of a model that is not made, and why. */
    notMade: { from: number; reason: string } | null;
    /** How many parts had UVs and kept them. */
    kept: number;
}

export function fakeRunner(o: { blender?: string } = {}): FakeRunner {
    const jobs: string[] = [];
    const asked: GivenJob[] = [];
    const runner: FakeRunner = {
        jobs,
        asked,
        next: null,
        mirrored: false,
        notMade: null,
        kept: 0,
        start: async (_executable, { jobFolder, privateFolder }, { signal }) => {
            jobs.push(jobFolder);
            if ((await readdir(privateFolder)).length > 0) throw new Error('the private folder is not empty');
            const job = JSON.parse(await readFile(path.join(jobFolder, 'job.json'), 'utf8')) as GivenJob;
            asked.push(job);
            await mkdir(path.join(jobFolder, 'out'));
            let model = Buffer.alloc(0);
            const read = (file: string) => readFile(path.join(jobFolder, file));
            const outputs: Written['result']['outputs'] = [];
            const leave = async (file: string, bytes: Buffer) => {
                await writeFile(path.join(jobFolder, file), bytes);
                outputs.push({ file, sha256: sha256Of(bytes), bytes: bytes.length });
            };
            const commands = [];
            for (const { id, name, params } of job.commands) {
                const metrics: Record<string, unknown> = {};
                const more: Record<string, unknown> = {};
                if (name === 'asset.import' && params.file!.endsWith('.fbx')) {
                    const { triangles, content } = readFbx(await read(params.file!));
                    Object.assign(metrics, { objects: [], triangles, contentSha256: content });
                } else if (name === 'asset.import') {
                    model = await read(params.file!);
                    metrics.objects = jsonOf(model).nodes.map((n, i) => ({ id: `o${i}`, name: n.name, type: 'MESH' }));
                    metrics.triangles = trianglesOf(model);
                }
                if (name === 'blockout.build') {
                    const scene = built(params, params.earlier ? sceneOf(await read(params.earlier)) : null, runner.mirrored === true);
                    await leave(params.blend!, Buffer.from(HEAD + JSON.stringify(scene)));
                    await leave(params.glb!, glbOf(runner.mirrored === 'GLB' ? { things: scene.things.map((t) => ({ ...t, base: [-t.base[0]!, ...t.base.slice(1)] })) } : scene));
                    await leave(params.sheet!, fakePicture(256, 256, 0));
                }
                if (name === 'scene.describe' && params.file) {
                    const { things } = sceneOf(await read(params.file));
                    metrics.objects = things.map((o, i) => ({ id: `o${i}`, type: o.size ? 'MESH' : 'EMPTY', parent: null, position: o.base, ...o }));
                    metrics.triangles = 12 * things.filter((o) => o.size).length;
                    metrics.sizeMetres = [1, 1, 1];
                } else if (name === 'scene.describe') {
                    metrics.objects = jsonOf(model).nodes.map((n, i) => ({ id: `o${i}`, name: n.name, type: 'MESH', inkId: null, parent: null }));
                    metrics.triangles = trianglesOf(model);
                    metrics.sizeMetres = [1, 3, 2];
                }
                if (name === 'asset.validate') more.checks = [{ id: 'loose-points', result: 'PASS', value: 0, limit: 0 }, { id: 'pivot', result: 'WARN', object: 'o0' }];
                if (name === 'render.sheet') await leave(params.file!, fakePicture(params.cellPixels! * 5, params.cellPixels!, 0));
                if (name === 'uv.auto') Object.assign(metrics, { parts: jsonOf(model).nodes.length, kept: runner.kept, islands: 1 });
                if (name === 'mesh.collision') Object.assign(metrics, { shape: params.shape, triangles: 12, points: 8, replaced: 1 });
                if (name === 'export.gltf' || name === 'export.fbx') {
                    const none = runner.notMade !== null && (params.level ?? 0) >= runner.notMade.from;
                    metrics.written = !none;
                    if (none) metrics.reason = runner.notMade!.reason;
                    else {
                        const glb = exported(model, params);
                        const bytes = name === 'export.fbx' ? fbxOf(glb, params.preset!) : glb;
                        metrics.triangles = trianglesOf(glb);
                        if (name === 'export.fbx') metrics.contentSha256 = readFbx(bytes).content;
                        await leave(params.file!, bytes);
                    }
                }
                commands.push({ id, name, status: 'DONE', seconds: 0, metrics, ...more });
            }
            const said: Written = { result: { schema: 'blender-result/4', jobId: job.jobId, status: 'SUCCEEDED', blender: o.blender ?? FAKE_BLENDER, commands, outputs, error: null }, exitCode: 0 };
            const change = runner.next;
            runner.next = null;
            await writeFile(path.join(jobFolder, 'result.json'), JSON.stringify(said.result));
            if (change) {
                await change(jobFolder, said);
                if (!said.asLeft) await writeFile(path.join(jobFolder, 'result.json'), JSON.stringify(said.result));
            }
            if (signal.aborted) return { end: 'STOPPED', exitCode: null, gone: true };
            return { end: 'EXITED', exitCode: said.exitCode, gone: true };
        },
    };
    return runner;
}
