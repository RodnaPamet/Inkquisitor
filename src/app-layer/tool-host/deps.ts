/**
 * WHAT THE TOOL HOST WORKS WITH (Phase 13.2), made once by `scripts/tool-host.ts` and handed to every job; a test makes
 * its own. Nothing here is read from the environment further in.
 */
import type { CheckpointStore } from '@/lib/tools/checkpoint-slot';
import type { Capability, Command, EditorAdapter, Installation, Tool } from '@/lib/tools/contract';
import type { ComputerDeps } from '@/lib/tools/discovery/host';
import type { DiscoveryHost } from '@/lib/tools/discovery/machine';
import { offerFakeTool } from '@/lib/tools/fake';
import type { CapabilityKey } from '@/lib/tools/host/capabilities';
import type { MachineLock } from '@/lib/tools/host/machine-lock';

export interface ToolAsked {
    tool: Tool;
    /** The project's folder, where it really is. */
    projectRoot: string;
    /** Where each call gets a folder of its own, in the app data. */
    jobsRoot: string;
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
}
export interface OfferedTool {
    adapter: EditorAdapter;
    /** The fake: ours, so its list needs no look by the author and its version no record. */
    fake: boolean;
}

/** What was done so far in this run, in order, and nothing of what a tool said. */
export type CallSoFar = { commandId: string; status: string; verdict: string | null };
/** What to do next, or null: everything is done. Code writes it here; a model's turn comes with 13.5. */
export type Planner = (run: { runId: string; tool: Tool }, soFar: readonly CallSoFar[]) => Promise<Command | null>;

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
    /** The host is going down. */
    signal: AbortSignal;
    /** A test's made-up computer; in service this one (`thisComputer`). */
    computer?: (of: ComputerDeps) => DiscoveryHost;
    /** A test's; in service `RUN_HEARTBEAT_MS`. */
    beatMs?: number;
}

/** The fake tool on a test server; no tool anywhere else, until an adapter lands (14.2 and later). */
export const offerTools =
    (allowFake: boolean): ToolHostDeps['offer'] =>
    ({ tool, projectRoot, jobsRoot, verifyMac }) => {
        const fake = offerFakeTool({ allowFake, tool, projectRoot, jobsRoot, verifyMac });
        return fake ? { adapter: fake.adapter, fake: true } : null;
    };
