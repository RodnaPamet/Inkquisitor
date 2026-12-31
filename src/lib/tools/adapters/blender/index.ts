/**
 * THE BLENDER ADAPTER (Phase 14.2, D77): the contract over a channel (`../../channel.ts`) whose other end starts our
 * runner, once a question (`side.ts`). BATCH: the author's own open Blender is never touched. Node only, tool host only.
 */
import path from 'node:path';
import { sandboxAvailable } from '@/lib/export/sandbox';
import { COMMANDS, type CommandId } from '../../catalogue';
import { ChannelAdapter } from '../../channel';
import type { Capability, EditorAdapter, Installation } from '../../contract';
import type { MachineLock } from '../../host/machine-lock';
import { bridgeHashOf } from '../../records';
import type { AssetDesk } from './assets';
import type { LevelDesk } from './levels';
import { startBlender, type StartRunner } from './launch';
import { BlenderSide } from './side';
import { blenderSupport } from './version';

export const BLENDER_ADAPTER_VERSION = '4';
/** What this adapter drives. The rest of the catalogue is refused before anything starts. */
const DRIVEN: readonly CommandId[] = ['project.check', 'scene.describe', 'views.capture', 'asset.validate', 'asset.export', 'level.greybox', 'asset.prepare'];
const CATALOGUE = Object.fromEntries(DRIVEN.map((id) => [id, COMMANDS[id]]));

/** Our own program, as it is shipped with the application. The one place that names it: nothing of it is ever imported. */
export const runnerFolder = (): string => path.join(process.cwd(), 'bridges', 'blender', 'runner');

export interface BlenderAsked {
    readonly projectRoot: string;
    readonly jobsRoot: string;
    readonly dataFolder: string;
    readonly verifyMac: (cap: Capability) => boolean;
    readonly lock: MachineLock;
    readonly find: (signal: AbortSignal) => Promise<Installation[]>;
    readonly mayStart: (executable: string, signal: AbortSignal) => Promise<boolean>;
    /** The layouts, and what was built from them (14.3). */
    readonly levels?: LevelDesk;
    /** The files of this game's assets (14.4). */
    readonly assets?: AssetDesk;
    /** A test's: another place for our runner, or another program in place of Blender. */
    readonly runner?: string;
    readonly start?: StartRunner;
}

export function offerBlender(o: BlenderAsked): EditorAdapter {
    const runner = o.runner ?? runnerFolder();
    const side = new BlenderSide({
        projectRoot: o.projectRoot,
        jobsRoot: o.jobsRoot,
        dataFolder: o.dataFolder,
        runner,
        levels: o.levels,
        assets: o.assets,
        start: o.start ?? startBlender({ runner, projectRoot: o.projectRoot, lock: o.lock, mayStart: o.mayStart }),
        canStart: () => o.start !== undefined || process.platform !== 'linux' || sandboxAvailable('bwrap').ok,
    });
    return blenderAdapter({ send: (...q) => side.send(...q), find: o.find, verifyMac: o.verifyMac, side: bridgeHashOf(process.cwd(), 'BLENDER') ?? '' });
}

/** The adapter over any channel: a test puts something in between. */
export const blenderAdapter = (o: { send: BlenderSide['send']; find: BlenderAsked['find']; verifyMac: BlenderAsked['verifyMac']; side: string }): EditorAdapter =>
    new ChannelAdapter({
        tool: 'BLENDER',
        catalogue: CATALOGUE,
        adapterVersion: BLENDER_ADAPTER_VERSION,
        mode: 'BATCH',
        side: o.side,
        discover: async (signal) => (await o.find(signal)).map((i) => ({ ...i, supported: blenderSupport(i.toolVersion) })),
        refusal: () => null,
        send: o.send,
        verifyMac: o.verifyMac,
    });
