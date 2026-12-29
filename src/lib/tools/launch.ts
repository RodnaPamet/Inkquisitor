/**
 * THE LAUNCH POLICY (Phase 13.2, D77): the one way the tool host starts a program. Nothing starts one today: the fake
 * tool runs inside the host, and each real adapter brings its own profile (13.4 and later).
 *
 *   THE ARGUMENTS are constants of our release (`LaunchProfile`). Two places in them may be filled, each a whole argument:
 *   the project's folder and the call's job folder. Never a word of a command, of a model or of a file.
 *   NO SHELL. A `.cmd`, a `.bat`, or anything else Windows would hand to one is refused.
 *   THE PROGRAM is a full path, as the author is shown it, and it really lies outside the project: a project may hold
 *   anything, and opening one must not run what it brought.
 *   THE ENVIRONMENT is made new, from a list of names (`launchEnvironment`). A provider's key, a launch secret, a
 *   database address and everything else this process holds are not on it. The search path is the system's own.
 *   ONE AT A TIME on this computer, written down before anything else happens (`MachineLock`).
 *   IT ENDS, WHATEVER HAPPENS: when it is told to, at its time limit, over its memory limit, with the host. All that it
 *   started goes too, also when the program itself ended first, and is waited for (`processes.ts` says how it is found,
 *   and what is not).
 *
 * WHAT IT IS NOT: a sandbox. An editor can read and write whatever the author can. On Linux memory is watched ten times
 * a second. On Windows and macOS it is asked for every few seconds, and a hard limit on Windows would need a Job Object,
 * which is native code; so there the page says "limited protection" (`protection.ts`).
 *
 * What a program prints is untrusted: bounded, kept for its adapter, never logged. Node only, in the tool host only.
 */
import { spawn } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { ToolSlotTakenError, type MachineLock } from './host/machine-lock';
import { endTree, hostPlatform, markOf, memoryOf, remember, type HostPlatform, type KnownProcesses, type ProcessMark } from './host/processes';
import { caseRuleOf, liesInside } from './paths';

/** An argument: a constant, or one of the two folders, whole. */
export type LaunchArgument = string | { readonly folder: 'PROJECT' | 'JOB' };

export interface LaunchProfile {
    readonly id: string;
    readonly args: readonly LaunchArgument[];
    readonly memoryMaxBytes: number;
    readonly timeMaxMs: number;
}

export interface LaunchPlace {
    /** The program's full path, as it was found and as the author was shown it. */
    readonly executable: string;
    readonly projectRoot: string;
    /** The call's own folder in the app data. The program starts in it. */
    readonly jobFolder: string;
}

export const LAUNCH_REFUSALS = ['NOT_A_FULL_PATH', 'NOT_A_PROGRAM', 'NEEDS_A_SHELL', 'INSIDE_THE_PROJECT', 'JOB_INSIDE_THE_PROJECT'] as const;
export type LaunchRefusal = (typeof LAUNCH_REFUSALS)[number];
/** A code; never the path. */
export class LaunchRefusedError extends Error {
    constructor(readonly reason: LaunchRefusal) {
        super(`the program was not started: ${reason}`);
        this.name = 'LaunchRefusedError';
    }
}

