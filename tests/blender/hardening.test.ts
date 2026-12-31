/**
 * PHASE 14 HARDENED, ON BLENDER ITSELF (14.H, items 2 and 5): `npm run test:blender`, with `INK_BLENDER` and, on Linux,
 * bubblewrap (`EXPORT_BWRAP_PATH`). It never skips.
 *
 *   - Item 2 (H8): the project and the program each in a folder whose name holds a space, an accent, Japanese letters and
 *     whose path is longer than 280 characters, and a model named so too: every command of the adapter that needs no desk
 *     of the host's is driven there, and each answers as it does in a plain folder. The program is reached through a link
 *     in that folder to the one Blender this machine has: Blender is never copied, and nothing in its folder changes.
 *   - Item 5 (H6): Blender killed at each file a job writes, by a counter of the files in its `out/`: no try reuses a job
 *     folder, nothing it left is taken for an output, and the project is as it was.
 */
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { blenderAdapter, runnerFolder } from '@/lib/tools/adapters/blender';
import { boxGlb } from '@/lib/tools/adapters/blender/check-box';
import { startBlender, type StartRunner } from '@/lib/tools/adapters/blender/launch';
import { runBlenderJob } from '@/lib/tools/adapters/blender/run-job';
import { BlenderSide } from '@/lib/tools/adapters/blender/side';
import { COMMANDS } from '@/lib/tools/catalogue';
import type { Command, ProjectPath } from '@/lib/tools/contract';
import { takeMachineLock, type MachineLock } from '@/lib/tools/host/machine-lock';
import { aCall, testCapabilities } from '../helpers/adapter-contract';

jest.setTimeout(600_000);
const executable = process.env.INK_BLENDER ?? '';
if (!path.isAbsolute(executable)) throw new Error('INK_BLENDER has to name the Blender to test, by its full path');

/** A folder name of a person's computer: a space, an accent, Japanese letters. */
const NAMED = 'Mes projets – Zoë 日本語のゲーム';
/** Folders under `top` until the path is past `length` characters. */
function deep(top: string, length: number): string {
    let at = path.join(top, NAMED);
    for (let n = 1; at.length <= length; n++) at = path.join(at, `${NAMED} ${n}`);
    return at;
}

let top: string;
let lock: MachineLock;
beforeAll(async () => {
    top = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ink-blender-14h-')));
    lock = await takeMachineLock(path.join(top, 'app'));
});
afterAll(async () => {
    lock?.release();
    await rm(top, { recursive: true, force: true });
});

describe('a project and a Blender in folders a person might have (item 2, H8)', () => {
    it('every command that needs no desk answers in them as it does anywhere', async () => {
        const projectRoot = deep(path.join(top, 'project'), 280);
        const programFolder = deep(path.join(top, 'program'), 280);
        const [dataFolder, jobsRoot] = [path.join(top, 'data'), path.join(top, 'data', 'jobs')];
        for (const f of [projectRoot, programFolder, jobsRoot]) await mkdir(f, { recursive: true });
        expect([projectRoot.length, programFolder.length].every((n) => n > 280)).toBe(true);
        const program = path.join(programFolder, 'blender');
        await symlink(executable, program);
        const model = 'Modèle 箱 1.glb';
        await writeFile(path.join(projectRoot, model), boxGlb([2, 1, 1], 'Kiste 箱'));

        const start = startBlender({ runner: runnerFolder(), projectRoot, lock, mayStart: async () => true });
        const side = new BlenderSide({ projectRoot, jobsRoot, dataFolder, runner: runnerFolder(), start, canStart: () => true });
        const { verifyMac } = testCapabilities();
        const installation = { tool: 'BLENDER' as const, toolVersion: '5.2.6', executable: program, supported: 'YES' as const };
        const adapter = blenderAdapter({ send: (...q) => side.send(...q), find: async () => [installation], verifyMac, side: 'a hash' });
        const session = await adapter.connect({ installation, projectRoot }, aCall());
        if (!session.ok) throw new Error(`not connected: ${session.error.code}`);
        const observe = async (id: Command['id'], args: object) => {
            const seen = await adapter.observe(session.value, { id, version: COMMANDS[id].version, args: args as never, plan: null } as Command, aCall({ deadlineMs: 240_000 }));
            return seen.ok ? 'ANSWERED' : `${seen.error.code} ${seen.error.detail ?? ''}`;
        };
        const file = model as ProjectPath;
        expect(await observe('project.check', {})).toBe('ANSWERED');
        expect(await observe('scene.describe', { file, inkIds: null, limit: 10 })).toBe('ANSWERED');
        expect(await observe('asset.validate', { file })).toBe('ANSWERED');
        expect(await observe('views.capture', { file, views: ['FRONT'], width: 64, height: 64 })).toBe('ANSWERED');
        const read = await adapter.read(session.value, { limit: 10 }, aCall());
        expect(read.ok).toBe(true);
        await session.value.close();
        // nothing was written in the project, and the program's folder holds the one link
        expect(await readdir(projectRoot)).toEqual([model]);
        expect(await readdir(programFolder)).toEqual(['blender']);
    });
});

