/**
 * The tool host's own code in the test process (Phase 13.2): its jobs with the fake tool, an app data folder and project
 * folders of their own, and a plan the test names. `scripts/tool-host.ts` puts the same parts together for service.
 */
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ToolHostDeps } from '@/app-layer/tool-host/deps';
import { PREFILTER_BOUNDS } from '@/lib/game/asset/check-limits';
import { measureFile, showFile } from '@/lib/game/asset/checks/worker';
import { trialPlan } from '@/app-layer/tool-host/trial-plan';
import type { ApplyOutcome, Command, EditorAdapter } from '@/lib/tools/contract';
import { offerFakeTool } from '@/lib/tools/fake';
import { newCapabilityKey } from '@/lib/tools/host/capabilities';
import type { MachineLock } from '@/lib/tools/host/machine-lock';
import { NO_RECORDS } from './engine-records';

/** Nothing here starts a program, so the place on the computer is never asked for. */
export const NO_PROGRAMS: MachineLock = {
    endedChild: false,
    busy: () => false,
    started: () => {
        throw new Error('no test here starts a program');
    },
    ended: () => undefined,
    release: () => undefined,
};

export interface HostFolders {
    readonly top: string;
    readonly appData: string;
    /** A new project folder. */
    project(name: string): Promise<string>;
    dispose(): Promise<void>;
}
export async function hostFolders(): Promise<HostFolders> {
    const top = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ink-tool-host-')));
    const appData = path.join(top, 'app data');
    await mkdir(appData);
    return {
        top,
        appData,
        async project(name) {
            const at = path.join(top, name);
            await mkdir(at, { recursive: true });
            return at;
        },
        dispose: () => rm(top, { recursive: true, force: true }),
    };
}

/** What one call to the tool does instead, given what it would have done. */
export type InsteadOfApply = (real: () => Promise<ApplyOutcome>, signal: AbortSignal) => Promise<ApplyOutcome>;

/** The fake tool, with its `apply` replaced where the test says so. */
const withApply = (adapter: EditorAdapter, instead: InsteadOfApply): EditorAdapter =>
    new Proxy(adapter, {
        get(target, name) {
            if (name === 'apply') return (...args: Parameters<EditorAdapter['apply']>) => instead(() => target.apply(...args), args[3].signal);
            const value: unknown = Reflect.get(target, name);
            return typeof value === 'function' ? value.bind(target) : value;
        },
    });

/** Commands one after the other: the next is given once the one before it was carried out. */
export const oneByOne =
    (...commands: Command[]): ToolHostDeps['planner'] =>
    async (_run, soFar) =>
        commands[soFar.filter((c) => c.status === 'EXECUTED').length] ?? null;

export function hostDeps(appData: string, over: Partial<ToolHostDeps> & { apply?: InsteadOfApply } = {}): ToolHostDeps {
    const { apply, ...rest } = over;
    return {
        appData,
        lock: NO_PROGRAMS,
        capabilities: newCapabilityKey(),
        offer: (asked) => {
            const { adapter } = offerFakeTool({ allowFake: true, ...asked })!;
            return { adapter: apply ? withApply(adapter, apply) : adapter, fake: true, ours: true };
        },
        planner: trialPlan,
        checkpoints: null,
        // Its worker is `check-worker.test.ts`'s; here a file is measured where it stands.
        measure: (file) => measureFile({ ...file, bounds: PREFILTER_BOUNDS }),
        show: (file) => showFile({ ...file, bounds: PREFILTER_BOUNDS }),
        signal: new AbortController().signal,
        // Never the repository's own folder: a test that means a record hands one over (`seenToWork`).
        records: NO_RECORDS,
        ...rest,
    };
}
