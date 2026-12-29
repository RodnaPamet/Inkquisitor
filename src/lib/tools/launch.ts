/**
 * THE LAUNCH POLICY (Phase 13.2, D77): the one way the tool host starts a program. The fake tool runs inside the
 * host; each real adapter brings its own profile (13.4 and later), and 13.6 its two small programs.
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
 *
 * THE SECOND FORM, `startHelper` (13.6): a small program that answers and goes, or that we talk to: `git`, a server of the
 * tool protocol. It has input when it is asked for, 256 KiB of output unless its profile says otherwise, and it does not
 * take the one place of a heavy tool. The rules for the program, its environment and its end are the same ones, in the
 * same code. An argument of a helper is still ours: the module that owns the program makes it from a closed list.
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

const no = (reason: LaunchRefusal): never => {
    throw new LaunchRefusedError(reason);
};

/** The program where it really is: a file, no script of a shell's, and outside the project. */
async function programOutside(executable: string, folders: readonly string[], projectRoot: string | null, platform: HostPlatform): Promise<{ program: string; real: string[] }> {
    if (![executable, ...folders, ...(projectRoot === null ? [] : [projectRoot])].every((p) => path.isAbsolute(p) && !p.includes('\0'))) return no('NOT_A_FULL_PATH');
    let program = '';
    let project: string | null = null;
    let real: string[] = [];
    try {
        program = realpathSync(executable);
        project = projectRoot === null ? null : realpathSync(projectRoot);
        real = folders.map((f) => realpathSync(f));
        if (!statSync(program).isFile()) return no('NOT_A_PROGRAM');
    } catch (err) {
        if (err instanceof LaunchRefusedError) throw err;
        return no('NOT_A_PROGRAM');
    }
    if (platform === 'win32' && !['.exe', '.com'].includes(path.extname(program).toLowerCase())) return no('NEEDS_A_SHELL');
    if (project !== null && liesInside(project, program, await caseRuleOf(project))) return no('INSIDE_THE_PROJECT');
    return { program, real };
}

/** The program where it really is, once it may be started. */
export async function launchableProgram(place: LaunchPlace, platform: HostPlatform = hostPlatform()): Promise<string> {
    const { program, real } = await programOutside(place.executable, [place.jobFolder, place.projectRoot], place.projectRoot, platform);
    const [job, project] = real;
    return liesInside(project, job, await caseRuleOf(project)) ? no('JOB_INSIDE_THE_PROJECT') : program;
}

/** Why a program of ours is over. */
export type LaunchEnd = 'EXITED' | 'STOPPED' | 'TOO_LONG' | 'TOO_MUCH_MEMORY' | 'TOO_MUCH_OUTPUT' | 'NOT_STARTED';

export interface ProgramOver {
    end: LaunchEnd;
    exitCode: number | null;
    /** False: something of it could not be ended. */
    gone: boolean;
}

export interface LaunchedTool {
    readonly mark: ProcessMark;
    /** Settles once nothing of it is left. Never rejects. */
    readonly over: Promise<ProgramOver>;
    /** What it has printed, cut at `OUTPUT_MAX_CHARS`. Untrusted. */
    printed(): { text: string; cut: boolean };
    stop(): Promise<void>;
}

const OUTPUT_MAX_CHARS = 64 * 1_024;
/** Ten times a second where the answer is a file; every few seconds where a program has to be asked. */
const MEMORY_POLL_MS: Readonly<Record<HostPlatform, number>> = { linux: 100, darwin: 2_000, win32: 5_000 };

interface Started {
    readonly program: string;
    readonly args: readonly string[];
    readonly folder: string;
    readonly environment: Record<string, string>;
    readonly input: boolean;
    readonly memoryMaxBytes: number;
    readonly timeMaxMs: number;
    /** The one place for a heavy tool, for a program that takes it. */
    readonly lock: MachineLock | null;
    readonly signal: AbortSignal;
    /** The call's own folder, when the program is told of it: what left the tree may still name it. */
    readonly marker?: string;
}

