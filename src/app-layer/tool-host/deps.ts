/**
 * WHAT THE TOOL HOST WORKS WITH (Phase 13.2), made once by `scripts/tool-host.ts` and handed to every job; a test makes
 * its own. Nothing here is read from the environment further in.
 */
import type { AssetCheckPayload } from '@/app-layer/jobs/types';
import type { LibraryFetch } from '@/lib/game/asset/library/polyhaven';
import { offerBlender } from '@/lib/tools/adapters/blender';
import type { StartRunner } from '@/lib/tools/adapters/blender/launch';
import type { Measured } from '@/lib/game/asset/checks/facts';
import type { MadePreview } from '@/lib/game/asset/preview-list';
import type { HeldFile } from '@/lib/game/asset/checks/worker';
import type { AssetDesk } from '@/lib/tools/adapters/blender/assets';
import type { LevelDesk } from '@/lib/tools/adapters/blender/levels';
import type { CheckpointStore } from '@/lib/tools/checkpoint-slot';
import type { Capability, Command, EditorAdapter, Installation, Tool } from '@/lib/tools/contract';
import type { ComputerDeps } from '@/lib/tools/discovery/host';
import type { DiscoveryHost } from '@/lib/tools/discovery/machine';
import { offerFakeTool } from '@/lib/tools/fake';
import type { CapabilityKey } from '@/lib/tools/host/capabilities';
import type { MachineLock } from '@/lib/tools/host/machine-lock';
import type { RecordFacts } from '@/lib/tools/records';
import type { RunAsked } from '@/lib/tools/run-asked';

export interface ToolAsked {
    tool: Tool;
    /** The project's folder, where it really is. */
    projectRoot: string;
    /** Where each call gets a folder of its own, in the app data. */
    jobsRoot: string;
    /** Our own notes on this project, in the app data: they go with it (`removeProjectData`). */
    dataFolder: string;
    /** Whether a capability is one of ours. An adapter gets this, and never the key. */
    verifyMac: (cap: Capability) => boolean;
    /** The one place for a program of ours on this computer: an adapter that starts one takes it (`launchTool`). */
    lock: MachineLock;
    /**
     * The programs of this tool that are on this computer NOW and may be started, the author's own choice first (13.4,
     * `discover.ts`). A real adapter's `discover` asks this; which versions it takes is its own to say. It asks
     * `mayStartNow` once more right before it starts one.
     */
    find: (signal: AbortSignal) => Promise<Installation[]>;
    /** Whether that program may be started at this very moment: who signed the file is asked again (`mayStartNow`). */
    mayStart: (executable: string, signal: AbortSignal) => Promise<boolean>;
    /** The layouts of this game, and what was built from them in this project (14.3). */
    levels: LevelDesk;
    /** The files of this game's assets (14.4). */
    assets: AssetDesk;
}
export interface OfferedTool {
    adapter: EditorAdapter;
    /** The fake: its version needs no record. */
    fake: boolean;
    /** What stands at the tool's side is shipped with this application, and is no add-on the author put in the tool: its list needs no look by them. */
    ours: boolean;
}

/** What was done so far in this run, in order, and nothing of what a tool said. */
export type CallSoFar = { commandId: string; status: string; verdict: string | null };
/** What to do next, or null: everything is done. Code writes it here; a model's turn comes with 13.5. */
export type Planner = (run: { runId: string; tool: Tool; /** The fake tool has commands of its own. */ fake: boolean; /** What the author asked it for; null for a trial. */ asked: RunAsked | null }, soFar: readonly CallSoFar[]) => Promise<Command | null>;

export interface ToolHostDeps {
    /** `<app data>` (`appDataRoot`). */
    appData: string;
    lock: MachineLock;
    capabilities: CapabilityKey;
    /** The tool to drive, or null where there is none. */
    offer: (asked: ToolAsked) => OfferedTool | null;
    planner: Planner;
    /** The copies (13.3, `checkpoints.ts`). Null: a change that needs one is refused when it is planned. */
    checkpoints: CheckpointStore | null;
    /** One file of an asset, measured in a worker of its own (14.1, `checks/run.ts`). */
    measure: (file: HeldFile & { /** The model a level of detail was made from; null when there is none. */ against?: HeldFile | null }) => Promise<Measured>;
    /** What the page shows of one file, written to `folder` by that worker (14.5). */
    show: (file: { path: string; sha256: string; folder: string }) => Promise<MadePreview>;
    /** A test's; in service `asset-check` goes to the host's own queue. */
    sendCheck?: (payload: AssetCheckPayload) => Promise<unknown>;
    /** A test's own network; in service the platform's `fetch`. Only the free library is ever asked (14.6). */
    libraryFetch?: LibraryFetch;
    /** The host is going down. */
    signal: AbortSignal;
    /** A test's made-up computer; in service this one (`thisComputer`). */
    computer?: (of: ComputerDeps) => DiscoveryHost;
    /** A test's; in service `RUN_HEARTBEAT_MS`. */
    beatMs?: number;
    /** A test's engine records; in service the ones this release carries (`docs/engine-records`, read by `recordStateFor`). */
    records?: RecordFacts;
}

/**
 * The fake tool for every tool on a test server, unless the real ones are asked for (`npm run tool-host -- --real-tools`);
 * else the adapters there are. `start` is a test's: a runner that starts no Blender.
 */
export const offerTools =
    (allowFake: boolean, start?: StartRunner): ToolHostDeps['offer'] =>
    (asked) => {
        const fake = offerFakeTool({ allowFake, ...asked });
        if (fake) return { adapter: fake.adapter, fake: true, ours: true };
        return asked.tool === 'BLENDER' ? { adapter: offerBlender({ ...asked, start }), fake: false, ours: true } : null;
    };
