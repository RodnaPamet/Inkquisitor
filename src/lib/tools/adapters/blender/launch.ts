/**
 * STARTING BLENDER (Phase 14.2, D77): one process a job, with no window, through the one launch policy (`../../launch.ts`).
 *
 * THE ARGUMENTS stand in this order because Blender reads them in it. Its own settings, a file's own scripts and the
 * network are off before our program is named, and what stands after `--` is ours alone.
 * THE ENVIRONMENT is the search path and the ones below, nothing else. `--python-use-system-env` lets Python read its own two, and with
 * an environment that is ours there is no other for it to read.
 * ON LINUX it runs in the sandbox, which shows it Blender, our runner and the call's one folder. On Windows and macOS
 * there is none, and the page says "limited protection".
 * THE MEMORY is what the runner was measured against: whatever it lets in needs less (`runner/ink/glb.py`).
 *
 * WHO SIGNED THE PROGRAM is asked again right before each start (`mayStart`, 13.4).
 */
import path from 'node:path';
import type { MachineLock } from '../../host/machine-lock';
import { launchTool, type LaunchEnd, type LaunchProfile } from '../../launch';

export const BLENDER_MEMORY_MAX_BYTES = 4 * 1_024 ** 3;
const FILE_MAX_BYTES = 512 * 1_024 * 1_024;
const PRIVATE_MAX_BYTES = 512 * 1_024 * 1_024;

/** `runner`: the folder of `runner.py`, an absolute path of our own release. */
export function blenderProfile(runner: string, seconds: number): LaunchProfile {
    const own = { folder: 'PRIVATE' } as const;
    return {
        id: 'blender-job',
        args: ['--background', '--factory-startup', '--disable-autoexec', '--offline-mode', '--python-use-system-env', '--python-exit-code', '3', '--python', path.join(runner, 'runner.py'), '--', '--job', { folder: 'JOB' }],
        memoryMaxBytes: BLENDER_MEMORY_MAX_BYTES,
        timeMaxMs: seconds * 1_000,
        // The five for Windows are where Windows keeps a program's home and its temporary files.
        variables: { HOME: own, TMPDIR: own, LANG: 'C.UTF-8', TZ: 'UTC', PYTHONHASHSEED: '0', PYTHONDONTWRITEBYTECODE: '1', ...(process.platform === 'win32' ? { USERPROFILE: own, APPDATA: own, LOCALAPPDATA: own, TEMP: own, TMP: own } : {}) },
        sandbox: { readOnly: [runner], fileMaxBytes: FILE_MAX_BYTES, privateMaxBytes: PRIVATE_MAX_BYTES },
    };
}

export interface RunnerEnd {
    end: LaunchEnd;
    exitCode: number | null;
    gone: boolean;
}
export interface RunnerPlace {
    jobFolder: string;
    privateFolder: string;
}
/** Runs our program over one job folder, to its end. A test puts another program here. */
export type StartRunner = (executable: string, at: RunnerPlace, o: { seconds: number; signal: AbortSignal }) => Promise<RunnerEnd>;

/** A program that may not be started any more: not signed by its maker, or changed since. */
export class StartRefusedError extends Error {
    constructor() {
        super('the program may not be started');
        this.name = 'StartRefusedError';
    }
}

export const startBlender =
    (of: { runner: string; projectRoot: string; lock: MachineLock; mayStart: (executable: string, signal: AbortSignal) => Promise<boolean> }): StartRunner =>
    async (executable, at, { seconds, signal }) => {
        if (!(await of.mayStart(executable, signal))) throw new StartRefusedError();
        const tool = await launchTool(blenderProfile(of.runner, seconds), { executable, projectRoot: of.projectRoot, ...at }, { lock: of.lock, signal });
        // What it printed is not used: the runner's word is in its result, and Blender's own may hold anything.
        return tool.over;
    };