/** Starts the program, and sees to its end. The caller listens to what it prints in the same turn. */
function begin(o: Started, platform: HostPlatform) {
    const windows = platform === 'win32';
    // It leads a group of its own: what it leaves behind is known by it.
    const child = spawn(o.program, o.args, { cwd: o.folder, env: o.environment as NodeJS.ProcessEnv, shell: false, detached: !windows, windowsHide: true, stdio: [o.input ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    // The same turn: nothing else runs between the start and the note of it.
    const mark = child.pid === undefined ? null : markOf(child.pid, platform);
    if (mark) o.lock?.started(mark);
    // It has ended already, or the system does not say when it started. One that cannot be written down does not run on;
    // in this same turn nobody has been told of its end, so the id is still its own.
    else if (child.pid !== undefined) {
        try {
            process.kill(windows ? child.pid : -child.pid, 'SIGKILL');
        } catch {
            // Nothing is left of it.
        }
    }
    const [stdout, stderr] = [child.stdout!, child.stderr!];
    // A program that ended while we wrote to it is over; that is told by its end, not by the pipe.
    child.stdin?.on('error', () => undefined);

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
    const known: KnownProcesses = new Map();
    const endIt = async (why: LaunchEnd): Promise<boolean> => {
        end ??= why;
        return mark ? endTree(mark, { marker: o.marker, platform, known }) : true;
    };
    const timer = setTimeout(() => void endIt('TOO_LONG'), o.timeMaxMs);
    const onAbort = () => void endIt('STOPPED');
    o.signal.addEventListener('abort', onAbort, { once: true });
    let asking = false;
    const memory = setInterval(() => {
        if (asking || !mark || end) return;
        asking = true;
        void remember(mark, known, platform)
            .then(() => memoryOf(mark.pid, platform))
            .then((bytes) => (bytes > o.memoryMaxBytes ? endIt('TOO_MUCH_MEMORY') : true))
            .catch(() => undefined)
            .finally(() => (asking = false));
    }, MEMORY_POLL_MS[platform]);

    /** What it printed last may still be on its way when it has ended: `settled` waits for it. */
    const over = async (settled: () => Promise<void> = async () => undefined): Promise<ProgramOver> => {
        await exited;
        clearTimeout(timer);
        clearInterval(memory);
        o.signal.removeEventListener('abort', onAbort);
        // What it started may still run after it: that goes too, and the place is free only then.
        const gone = await endIt('EXITED');
        await settled();
        child.stdin?.destroy();
        for (const stream of [stdout, stderr]) stream.destroy();
        if (mark && gone) o.lock?.ended(mark);
        return { end: end ?? 'EXITED', exitCode, gone };
    };
    return { stdin: child.stdin, stdout, stderr, mark, pid: child.pid ?? 0, endIt, over };
}

export async function launchTool(profile: LaunchProfile, place: LaunchPlace, o: { lock: MachineLock; signal: AbortSignal; environment?: Readonly<Record<string, string | undefined>> }): Promise<LaunchedTool> {
    const platform = hostPlatform();
    const program = await launchableProgram(place, platform);
    if (o.lock.busy()) throw new ToolSlotTakenError();
    o.signal.throwIfAborted();
    const folders = { PROJECT: place.projectRoot, JOB: place.jobFolder };
    const args = profile.args.map((a) => (typeof a === 'string' ? a : folders[a.folder]));
    const marker = profile.args.some((a) => typeof a !== 'string' && a.folder === 'JOB') ? place.jobFolder : undefined;
    const of = begin({ program, args, folder: place.jobFolder, environment: launchEnvironment(o.environment, platform), input: false, memoryMaxBytes: profile.memoryMaxBytes, timeMaxMs: profile.timeMaxMs, lock: o.lock, signal: o.signal, marker }, platform);
    let text = '';
    let cut = false;
    for (const stream of [of.stdout, of.stderr]) {
        stream.setEncoding('utf8');
        stream.on('data', (said: string) => {
            const room = OUTPUT_MAX_CHARS - text.length;
            cut ||= said.length > room;
            text += said.slice(0, Math.max(0, room));
        });
    }
    const over = of.over();
    if (!of.mark) {
        // There is nothing to write down.
        await over;
    }
    return {
        mark: of.mark ?? { pid: of.pid, startedAt: '' },
        over,
        printed: () => ({ text, cut }),
        async stop() {
            await of.endIt('STOPPED');
            await over;
        },
    };
}

// ─── The second form ───────────────────────────────────────────────

export interface HelperProfile {
    readonly id: string;
    /** Whole arguments, each a constant of ours or made from a closed list by the one module that owns the program. */
    readonly args: readonly string[];
    /** Constants of ours, over the clean environment. */
    readonly environment?: Readonly<Record<string, string>>;
    readonly memoryMaxBytes: number;
    readonly timeMaxMs: number;
    /** `HELPER_OUTPUT_MAX_BYTES` unless it is said. Past it the program is ended. */
    readonly outputMaxBytes?: number;
}
export interface HelperPlace {
    readonly executable: string;
    /** Where it starts. */
    readonly folder: string;
    /** The project it is about: the program lies outside it. Null: it is about none. */
    readonly projectRoot: string | null;
}
export interface Helper {
    /** Settles once nothing of it is left and what it printed is here. Never rejects. */
    readonly over: Promise<ProgramOver>;
    /** False when it takes no more: it has ended, or its input was closed. */
    write(text: string): boolean;
    endInput(): void;
    /** What it printed, unless `onOutput` took it. Untrusted. */
    output(): Buffer;
    /** What it said beside that, cut at the same bound. Untrusted. */
    said(): string;
    stop(): Promise<void>;
}
/** What is kept of what a helper prints. */
export const HELPER_OUTPUT_MAX_BYTES = 256 * 1_024;
/** How long the last of the output may take to arrive once nothing of the program is left. */
const DRAIN_MS = 2_000;

/** `input`: it is written to. `onOutput`: takes each piece as it comes, and then nothing is kept and nothing is counted. */
export async function startHelper(profile: HelperProfile, place: HelperPlace, o: { signal: AbortSignal; input?: boolean; onOutput?: (piece: Buffer) => void; environment?: Readonly<Record<string, string | undefined>> }): Promise<Helper> {
    const platform = hostPlatform();
    const { program, real } = await programOutside(place.executable, [place.folder], place.projectRoot, platform);
    o.signal.throwIfAborted();
    const environment = { ...launchEnvironment(o.environment, platform), ...profile.environment };
    const of = begin({ program, args: profile.args, folder: real[0], environment, input: o.input ?? false, memoryMaxBytes: profile.memoryMaxBytes, timeMaxMs: profile.timeMaxMs, lock: null, signal: o.signal }, platform);
    const max = profile.outputMaxBytes ?? HELPER_OUTPUT_MAX_BYTES;
    const kept = { output: [] as Buffer[], said: [] as Buffer[] };
    const bytes = { output: 0, said: 0 };
    const keep = (what: 'output' | 'said') => (piece: Buffer) => {
        const room = max - bytes[what];
        if (room > 0) kept[what].push(piece.subarray(0, room));
        bytes[what] += piece.length;
        if (what === 'output' && piece.length > room) void of.endIt('TOO_MUCH_OUTPUT');
    };
    of.stdout.on('data', o.onOutput ?? keep('output'));
    of.stderr.on('data', keep('said'));
    const ended = Promise.all([of.stdout, of.stderr].map((s) => new Promise<void>((resolve) => s.once('close', resolve).once('end', resolve))));
    let drained = false;
    const over = of
        .over(async () => {
            let timer: NodeJS.Timeout | undefined;
            await Promise.race([ended.then(() => void (drained = true)), new Promise<void>((resolve) => (timer = setTimeout(resolve, DRAIN_MS)))]);
            clearTimeout(timer);
        })
        // It may have ended before its last words were read: what is not whole is never handed on as the whole answer.
        .then((o): ProgramOver => (o.end !== 'EXITED' ? o : bytes.output > max ? { ...o, end: 'TOO_MUCH_OUTPUT' } : drained ? o : { ...o, end: 'TOO_LONG' }));
    const takes = (): boolean => Boolean(of.stdin?.writable);
    return {
        over,
        write: (text) => {
            if (!takes()) return false;
            of.stdin!.write(text);
            return true;
        },
        endInput: () => void of.stdin?.end(),
        output: () => Buffer.concat(kept.output),
        said: () => Buffer.concat(kept.said).toString('utf8'),
        async stop() {
            await of.endIt('STOPPED');
            await over;
        },
    };
}
