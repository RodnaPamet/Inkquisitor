/**
 * BLENDER'S ENGINE RECORD (Phase 14.2): what `npm run engine:record -- --tool blender` drives, in a throwaway project with
 * two boxes. The nightly `Blender` workflow runs it on Linux; Windows and macOS are a person's to run.
 *
 * The Blender is the one an ordinary look finds, a folder on the search path included. What one start needs beside its job
 * folder lies in the jobs folder too, under a name no call has.
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Command, ProjectPath } from '../../contract';
import { lookForTools } from '../../discovery';
import { thisComputer } from '../../discovery/host';
import { mayStartNow } from '../../discovery/start';
import { takeMachineLock } from '../../host/machine-lock';
import type { Recorder, RecordCase } from '../../record-run';
import { offerBlender } from './index';
import { boxGlb } from './check-box';
import { blenderSupport } from './version';

const CELL = 128;
const file = 'box.glb' as ProjectPath;
const look = (id: Command['id'], args: object, outputsHold?: RecordCase['outputsHold']): RecordCase => ({ command: { id, version: 1, args, plan: null } as unknown as Command, effects: ['READ'], outputsHold });
const write = (from: string): RecordCase => ({ command: { id: 'asset.export', version: 1, args: { file: from, format: 'GLB', to: 'Export/box.glb' }, plan: null } as unknown as Command, effects: ['WRITE_FILE'] });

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
        write(file),
        // over the one it has just written
        write('other.glb'),
    ],
};
