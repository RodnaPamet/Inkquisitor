/**
 * THE PROCESSES OF A TOOL, ON THREE SYSTEMS (Phase 13.2). When did a process start, what belongs to it, how much memory
 * does it hold, and end all of it.
 *
 *   Linux     /proc
 *   macOS     `/bin/ps`: the same walk over its table
 *   Windows   the system's own PowerShell for the table, and `taskkill /PID <id> /T /F` to end a tree
 *
 * A PROCESS IS ITS ID AND ITS START TIME. An id alone is given to somebody else once its process is gone, so nothing is
 * ended, and nobody is taken to be alive, on an id alone. On Linux the start time carries the boot it was counted in;
 * on macOS it is asked for in UTC, so a computer that travels does not take its own host for gone.
 *
 * WHAT BELONGS TO A PROCESS THAT IS GONE. Its children have another parent by then (Linux, macOS) or name one that is not
 * there (Windows). So a program of ours leads a process group of its own (`launchTool`), whose id no system gives to a
 * new process while one member lives; on Windows the parent's id is still read; and what was seen to belong to it while
 * it ran is remembered with its start time (`remember`). What is NOT found: a process that left the group, started and
 * lost its parent between two looks.
 *
 * Every program named here is a full path of the system's, started without a shell, and every argument is a constant or
 * a whole number. The Windows and macOS halves are written from the vendors' pages: the walk is tested on Linux with the
 * same `ps`, and nothing of Windows has been run.
 */
