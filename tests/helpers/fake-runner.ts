/**
 * A STAND-IN FOR BLENDER AND OUR RUNNER (Phase 14.2): it reads a real job folder and leaves a real result, and no program
 * starts. What it exports is the model it was given with the words "fake export" in its `asset`, so the same job gives the
 * same bytes, another model gives others, and the file opens. A test may put a fault of the runner's own in its way.
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { StartRunner } from '@/lib/tools/adapters/blender/launch';
import { sha256Of } from '@/lib/tools/command';
import { fakePicture } from '@/lib/tools/fake/picture';

export const FAKE_BLENDER = '5.2.6';

interface GivenJob {
    jobId: string;
    inputs: { file: string }[];
    commands: { id: string; name: string; params: { file?: string; cellPixels?: number } }[];
}
interface Written {
    result: Record<string, unknown> & { outputs: { file: string; sha256: string; bytes: number }[] };
    exitCode: number;
    /** The result stays as the test left it on the disk. */
    asLeft?: true;
}

const jsonOf = (glb: Buffer): { asset: Record<string, unknown>; nodes: { name: string }[]; accessors: { count: number }[]; meshes: { primitives: { indices: number }[] }[] } => JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
const exported = (glb: Buffer): Buffer => {
    const json = jsonOf(glb);
    const text = Buffer.from(JSON.stringify({ ...json, asset: { ...json.asset, generator: 'fake export' } }));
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
    /** Between the work and the answer: the folder may be changed, and what is said of it. Once. */
    next: ((folder: string, said: Written) => Promise<void> | void) | null;
}

export function fakeRunner(o: { blender?: string } = {}): FakeRunner {
    const jobs: string[] = [];
    const runner: FakeRunner = {
        jobs,
        next: null,
        start: async (_executable, { jobFolder, privateFolder }, { signal }) => {
            jobs.push(jobFolder);
            if ((await readdir(privateFolder)).length > 0) throw new Error('the private folder is not empty');
            const job = JSON.parse(await readFile(path.join(jobFolder, 'job.json'), 'utf8')) as GivenJob;
            await mkdir(path.join(jobFolder, 'out'));
            let model = Buffer.alloc(0);
            const outputs: Written['result']['outputs'] = [];
            const leave = async (file: string, bytes: Buffer) => {
                await writeFile(path.join(jobFolder, file), bytes);
                outputs.push({ file, sha256: sha256Of(bytes), bytes: bytes.length });
            };
            const commands = [];
            for (const { id, name, params } of job.commands) {
                const metrics: Record<string, unknown> = {};
                const more: Record<string, unknown> = {};
                if (name === 'asset.import') {
                    model = await readFile(path.join(jobFolder, params.file!));
                    metrics.objects = jsonOf(model).nodes.map((n, i) => ({ id: `o${i}`, name: n.name, type: 'MESH' }));
                    metrics.triangles = trianglesOf(model);
                }
                if (name === 'scene.describe') {
                    metrics.objects = jsonOf(model).nodes.map((n, i) => ({ id: `o${i}`, name: n.name, type: 'MESH', inkId: null, parent: null }));
                    metrics.triangles = trianglesOf(model);
                    metrics.sizeMetres = [1, 3, 2];
                }
                if (name === 'asset.validate') more.checks = [{ id: 'loose-points', result: 'PASS', value: 0, limit: 0 }, { id: 'pivot', result: 'WARN', object: 'o0' }];
                if (name === 'render.sheet') await leave(params.file!, fakePicture(params.cellPixels! * 5, params.cellPixels!, 0));
                if (name === 'export.gltf') {
                    const bytes = exported(model);
                    metrics.triangles = trianglesOf(bytes);
                    await leave(params.file!, bytes);
                }
                commands.push({ id, name, status: 'DONE', seconds: 0, metrics, ...more });
            }
            const said: Written = { result: { schema: 'blender-result/1', jobId: job.jobId, status: 'SUCCEEDED', blender: o.blender ?? FAKE_BLENDER, commands, outputs, error: null }, exitCode: 0 };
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
