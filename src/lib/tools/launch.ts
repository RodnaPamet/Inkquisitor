/**
 * THE LAUNCH POLICY (Phase 13.2, D77): the one way the tool host starts a tool's program. No editor is started today: the
 * fake tool runs inside the host, and each real adapter brings its own profile (14.2 and later).
 *
 *   THE ARGUMENTS are constants of our release (`LaunchProfile`). Two places in them may be filled, each a whole argument:
 *   the project's folder and the call's job folder. Never a word of a command, of a model or of a file.
 *   NO SHELL. A `.cmd`, a `.bat`, or anything else Windows would hand to one is refused.
 *   THE PROGRAM is a full path, as the author is shown it, and it really lies outside the project: a project may hold
 *   anything, and opening one must not run what it brought.
 *   THE ENVIRONMENT is made new, from a list of names (`launchEnvironment`). A provider's key, a launch secret, a
 *   database address and everything else this process holds are not on it. The search path is the system's own.
 *   A PROFILE MAY SAY THE WHOLE ENVIRONMENT (`variables`, 14.2): constants of ours and the call's own private folder, never a
 *   word of a command. Then only what Windows cannot start a program without is kept of this process's.
 *   ONE AT A TIME on this computer, written down before anything else happens (`MachineLock`).
 *   IT ENDS, WHATEVER HAPPENS: when it is told to, at its time limit, over its memory limit, with the host. All that it
 *   started goes too, also when the program itself ended first, and is waited for (`processes.ts` says how it is found,
 *   and what is not).
 *
 * A QUESTION (`askTool`, 13.4) is a program asked for its version or its list: it opens no project, so it names none. It is
 * started and ended by the same code as an editor, under every rule above. Three things differ: it is held apart from EVERY
 * linked project, what it answers is taken from its standard output alone, and constants of ours may be added to its
 * environment. It takes the one place too, so a host
 * that dies while it hangs leaves it written down for the next one. It does not wait: a place that is taken is
 * `ToolSlotTakenError`, and the caller goes on without the answer. A look of its own is a job, and the host does one
 * job at a time, so there the place is free.
 *
 * A PROFILE THAT ASKS FOR A SANDBOX (`sandbox`, 14.2) is started on Linux inside bubblewrap, by the policy the exporter's
 * tools have (`src/lib/export/sandbox.ts`), whatever `EXPORT_SANDBOX` says: no network, no right, the system and the
 * program to read, and the call's job folder alone to write in. Where bubblewrap cannot run, the program is not started.
 *
 * WHAT IT IS NOT, WITHOUT THAT: a sandbox. An editor can read and write whatever the author can. On Linux memory is watched ten times
 * a second. On Windows and macOS it is asked for every few seconds, and a hard limit on Windows would need a Job Object,
 * which is native code; so there the page says "limited protection" (`protection.ts`).
 *
 * What a program prints is untrusted: bounded, kept for its adapter, never logged. Node only, in the tool host only.
 *
 * A HELPER (`startHelper`, 13.6): a small program that answers and goes, or that we talk to: `git`, a server of the
 * tool protocol. It has input when it is asked for, 256 KiB of output unless its profile says otherwise, and it does not
 * take the one place of a heavy tool. The rules for the program, its environment and its end are the same ones, in the
 * same code. An argument of a helper is still ours: the module that owns the program makes it from a closed list.
 */
import { spawn } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bwrapPath, hostView, sandboxAvailable, sandboxedCommand, SandboxUnavailableError, toolPaths, treeUsage, type SandboxSpec } from '@/lib/export/sandbox';
import { ToolSlotTakenError, type MachineLock } from './host/machine-lock';
import { endTree, hostPlatform, markOf, memoryOf, remember, type HostPlatform, type KnownProcesses, type ProcessMark } from './host/processes';
import { caseRuleOf, liesInside } from './paths';

/** An argument: a constant, or one of the two folders, whole. */
export type LaunchArgument = string | { readonly folder: 'PROJECT' | 'JOB' };

/** What a variable may hold: a constant of our release, or the call's own private folder. */
export type LaunchVariable = string | { readonly folder: 'PRIVATE' };

