/**
 * BLENDER'S ENGINE RECORD (Phase 14.2): what `npm run engine:record -- --tool blender` drives, in a throwaway project with
 * two boxes and one small level, and one box more that is made ready for an engine (14.4). The nightly `Blender` workflow runs it on Linux; Windows and macOS are a person's to run.
 *
 * The Blender is the one an ordinary look finds, a folder on the search path included. What one start needs beside its job
 * folder lies in the jobs folder too, under a name no call has.
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { engineNames } from '@/lib/game/asset/name-rules';
import { COMMANDS, type CommandId } from '../../catalogue';
import { sha256Of } from '../../command';
import type { Command, ProjectPath } from '../../contract';
import { lookForTools } from '../../discovery';
import { thisComputer } from '../../discovery/host';
import { mayStartNow } from '../../discovery/start';
import { takeMachineLock } from '../../host/machine-lock';
import type { Recorder, RecordCase } from '../../record-run';
import { offerBlender } from './index';
import { boxGlb } from './check-box';
import { checkLayout, checkPart, CRATE, memoryDesk } from './check-level';
import { blenderSupport } from './version';

const CELL = 128;
const file = 'box.glb' as ProjectPath;
const look = (id: Command['id'], args: object, outputsHold?: RecordCase['outputsHold']): RecordCase => ({ command: { id, version: COMMANDS[id as CommandId].version, args, plan: null } as unknown as Command, effects: ['READ'], outputsHold });
const write = (from: { file: string } | { asset: object }, engine: 'unity' | 'unreal' | null = null): RecordCase => ({
    command: { id: 'asset.export', version: COMMANDS['asset.export'].version, args: { file: null, asset: null, ...from, engine, to: engine ? `Export/box-${engine}.fbx` : 'Export/box.glb' }, plan: null } as unknown as Command,
    effects: ['WRITE_FILE'],
});

/** A crate of the game's own, not of the project: each of its sides is a square metre. */
const CRATE_VERSION = 'checkassetversion1';
const crate = boxGlb([1, 1, 1], 'Crate');
/** The box is laid out, its smaller version is too small to be of use, and so there is one GLB, an FBX for each engine and a report. */
const isReady: RecordCase['outputsHold'] = (outputs) => {
    const report = JSON.parse(outputs.at(-1)!.bytes.toString('utf8')) as { uvs: string; notMade: Array<{ reason: string }> };
    return outputs.length === 4 && report.uvs === 'MADE' && report.notMade.map((l) => l.reason).join() === 'TOO_SMALL';
};

const [FIRST, SECOND] = ['checkdocument001', 'checkdocument002'];
/** The same level with another crate: over the one it has just built. */
const wider = () => {
    const part = checkPart();
    return { ...part, pieces: part.pieces.map((p) => (p.id === CRATE ? { ...p, size: [2, 0.8, 1.2] } : p)) };
};
const build = (documentId: string): RecordCase => ({ command: { id: 'level.greybox', version: COMMANDS['level.greybox'].version, args: { documentId, buildPartly: false, handEdits: [] }, plan: null } as unknown as Command, effects: ['WRITE_FILE'] });

export const blenderRecorder: Recorder = {
    tool: 'BLENDER',
    async makeProject(folder) {
        await writeFile(path.join(folder, file), boxGlb([1, 2, 3]));
        await writeFile(path.join(folder, 'other.glb'), boxGlb([2, 2, 2]));
    },
    async makeAdapter({ projectRoot, jobsRoot, verifyMac }) {
        const own = path.join(jobsRoot, 'host');
        const lock = await takeMachineLock(own);
        const computer = (signal: AbortSignal) => thisComputer({ appData: own, lock, signal, apart: [projectRoot] });
        return offerBlender({
            projectRoot,
            jobsRoot,
            dataFolder: own,
            verifyMac,
            lock,
            assets: { read: async () => ({ ok: true, asset: { model: crate, pictures: new Map(), names: engineNames('crate'), engines: [{ engine: 'unity', levels: true }, { engine: 'unreal', levels: true }] } }), made: () => undefined },
            levels: memoryDesk({ [FIRST]: checkLayout(), [SECOND]: checkLayout(wider(), 2) }),
            find: async (signal) => {
                const { found } = await lookForTools(computer(signal), { tools: ['BLENDER'], known: [], apart: [projectRoot] });
                return found.map((f) => ({ tool: 'BLENDER', toolVersion: f.toolVersion, executable: f.executable, supported: blenderSupport(f.toolVersion) }));
            },
            mayStart: async (executable, signal) => (await mayStartNow(computer(signal), { tool: 'BLENDER', realPath: executable, chosenByAuthor: false })).ok,
        });
    },
    cases: [
        look('project.check', {}),
        look('scene.describe', { file, inkIds: null, limit: 10 }, ([report]) => (JSON.parse(report!.bytes.toString('utf8')) as { triangles: number }).triangles === 12),
        // The runner refuses a sheet of one flat colour; here the picture has the size of its five views.
        look('views.capture', { file, views: ['FRONT', 'RIGHT', 'BACK', 'THREE_QUARTER'], width: CELL, height: CELL }, ([sheet]) => sheet!.bytes.readUInt32BE(16) === 5 * CELL && sheet!.bytes.readUInt32BE(20) === CELL),
        look('asset.validate', { file }),
        look(
            'asset.prepare',
            {
                assetVersionId: CRATE_VERSION,
                sha256: sha256Of(crate),
                steps: [
                    { id: 'transform.normalise', version: 1, pivot: 'BASE_CENTRE' },
                    { id: 'mesh.clean', version: 1, mergeMetres: 0.0001, normals: 'OUTWARD' },
                    { id: 'uv.auto', version: 1, angleDegrees: 66, margin: 0.01, where: 'MISSING' },
                    { id: 'mesh.lods', version: 1, ratios: [0.5] },
                    { id: 'mesh.collision', version: 1, shape: 'CONVEX' },
                ],
                fbx: true,
            },
            isReady,
        ),
        write({ file }),
        // over the one it has just written
        write({ file: 'other.glb' }),
        write({ file }, 'unity'),
        write({ asset: { assetVersionId: CRATE_VERSION, sha256: sha256Of(crate) } }, 'unreal'),
        build(FIRST),
        build(SECOND),
        look('scene.describe', { file: 'Inkquisitor/levels/check/level.blend', inkIds: [CRATE], limit: 10 }),
    ],
};
