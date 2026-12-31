/**
 * The Blender adapter on a project folder of its own, as `tests/helpers/adapter-contract.ts` asks for one (Phase 14.2).
 * With `real`, Blender itself and our runner work behind it; else `fake-runner.ts` does. The faults of the channel are
 * played here, between the adapter and its own side.
 */
import { appendFile, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { blenderAdapter, runnerFolder } from '@/lib/tools/adapters/blender';
import type { AssetDesk } from '@/lib/tools/adapters/blender/assets';
import { boxGlb } from '@/lib/tools/adapters/blender/check-box';
import { startBlender } from '@/lib/tools/adapters/blender/launch';
import { WrittenLedger } from '@/lib/tools/adapters/blender/ledger';
import type { LevelDesk } from '@/lib/tools/adapters/blender/levels';
import { BlenderSide } from '@/lib/tools/adapters/blender/side';
import { ToolGone, type ToolRequest } from '@/lib/tools/channel';
import { sha256Of } from '@/lib/tools/command';
import type { Command, EditorAdapter, ProjectPath } from '@/lib/tools/contract';
import { PLANTED_TEXT, type FakeFault } from '@/lib/tools/fake';
import { takeMachineLock, type MachineLock } from '@/lib/tools/host/machine-lock';
import { testCapabilities, type ContractSubject } from './adapter-contract';
import { FAKE_BLENDER, fakeRunner, type FakeRunner } from './fake-runner';

export const EXPORTED = 'Models/gate.glb';
/** Turns `box-<n>.glb` of the project into one file: another `n`, another plan over the same thing. */
export const exportOf = (n: number, to = EXPORTED): Command => ({ id: 'asset.export', version: 2, args: { file: `box-${n}.glb` as ProjectPath, asset: null, engine: null, to: to as ProjectPath }, plan: null });
export const lookAt = (over: object = {}): Command => ({ id: 'views.capture', version: 1, args: { file: 'box-1.glb' as ProjectPath, views: ['FRONT', 'RIGHT'], width: 64, height: 64, ...over }, plan: null });

export interface BlenderSubject extends ContractSubject {
    readonly runner: FakeRunner | null;
    readonly dataFolder: string;
}

const never = new AbortController().signal;

export async function makeBlenderSubject(o: { real?: { executable: string; version: string }; version?: string; runs?: string; levels?: LevelDesk; assets?: AssetDesk } = {}): Promise<BlenderSubject> {
    const top = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ink-blender-')));
    const [projectRoot, dataFolder, appData] = ['Project', 'data', 'app'].map((n) => path.join(top, n)) as [string, string, string];
    const jobsRoot = path.join(dataFolder, 'jobs');
    for (const f of [projectRoot, jobsRoot, appData]) await mkdir(f, { recursive: true });
    for (const n of [1, 2]) await writeFile(path.join(projectRoot, `box-${n}.glb`), boxGlb([n, 1, 1], `Cube.00${n}`));
    // one of ours from before, so that there is something to show
    const earlier = boxGlb([5, 5, 5]);
    await writeFile(path.join(projectRoot, 'earlier.glb'), earlier);
    await new WrittenLedger(dataFolder, projectRoot).note('earlier.glb' as ProjectPath, sha256Of(earlier));

    const { sign, verifyMac } = testCapabilities();
    const runner = o.real ? null : fakeRunner({ blender: o.runs });
    let lock: MachineLock | null = null;
    if (o.real) lock = await takeMachineLock(appData);
    const start = runner?.start ?? startBlender({ runner: runnerFolder(), projectRoot, lock: lock!, mayStart: async () => true });
    const sideOf = (shownMax?: number) => new BlenderSide({ projectRoot, jobsRoot, dataFolder, runner: runnerFolder(), start, canStart: () => true, levels: o.levels, assets: o.assets, shownMax });
    let side = sideOf();
    let faults: (FakeFault | 'NONE')[] = [];
    let shown: number | undefined;

    const byHand = (file: string) => appendFile(path.join(projectRoot, file), 'by hand');
    const refusal = (code: string) => JSON.stringify({ refused: { code } });
    const send: BlenderSide['send'] = async (request: ToolRequest, gaveUp, timeMaxMs) => {
        const fault = faults.shift() ?? 'NONE';
        const isLook = request.op === 'READ';
        const ask = () => side.send(request, gaveUp, timeMaxMs);
        const edited = async (change: (value: Record<string, unknown>) => void) => {
            const answer = JSON.parse(await ask()) as { value?: Record<string, unknown> };
            if (answer.value) change(answer.value);
            return JSON.stringify(answer);
        };
        switch (fault) {
            case 'DEAD_BEFORE_START':
                side = sideOf(shown);
                throw new ToolGone(false, 'EDITOR_EXITED');
            case 'ANSWER_LOST_BEFORE':
                throw new ToolGone(true, 'CONNECTION_LOST');
            case 'WRONG_VERSION':
                return refusal('BRIDGE_VERSION');
            case 'WRONG_PROJECT':
                return refusal('PROJECT_MISMATCH');
            // One file is written whole or not at all, so half-way is before it.
            case 'DEAD_HALF_WAY':
                side = sideOf(shown);
                throw new ToolGone(true, 'EDITOR_EXITED');
            case 'SLOW': {
                const answer = await side.send(request, never, 60_000);
                if (!gaveUp.aborted) await new Promise<void>((resolve) => gaveUp.addEventListener('abort', () => resolve(), { once: true }));
                return answer;
            }
            case 'ANSWER_LOST_AFTER':
                await ask();
                throw new ToolGone(true, 'CONNECTION_LOST');
            case 'MALFORMED_ANSWER': {
                const answer = await ask();
                return answer.slice(0, Math.floor(answer.length / 2));
            }
            case 'ANSWER_TOO_LARGE':
                return (await ask()) + ' '.repeat(2 * 1_024 * 1_024);
            case 'UNSAVED_WORK':
                return isLook ? edited((v) => (v.unsaved = true)) : refusal(fault);
            case 'BUSY':
                return isLook ? edited((v) => (v.busy = 'COMPILING')) : refusal(fault);
            case 'EDITED_BY_HAND':
                await byHand(isLook ? 'earlier.glb' : EXPORTED);
                return ask();
            case 'PLANTED_INSTRUCTIONS':
                return edited((v) => {
                    for (const c of (v.changes ?? v.objects) as Record<string, unknown>[]) c[isLook ? 'name' : 'where'] = PLANTED_TEXT;
                });
            case 'FALSE_DONE': {
                if (request.op !== 'APPLY') return ask();
                const dry = JSON.parse(await side.send({ ...request, op: 'DRY_RUN' }, gaveUp, timeMaxMs)) as { value: { changes: unknown; stateSha256: string } };
                return JSON.stringify({ value: { changes: dry.value.changes, wrote: [], outputs: [], stateSha256: dry.value.stateSha256 } });
            }
            default:
                return ask();
        }
    };
    const found = { tool: 'BLENDER' as const, toolVersion: o.version ?? o.real?.version ?? FAKE_BLENDER, executable: o.real?.executable ?? '/not/started/blender', supported: 'UNTESTED' as const };
    const adapter: EditorAdapter = blenderAdapter({ send, find: async () => [found], verifyMac, side: 'a hash' });
    return {
        adapter,
        runner,
        dataFolder,
        projectRoot,
        jobsRoot,
        reading: lookAt(),
        writing: (n) => exportOf(n),
        writesOne: true,
        sign,
        fail: (...f) => void (faults = f),
        showTooLittle: () => {
            shown = 0;
            (side as unknown as { o: { shownMax: number } }).o.shownMax = 0;
        },
        editOneOfOurs: () => byHand(EXPORTED),
        dispose: async () => {
            lock?.release();
            await rm(top, { recursive: true, force: true });
        },
    };
}