export interface LaunchProfile {
    readonly id: string;
    readonly args: readonly LaunchArgument[];
    readonly memoryMaxBytes: number;
    readonly timeMaxMs: number;
    /** All of its environment. Without it the program gets `launchEnvironment`. */
    readonly variables?: Readonly<Record<string, LaunchVariable>>;
    /** Needs `privateFolder` in the place. */
    readonly sandbox?: {
        /** Folders of ours it reads. The program's own install folder is added. */
        readonly readOnly: readonly string[];
        /** The largest file it may write. */
        readonly fileMaxBytes: number;
        /** How much its private folder holds: memory, and counted as such. */
        readonly privateMaxBytes: number;
    };
}

export interface LaunchPlace {
    /** The program's full path, as it was found and as the author was shown it. */
    readonly executable: string;
    readonly projectRoot: string;
    /** The call's own folder in the app data. The program starts in it. */
    readonly jobFolder: string;
    /** An empty folder of the call's, beside the job's: the program's home and its temporary files. It starts there when it has one. */
    readonly privateFolder?: string;
}

export const LAUNCH_REFUSALS = ['NOT_A_FULL_PATH', 'NOT_A_PROGRAM', 'NEEDS_A_SHELL', 'INSIDE_THE_PROJECT', 'JOB_INSIDE_THE_PROJECT', 'NO_SANDBOX'] as const;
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
const allFullPaths = (paths: readonly string[]): void => {
    if (!paths.every((p) => path.isAbsolute(p) && !p.includes('\0'))) no('NOT_A_FULL_PATH');
};
const realOf = (p: string): string => {
    try {
        return realpathSync(p);
    } catch {
        return no('NOT_A_PROGRAM');
    }
};

/** The program where it really is: a file, no script of a shell's, and outside each of these folders (their real paths). */
async function programApartFrom(folders: readonly string[], executable: string, platform: HostPlatform): Promise<string> {
    const program = realOf(executable);
    if (!statSync(program, { throwIfNoEntry: false })?.isFile()) return no('NOT_A_PROGRAM');
    if (platform === 'win32' && !['.exe', '.com'].includes(path.extname(program).toLowerCase())) return no('NEEDS_A_SHELL');
    for (const folder of folders) if (liesInside(folder, program, await caseRuleOf(folder))) return no('INSIDE_THE_PROJECT');
    return program;
}

/** The same for one that has a job folder of ours, which lies outside them too. */
async function withJobApartFrom(folders: readonly string[], at: { executable: string; jobFolder: string }, platform: HostPlatform): Promise<string> {
    const program = await programApartFrom(folders, at.executable, platform);
    const job = realOf(at.jobFolder);
    for (const folder of folders) if (liesInside(folder, job, await caseRuleOf(folder))) return no('JOB_INSIDE_THE_PROJECT');
    return program;
}

/** The program where it really is, once it may be started. */
export async function launchableProgram(place: LaunchPlace, platform: HostPlatform = hostPlatform()): Promise<string> {
    allFullPaths([place.executable, place.projectRoot, place.jobFolder]);
    return withJobApartFrom([realOf(place.projectRoot)], place, platform);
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

interface LaunchDeps {
    lock: MachineLock;
    signal: AbortSignal;
    environment?: Readonly<Record<string, string | undefined>>;
}

const OUTPUT_MAX_CHARS = 64 * 1_024;
const LAST_WORDS_MS = 1_000;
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
    /** The sandbox it was put in: what it keeps in its private folder counts as memory. */
    readonly sandbox?: SandboxSpec;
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
    // What it printed last may still be on its way when it has ended.
    const saidAll = Promise.all([stdout, stderr].map((s) => new Promise<void>((resolve) => s.once('close', resolve).once('end', resolve))));
    const known: KnownProcesses = new Map();
    const endIt = async (why: LaunchEnd): Promise<boolean> => {
        end ??= why;
        return mark ? endTree(mark, { marker: o.marker, platform, known }) : true;
    };
    const timer = setTimeout(() => void endIt('TOO_LONG'), o.timeMaxMs);
    const onAbort = () => void endIt('STOPPED');
    o.signal.addEventListener('abort', onAbort, { once: true });
    // What it keeps in its private folder is memory too. The folder is looked at from here once, while it is certainly there.
    const disk = o.sandbox && { dir: o.sandbox.dir, bytes: o.sandbox.limits.diskBytes, seenBy: { pid: null }, host: hostView(o.sandbox.dir) };
    const memoryNow = async (pid: number): Promise<number> => (disk ? treeUsage(pid, disk).memoryBytes : memoryOf(pid, platform));
    let asking = false;
    const memory = setInterval(() => {
        if (asking || !mark || end) return;
        asking = true;
        void remember(mark, known, platform)
            .then(() => memoryNow(mark.pid))
            .then((bytes) => (bytes > o.memoryMaxBytes ? endIt('TOO_MUCH_MEMORY') : true))
            .catch(() => undefined)
            .finally(() => (asking = false));
    }, MEMORY_POLL_MS[platform]);

    /** `lastWordsMs`: how long the last of its output may take to arrive once nothing of it is left. `whole`: it all came. */
    const over = async (lastWordsMs: number): Promise<ProgramOver & { whole: boolean }> => {
        await exited;
        clearTimeout(timer);
        clearInterval(memory);
        o.signal.removeEventListener('abort', onAbort);
        // What it started may still run after it: that goes too, and the place is free only then.
        const gone = await endIt('EXITED');
        let whole = false;
        if (end !== 'NOT_STARTED') {
            let late: NodeJS.Timeout | undefined;
            await Promise.race([saidAll.then(() => void (whole = true)), new Promise<void>((resolve) => (late = setTimeout(resolve, lastWordsMs)))]);
            clearTimeout(late);
        }
        child.stdin?.destroy();
        for (const stream of [stdout, stderr]) stream.destroy();
        if (mark && gone) o.lock?.ended(mark);
        return { end: end ?? 'EXITED', exitCode, gone, whole };
    };
    return { stdin: child.stdin, stdout, stderr, mark, pid: child.pid ?? 0, endIt, over };
}