import { execFile, execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { killTreeAndWait, treeUsage } from '@/lib/export/sandbox';

export type HostPlatform = 'linux' | 'darwin' | 'win32';
export const hostPlatform = (): HostPlatform => (process.platform === 'win32' || process.platform === 'darwin' ? process.platform : 'linux');

/** A process of ours, as it is written down: enough to know it again. */
export interface ProcessMark {
    readonly pid: number;
    readonly startedAt: string;
}

export interface ProcessLine {
    pid: number;
    ppid: number;
    /** The process group it is in; 0 on Windows, which has none. */
    group: number;
    /** Memory that is in use, in kilobytes. Zero on Linux, where `treeUsage` measures it. */
    kb: number;
    /** As `startOf` says it. */
    startedAt: string;
}

const isPid = (pid: number): boolean => Number.isSafeInteger(pid) && pid > 0;
const ASK_MS = 10_000;
const TABLE_MAX_BYTES = 16 * 1_024 * 1_024;
const systemRoot = (): string => process.env.SystemRoot ?? 'C:\\Windows';
const powershell = (): string => path.win32.join(systemRoot(), 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const PS = '/bin/ps';

/** `pid ppid group kilobytes start`, one process a line, on both systems that are asked by a program. */
const WINDOWS_TABLE = "Get-CimInstance Win32_Process | Where-Object { $_.CreationDate } | ForEach-Object { '{0} {1} 0 {2} {3}' -f $_.ProcessId, $_.ParentProcessId, [math]::Floor($_.WorkingSetSize / 1024), $_.CreationDate.ToFileTimeUtc() }";
const tableCommand = (platform: Exclude<HostPlatform, 'linux'>): [string, string[]] =>
    platform === 'darwin' ? [PS, ['-axo', 'pid=,ppid=,pgid=,rss=,lstart=']] : [powershell(), ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_TABLE]];
const startCommand = (platform: Exclude<HostPlatform, 'linux'>, pid: number): [string, string[]] =>
    platform === 'darwin' ? [PS, ['-o', 'lstart=', '-p', String(pid)]] : [powershell(), ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CreationDate.ToFileTimeUtc()`]];
/** The same words wherever the computer is and whatever it speaks: a start time is compared as it was written down. */
const askingEnvironment = (): NodeJS.ProcessEnv => ({ LC_ALL: 'C', TZ: 'UTC', SystemRoot: systemRoot() }) as unknown as NodeJS.ProcessEnv;

export function parseProcessTable(text: string): ProcessLine[] {
    return text.split('\n').flatMap((line) => {
        const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\S.*)$/.exec(line);
        return m ? [{ pid: Number(m[1]), ppid: Number(m[2]), group: Number(m[3]), kb: Number(m[4]), startedAt: m[5].trim() }] : [];
    });
}

/** A process, everything it started and everything in the group it leads, itself first; without itself once it is gone. */
export function treeOf(table: readonly ProcessLine[], root: number): ProcessLine[] {
    const own = table.find((p) => p.pid === root);
    const tree = own ? [own] : [];
    // Windows keeps the id of a parent that is gone, so a line may name itself or an earlier one: each is taken once.
    const seen = new Set([root]);
    const ids = [root];
    for (let i = 0; i < ids.length; i++) {
        for (const p of table) {
            if ((p.ppid !== ids[i] && p.group !== ids[i]) || seen.has(p.pid)) continue;
            seen.add(p.pid);
            ids.push(p.pid);
            tree.push(p);
        }
    }
    return tree;
}

/** The ids and the states of `/proc/<pid>/stat` begin after the program's name, which may hold spaces and brackets. */
function linuxLine(pid: number, boot: string): ProcessLine | null {
    try {
        const raw = readFileSync(`/proc/${pid}/stat`, 'utf8');
        const rest = raw.slice(raw.lastIndexOf(')') + 2).split(' ');
        if (rest[0] === 'Z' || rest[0] === 'X') return null; // it has ended; its parent has not asked yet
        return { pid, ppid: Number(rest[1]), group: Number(rest[2]), kb: 0, startedAt: `${boot}:${rest[19]}` };
    } catch {
        return null;
    }
}
const linuxBoot = (): string => readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
function linuxTable(): ProcessLine[] {
    const boot = linuxBoot();
    return readdirSync('/proc').flatMap((name) => (/^\d+$/.test(name) ? (linuxLine(Number(name), boot) ?? []) : []));
}

/** When this process started, in words only this function writes; null when there is none. */
export function startOf(pid: number, platform: HostPlatform = hostPlatform()): string | null {
    if (!isPid(pid)) return null;
    try {
        if (platform === 'linux') return linuxLine(pid, linuxBoot())?.startedAt ?? null;
        const [file, args] = startCommand(platform, pid);
        const said = execFileSync(file, args, { encoding: 'utf8', timeout: ASK_MS, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, env: askingEnvironment() }).trim();
        return said === '' ? null : said;
    } catch {
        return null;
    }
}

export function markOf(pid: number, platform: HostPlatform = hostPlatform()): ProcessMark | null {
    const startedAt = startOf(pid, platform);
    return startedAt === null ? null : { pid, startedAt };
}

/** Whether the very process that was written down is still running: the same id AND the same start time. */
export const isAlive = (mark: ProcessMark, platform: HostPlatform = hostPlatform()): boolean => startOf(mark.pid, platform) === mark.startedAt;

/** Null when it could not be asked: that is not "nothing runs". */
async function tableNow(platform: HostPlatform): Promise<ProcessLine[] | null> {
    try {
        if (platform === 'linux') return linuxTable();
        const [file, args] = tableCommand(platform);
        const said = await new Promise<string>((resolve, reject) => {
            execFile(file, args, { encoding: 'utf8', timeout: ASK_MS, maxBuffer: TABLE_MAX_BYTES, windowsHide: true, env: askingEnvironment() }, (err, out) => (err ? reject(err) : resolve(out)));
        });
        const table = parseProcessTable(said);
        return table.length > 0 ? table : null;
    } catch {
        return null;
    }
}

/** The memory of a tree, in bytes. */
export async function memoryOf(root: number, platform: HostPlatform = hostPlatform()): Promise<number> {
    if (platform === 'linux') return treeUsage(root).memoryBytes;
    return treeOf((await tableNow(platform)) ?? [], root).reduce((sum, p) => sum + p.kb * 1_024, 0);
}

/** Processes that were seen to belong to one of ours: id to start time. */
export type KnownProcesses = Map<number, string>;

/** Whether `start` is not before `than`, both as `startOf` says them. On Linux another boot is never "after". */
function notBefore(start: string, than: string, platform: HostPlatform): boolean {
    if (platform === 'darwin') return Date.parse(`${start} UTC`) >= Date.parse(`${than} UTC`);
    const [a, b] = [start.split(':'), than.split(':')];
    if (a.length !== b.length || (platform === 'linux' && a[0] !== b[0])) return false;
    const [x, y] = [a.at(-1)!, b.at(-1)!];
    return /^\d+$/.test(x) && /^\d+$/.test(y) && BigInt(x) >= BigInt(y);
}

/** Add to `known` what belongs, in this table, to the process that was written down or to anything known of it. */
export function learn(table: readonly ProcessLine[], mark: ProcessMark, known: KnownProcesses, platform: HostPlatform): void {
    known.set(mark.pid, mark.startedAt);
    // A map gives what is added while it is walked, so what is found is looked under as well.
    for (const [pid, startedAt] of known) {
        const now = table.find((p) => p.pid === pid);
        if (now && now.startedAt !== startedAt) continue; // the id is somebody else's by now
        for (const p of treeOf(table, pid)) if (p.pid !== process.pid && !known.has(p.pid) && notBefore(p.startedAt, mark.startedAt, platform)) known.set(p.pid, p.startedAt);
    }
}

/** Look at what one of ours has started, so that it is found even after it has left. Never throws. */
export async function remember(mark: ProcessMark, known: KnownProcesses, platform: HostPlatform = hostPlatform()): Promise<void> {
    const table = await tableNow(platform);
    if (table) learn(table, mark, known, platform);
}

/**
 * Whether anything is left of a program an EARLIER host wrote down: itself or, on Linux, the group it led. On the two
 * others a start time does not say which boot it is from, so there only the program itself is known again.
 */
export function anythingLeftOf(mark: ProcessMark, platform: HostPlatform = hostPlatform()): boolean {
    if (isAlive(mark, platform)) return true;
    if (platform !== 'linux') return false;
    const [table, known]: [ProcessLine[], KnownProcesses] = [linuxTable(), new Map()];
    learn(table, mark, known, platform);
    return known.size > 1;
}

const KILL_WAIT_MS = 10_000;

/**
 * End a process of ours with all it started, and wait until nothing of it is left. True when it is gone; false too when
 * the system could not be asked. `known`: what `remember` found while it ran. `marker` (Linux): the call's own job
 * folder, which a process that left the tree may still name on its command line.
 */
export async function endTree(mark: ProcessMark, o: { marker?: string; platform?: HostPlatform; known?: KnownProcesses } = {}): Promise<boolean> {
    const platform = o.platform ?? hostPlatform();
    if (!isPid(mark.pid)) return true;
    const known = o.known ?? new Map<number, string>();
    for (const until = Date.now() + KILL_WAIT_MS; ; ) {
        const table = await tableNow(platform);
        if (table) {
            learn(table, mark, known, platform);
            const left = table.filter((p) => known.get(p.pid) === p.startedAt);
            if (platform === 'win32' && left.some((p) => p.pid === mark.pid)) {
                await new Promise<void>((resolve) => execFile(path.win32.join(systemRoot(), 'System32', 'taskkill.exe'), ['/PID', String(mark.pid), '/T', '/F'], { timeout: ASK_MS, windowsHide: true }, () => resolve()));
            }
            for (const { pid } of left) {
                try {
                    process.kill(pid, 'SIGKILL');
                } catch {
                    // It ended between the question and the order.
                }
            }
            const named = platform !== 'linux' || !o.marker || (await killTreeAndWait(null, o.marker, 0));
            if (left.length === 0 && named) return true;
        }
        if (Date.now() >= until) return false;
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
}