describe('Blender killed at each file a job writes (item 5, H6)', () => {
    /** Starts Blender, and kills it with SIGKILL once its `out/` holds `files` files. */
    const killedAt =
        (files: number, real: StartRunner): StartRunner =>
        async (exe, place, o) => {
            let done = false;
            const watching = (async () => {
                while (!done) {
                    // `out/` is made by the runner itself, once Blender is up
                    const there = await readdir(path.join(place.jobFolder, 'out')).catch(() => null);
                    if (there && there.length >= files) {
                        try {
                            execFileSync('pkill', ['-KILL', '-f', path.basename(place.jobFolder)]);
                        } catch {
                            // nothing matched: it ended already
                        }
                        return;
                    }
                    await new Promise((r) => setTimeout(r, 20));
                }
            })();
            try {
                return await real(exe, place, o);
            } finally {
                done = true;
                await watching;
            }
        };

    it('no folder is used twice, nothing it left is an output, and the project is as it was', async () => {
        const projectRoot = path.join(top, 'killed', 'Project');
        const jobs = path.join(top, 'killed', 'jobs');
        await mkdir(projectRoot, { recursive: true });
        await mkdir(jobs, { recursive: true });
        await writeFile(path.join(projectRoot, 'keep.glb'), boxGlb([1, 1, 1]));
        const before = await readFile(path.join(projectRoot, 'keep.glb'));
        const real = startBlender({ runner: runnerFolder(), projectRoot, lock, mayStart: async () => true });
        const model = boxGlb([2, 1, 1], 'Crate');
        const commands = [
            { id: 'c1', name: 'asset.import', version: 2, params: { file: 'in/model.glb' } },
            { id: 'c2', name: 'export.gltf', version: 3, params: { file: 'out/a.glb' } },
            { id: 'c3', name: 'export.gltf', version: 3, params: { file: 'out/b.glb' } },
            { id: 'c4', name: 'export.gltf', version: 3, params: { file: 'out/c.glb' } },
        ];
        const ends: string[] = [];
        const folders: string[] = [];
        for (let files = 0; files <= 2; files++) {
            // a name no other program on this machine has, since it is what `pkill` matches
            const folder = path.join(jobs, `killed-${process.pid}-${Date.now().toString(36)}-${files}`);
            folders.push(folder);
            const ended = await runBlenderJob(killedAt(files, real), { folder, executable, inputs: [{ file: 'in/model.glb', bytes: model }], commands: commands as never, seconds: 300, signal: new AbortController().signal }).then(
                (done) => `DONE ${done.outputs.size}`,
                (err: { error?: { code: string; detail?: string } }) => `${err.error?.code ?? 'THROWN'} ${err.error?.detail ?? ''}`.trim(),
            );
            ends.push(ended);
            // the same folder is never taken twice
            await expect(runBlenderJob(real, { folder, executable, inputs: [{ file: 'in/model.glb', bytes: model }], commands: commands as never, seconds: 60, signal: new AbortController().signal })).rejects.toMatchObject({ error: { code: 'TOOL_ERROR', detail: 'JOB_FOLDER_USED' } });
        }
        // Killed before its result, it STOPPED; killed after it wrote its result and before it ended, its result
        // disagrees with how it ended, and is not believed either. Neither gives an output.
        for (const end of ends) expect(['TOOL_ERROR STOPPED', 'TOOL_ERROR RESULT_DISAGREES', 'TOOL_ERROR NO_RESULT']).toContain(end);
        expect(new Set(folders).size).toBe(folders.length);
        expect(await readFile(path.join(projectRoot, 'keep.glb'))).toEqual(before);
        expect(await readdir(projectRoot)).toEqual(['keep.glb']);
        // and unkilled, the same job is done: three files
        expect(await runBlenderJob(real, { folder: path.join(jobs, 'whole'), executable, inputs: [{ file: 'in/model.glb', bytes: model }], commands: commands as never, seconds: 300, signal: new AbortController().signal }).then((d) => d.outputs.size)).toBe(3);
    });
});