interface Heavy {
    program: string;
    args: readonly string[];
    folder: string;
    environment: Record<string, string>;
    marker?: string;
    sandbox?: SandboxSpec;
    memoryMaxBytes: number;
    timeMaxMs: number;
}

/** A program that takes the one place: a tool, or a question to one. */
async function start(at: Heavy, o: LaunchDeps, platform: HostPlatform): Promise<LaunchedTool & { answered(): Promise<{ text: string; cut: boolean }> }> {
    if (o.lock.busy()) throw new ToolSlotTakenError();
    o.signal.throwIfAborted();
    const of = begin({ ...at, input: false, lock: o.lock, signal: o.signal }, platform);
    const all = { text: '', cut: false };
    const out = { text: '', cut: false };
    const keep = (kept: typeof all, said: string): void => {
        const room = OUTPUT_MAX_CHARS - kept.text.length;
        kept.cut ||= said.length > room;
        kept.text += said.slice(0, Math.max(0, room));
    };
    for (const stream of [of.stdout, of.stderr]) {
        stream.setEncoding('utf8');
        stream.on('data', (said: string) => {
            keep(all, said);
            if (stream === of.stdout) keep(out, said);
        });
    }
    const ended = of.over(LAST_WORDS_MS);
    const over = ended.then(({ end, exitCode, gone }): ProgramOver => ({ end, exitCode, gone }));
    if (!of.mark) {
        // There is nothing to write down.
        await over;
    }
    return {
        mark: of.mark ?? { pid: of.pid, startedAt: '' },
        over,
        printed: () => ({ ...all }),
        // An answer whose end never came is a cut one, however short.
        answered: async () => ({ text: out.text, cut: out.cut || !(await ended).whole }),
        async stop() {
            await of.endIt('STOPPED');
            await over;
        },
    };
}