/** Kept from this process's environment, by name. Everything else is left behind. */
export const LAUNCH_ENVIRONMENT_NAMES: Readonly<Record<HostPlatform, readonly string[]>> = {
    win32: ['SystemRoot', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA'],
    darwin: ['HOME', 'TMPDIR', 'LANG'],
    linux: ['HOME', 'LANG', 'DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'XDG_RUNTIME_DIR'],
};

export function launchEnvironment(from: Readonly<Record<string, string | undefined>> = process.env, platform: HostPlatform = hostPlatform()): Record<string, string> {
    const windows = platform === 'win32';
    const held = new Map(Object.entries(from).map(([k, v]) => [windows ? k.toLowerCase() : k, v]));
    const made: Record<string, string> = {};
    for (const name of LAUNCH_ENVIRONMENT_NAMES[platform]) {
        const value = held.get(windows ? name.toLowerCase() : name);
        if (value) made[name] = value;
    }
    made.PATH = windows ? path.win32.join(made.SystemRoot ?? 'C:\\Windows', 'System32') : '/usr/bin:/bin:/usr/sbin:/sbin';
    return made;
}

/** The program where it really is, once it may be started. */
export async function launchableProgram(place: LaunchPlace, platform: HostPlatform = hostPlatform()): Promise<string> {
    const no = (reason: LaunchRefusal): never => {
        throw new LaunchRefusedError(reason);
    };
    if (![place.executable, place.projectRoot, place.jobFolder].every((p) => path.isAbsolute(p) && !p.includes('\0'))) return no('NOT_A_FULL_PATH');
    let program = '';
    let project = '';
    let job = '';
    try {
        [program, project, job] = [realpathSync(place.executable), realpathSync(place.projectRoot), realpathSync(place.jobFolder)];
        if (!statSync(program).isFile()) return no('NOT_A_PROGRAM');
    } catch (err) {
        if (err instanceof LaunchRefusedError) throw err;
        return no('NOT_A_PROGRAM');
    }
    if (platform === 'win32' && !['.exe', '.com'].includes(path.extname(program).toLowerCase())) return no('NEEDS_A_SHELL');
    const rule = await caseRuleOf(project);
    if (liesInside(project, program, rule)) return no('INSIDE_THE_PROJECT');
    if (liesInside(project, job, rule)) return no('JOB_INSIDE_THE_PROJECT');
    return program;
}

/** Why a program of ours is over. */
export type LaunchEnd = 'EXITED' | 'STOPPED' | 'TOO_LONG' | 'TOO_MUCH_MEMORY' | 'NOT_STARTED';

export interface LaunchedTool {
    readonly mark: ProcessMark;
    /** Settles once nothing of it is left. Never rejects. */
    readonly over: Promise<{ end: LaunchEnd; exitCode: number | null; /** False: something of it could not be ended. */ gone: boolean }>;
    /** What it has printed, cut at `OUTPUT_MAX_CHARS`. Untrusted. */
    printed(): { text: string; cut: boolean };
    stop(): Promise<void>;
}

const OUTPUT_MAX_CHARS = 64 * 1_024;
/** Ten times a second where the answer is a file; every few seconds where a program has to be asked. */
const MEMORY_POLL_MS: Readonly<Record<HostPlatform, number>> = { linux: 100, darwin: 2_000, win32: 5_000 };

export async function launchTool(profile: LaunchProfile, place: LaunchPlace, o: { lock: MachineLock; signal: AbortSignal; environment?: Readonly<Record<string, string | undefined>> }): Promise<LaunchedTool> {
    const platform = hostPlatform();
    const program = await launchableProgram(place, platform);
    if (o.lock.busy()) throw new ToolSlotTakenError();
    o.signal.throwIfAborted();
    const folders = { PROJECT: place.projectRoot, JOB: place.jobFolder };
    const args = profile.args.map((a) => (typeof a === 'string' ? a : folders[a.folder]));

    const windows = platform === 'win32';
    // It leads a group of its own: what it leaves behind is known by it.
    const child = spawn(program, args, { cwd: place.jobFolder, env: launchEnvironment(o.environment, platform) as NodeJS.ProcessEnv, shell: false, detached: !windows, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    // The same turn: nothing else runs between the start and the note of it.
    const mark = child.pid === undefined ? null : markOf(child.pid, platform);
    if (mark) o.lock.started(mark);
    // It has ended already, or the system does not say when it started. One that cannot be written down does not run on;
    // in this same turn nobody has been told of its end, so the id is still its own.
    else if (child.pid !== undefined) {
        try {
            process.kill(windows ? child.pid : -child.pid, 'SIGKILL');
        } catch {
            // Nothing is left of it.
        }
    }

    let text = '';
    let cut = false;
    for (const stream of [child.stdout, child.stderr]) {
        stream.setEncoding('utf8');
        stream.on('data', (said: string) => {
            const room = OUTPUT_MAX_CHARS - text.length;
            cut ||= said.length > room;
            text += said.slice(0, Math.max(0, room));
        });
    }
    let end: LaunchEnd | null = null;
    let exitCode: number | null = null;
    const exited = new Promise<void>((resolve) => {
        child.once('error', () => {
            end ??= 'NOT_STARTED';
            resolve();
        });
        child.once('exit', (code) => {
            exitCode = code;
            end ??= mark || code !== null ? 'EXITED' : 'NOT_STARTED';
            resolve();
        });
    });
    const marker = profile.args.some((a) => typeof a !== 'string' && a.folder === 'JOB') ? place.jobFolder : undefined;
    const known: KnownProcesses = new Map();
    const endIt = async (why: LaunchEnd): Promise<boolean> => {
        end ??= why;
        return mark ? endTree(mark, { marker, platform, known }) : true;
    };
    const timer = setTimeout(() => void endIt('TOO_LONG'), profile.timeMaxMs);
    const onAbort = () => void endIt('STOPPED');
    o.signal.addEventListener('abort', onAbort, { once: true });
    let asking = false;
    const memory = setInterval(() => {
        if (asking || !mark || end) return;
        asking = true;
        void remember(mark, known, platform)
            .then(() => memoryOf(mark.pid, platform))
            .then((bytes) => (bytes > profile.memoryMaxBytes ? endIt('TOO_MUCH_MEMORY') : true))
            .catch(() => undefined)
            .finally(() => (asking = false));
    }, MEMORY_POLL_MS[platform]);

    const over = exited.then(async () => {
        clearTimeout(timer);
        clearInterval(memory);
        o.signal.removeEventListener('abort', onAbort);
        // What it started may still run after it: that goes too, and the place is free only then.
        const gone = await endIt('EXITED');
        for (const stream of [child.stdout, child.stderr]) stream.destroy();
        if (mark && gone) o.lock.ended(mark);
        return { end: end ?? 'EXITED', exitCode, gone };
    });
    if (!mark) {
        // There is nothing to write down.
        await over;
    }
    return {
        mark: mark ?? { pid: child.pid ?? 0, startedAt: '' },
        over,
        printed: () => ({ text, cut }),
        async stop() {
            await endIt('STOPPED');
            await over;
        },
    };
}