export async function launchTool(profile: LaunchProfile, place: LaunchPlace, o: LaunchDeps): Promise<LaunchedTool> {
    const platform = hostPlatform();
    const program = await launchableProgram(place, platform);
    const folders = { PROJECT: place.projectRoot, JOB: place.jobFolder };
    const args = profile.args.map((a) => (typeof a === 'string' ? a : folders[a.folder]));
    const marker = profile.args.some((a) => typeof a !== 'string' && a.folder === 'JOB') ? place.jobFolder : undefined;
    const own = place.privateFolder;
    if (own !== undefined) allFullPaths([own]);
    else if (profile.sandbox || Object.values(profile.variables ?? {}).some((v) => typeof v !== 'string')) return no('NOT_A_FULL_PATH');
    const variables = profile.variables && Object.fromEntries(Object.entries(profile.variables).map(([k, v]) => [k, typeof v === 'string' ? v : own!]));
    const clean = launchEnvironment(o.environment, platform);
    const alone = (said: Readonly<Record<string, string>>) => ({ ...(clean.SystemRoot ? { SystemRoot: clean.SystemRoot } : {}), PATH: clean.PATH, ...said });
    const at: Heavy = { program, args, folder: own ?? place.jobFolder, environment: variables ? alone(variables) : clean, marker, memoryMaxBytes: profile.memoryMaxBytes, timeMaxMs: profile.timeMaxMs };
    if (!profile.sandbox || platform !== 'linux') return start(at, o, platform);

    const { readOnly, fileMaxBytes, privateMaxBytes } = profile.sandbox;
    const sandbox: SandboxSpec = {
        dir: own!,
        readOnly: [...toolPaths(program), ...readOnly],
        writable: place.jobFolder,
        env: variables,
        limits: { cpuSeconds: Math.ceil(profile.timeMaxMs / 1_000) * os.availableParallelism(), memoryBytes: profile.memoryMaxBytes, fileBytes: fileMaxBytes, diskBytes: privateMaxBytes },
    };
    try {
        if (!sandboxAvailable('bwrap').ok) throw new LaunchRefusedError('NO_SANDBOX');
        const { args: inside } = sandboxedCommand(sandbox, [program, ...args], 'bwrap');
        return await start({ ...at, program: bwrapPath(), args: inside, environment: alone({}), sandbox }, o, platform);
    } catch (err) {
        if (err instanceof SandboxUnavailableError) throw new LaunchRefusedError('NO_SANDBOX');
        throw err;
    }
}

/** A question to a program: constants of our release, none of them a folder. */
export interface ToolQuestion {
    readonly args: readonly string[];
    readonly timeMaxMs: number;
    /** Added to its environment: constants of our release too. */
    readonly variables?: Readonly<Record<string, string>>;
}
export interface AskPlace {
    readonly executable: string;
    /** Every linked project's folder. One that is not there now holds no program. */
    readonly apart: readonly string[];
    /** An empty folder of ours. The program starts in it. */
    readonly jobFolder: string;
}
export interface ToolAnswer {
    end: LaunchEnd;
    exitCode: number | null;
    /** Its standard output, cut at `OUTPUT_MAX_CHARS`. Untrusted. */
    text: string;
    cut: boolean;
}
/** A program that says its version is a small one until it does more than that. */
const QUESTION_MEMORY_MAX_BYTES = 4 * 1_024 ** 3;

export async function askTool(question: ToolQuestion, place: AskPlace, o: LaunchDeps): Promise<ToolAnswer> {
    allFullPaths([place.executable, place.jobFolder]);
    const platform = hostPlatform();
    const apart = place.apart.flatMap((folder) => {
        try {
            return [realpathSync(folder)];
        } catch {
            return [];
        }
    });
    const program = await withJobApartFrom(apart, place, platform);
    const environment = { ...question.variables, ...launchEnvironment(o.environment, platform) };
    const asked = await start({ program, args: question.args, folder: place.jobFolder, environment, memoryMaxBytes: QUESTION_MEMORY_MAX_BYTES, timeMaxMs: question.timeMaxMs }, o, platform);
    const { end, exitCode } = await asked.over;
    return { end, exitCode, ...(await asked.answered()) };
}

// ─── A helper ───────────────────────────────────────────────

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
    allFullPaths([place.executable, place.folder, ...(place.projectRoot === null ? [] : [place.projectRoot])]);
    const folder = realOf(place.folder);
    const program = await programApartFrom(place.projectRoot === null ? [] : [realOf(place.projectRoot)], place.executable, platform);
    o.signal.throwIfAborted();
    const environment = { ...launchEnvironment(o.environment, platform), ...profile.environment };
    const of = begin({ program, args: profile.args, folder, environment, input: o.input ?? false, memoryMaxBytes: profile.memoryMaxBytes, timeMaxMs: profile.timeMaxMs, lock: null, signal: o.signal }, platform);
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
    const over = of
        .over(DRAIN_MS)
        // It may have ended before its last words were read: what is not whole is never handed on as the whole answer.
        .then(({ end, exitCode, gone, whole }): ProgramOver => ({ end: end !== 'EXITED' ? end : bytes.output > max ? 'TOO_MUCH_OUTPUT' : whole ? end : 'TOO_LONG', exitCode, gone }));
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
