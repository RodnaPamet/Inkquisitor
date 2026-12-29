/**
 * THE PROCESSES OF A TOOL, ON THREE SYSTEMS (Phase 13.2). When did a process start, what belongs to it, how much memory
 * does it hold, and end all of it.
 *
 *   Linux     /proc, and `killTreeAndWait` of the exporter's sandbox (`src/lib/export/sandbox.ts`)
 *   macOS     `/bin/ps`: the same walk over its table
 *   Windows   the system's own PowerShell for the table, and `taskkill /PID <id> /T /F` to end a tree
 *
 * A PROCESS IS ITS ID AND ITS START TIME. An id alone is given to somebody else once its process is gone, so nothing is
 * ended, and nobody is taken to be alive, on an id alone. On Linux the start time carries the boot it was counted in.
 *
 * Every program named here is a full path of the system's, started without a shell, and every argument is a constant or
 * a whole number. The Windows and macOS halves are written from the vendors' pages: the walk is tested on Linux with the
 * same `ps`, and nothing of Windows has been run.
 */
import { execFile, execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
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
    /** Memory that is in use, in kilobytes. */
    kb: number;
}

const isPid = (pid: number): boolean => Number.isSafeInteger(pid) && pid > 0;
const ASK_MS = 10_000;
const TABLE_MAX_BYTES = 16 * 1_024 * 1_024;
const systemRoot = (): string => process.env.SystemRoot ?? 'C:\\Windows';
const powershell = (): string => path.win32.join(systemRoot(), 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const PS = '/bin/ps';

/** `pid ppid kilobytes`, one process a line, on both systems that are asked by a program. */
const WINDOWS_TABLE = "Get-CimInstance Win32_Process | ForEach-Object { '{0} {1} {2}' -f $_.ProcessId, $_.ParentProcessId, [math]::Floor($_.WorkingSetSize / 1024) }";
const tableCommand = (platform: Exclude<HostPlatform, 'linux'>): [string, string[]] =>
    platform === 'darwin' ? [PS, ['-axo', 'pid=,ppid=,rss=']] : [powershell(), ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_TABLE]];
const startCommand = (platform: Exclude<HostPlatform, 'linux'>, pid: number): [string, string[]] =>
    platform === 'darwin' ? [PS, ['-o', 'lstart=', '-p', String(pid)]] : [powershell(), ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${pid}).StartTime.ToFileTimeUtc()`]];

export function parseProcessTable(text: string): ProcessLine[] {
    return text.split('\n').flatMap((line) => {
        const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s*$/.exec(line);
        return m ? [{ pid: Number(m[1]), ppid: Number(m[2]), kb: Number(m[3]) }] : [];
    });
}

/** A process and everything it started, itself first. Empty when it is not there. */
export function treeOf(table: readonly ProcessLine[], root: number): ProcessLine[] {
    const own = table.find((p) => p.pid === root);
    const tree = own ? [own] : [];
    // Windows keeps the id of a parent that is gone, so a line may name itself or an earlier one: each is taken once.
    const seen = new Set(tree.map((p) => p.pid));
    for (let i = 0; i < tree.length; i++) {
        for (const p of table) {
            if (p.ppid !== tree[i].pid || seen.has(p.pid)) continue;
            seen.add(p.pid);
            tree.push(p);
        }
    }
    return tree;
}

/** The ids and the states of `/proc/<pid>/stat` begin after the program's name, which may hold spaces and brackets. */
function linuxStart(pid: number): string | null {
    try {
        const raw = readFileSync(`/proc/${pid}/stat`, 'utf8');
        const rest = raw.slice(raw.lastIndexOf(')') + 2).split(' ');
        if (rest[0] === 'Z' || rest[0] === 'X') return null; // it has ended; its parent has not asked yet
        return `${readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()}:${rest[19]}`;
    } catch {
        return null;
    }
}

/** When this process started, in words only this function writes; null when there is none. */
export function startOf(pid: number, platform: HostPlatform = hostPlatform()): string | null {
    if (!isPid(pid)) return null;
    if (platform === 'linux') return linuxStart(pid);
    try {
        const [file, args] = startCommand(platform, pid);
        const said = execFileSync(file, args, { encoding: 'utf8', timeout: ASK_MS, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, env: { LC_ALL: 'C', SystemRoot: systemRoot() } as unknown as NodeJS.ProcessEnv }).trim();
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

const tableNow = (platform: Exclude<HostPlatform, 'linux'>): Promise<ProcessLine[]> =>
    new Promise((resolve) => {
        const [file, args] = tableCommand(platform);
        execFile(file, args, { encoding: 'utf8', timeout: ASK_MS, maxBuffer: TABLE_MAX_BYTES, windowsHide: true }, (err, out) => resolve(err ? [] : parseProcessTable(out)));
    });

/** The memory of a tree, in bytes. */
export async function memoryOf(root: number, platform: HostPlatform = hostPlatform()): Promise<number> {
    if (platform === 'linux') return treeUsage(root).memoryBytes;
    return treeOf(await tableNow(platform), root).reduce((sum, p) => sum + p.kb * 1_024, 0);
}

const KILL_WAIT_MS = 10_000;

/**
 * End a tree and wait until nothing of it is left. True when it is gone. `marker` (Linux): the call's own job folder,
 * which a process that left the tree still names on its command line.
 */
export async function endTree(root: number, o: { marker?: string; platform?: HostPlatform } = {}): Promise<boolean> {
    const platform = o.platform ?? hostPlatform();
    if (!isPid(root)) return true;
    if (platform === 'linux') return killTreeAndWait(root, o.marker, KILL_WAIT_MS);
    const until = Date.now() + KILL_WAIT_MS;
    // What was seen to belong to it is ended by its own id: once the root is gone, nothing leads to what it started.
    const known = new Map<number, string>();
    do {
        for (const p of treeOf(await tableNow(platform), root)) {
            const startedAt = known.has(p.pid) ? null : startOf(p.pid, platform);
            if (startedAt) known.set(p.pid, startedAt);
        }
        if (platform === 'win32') await new Promise<void>((resolve) => execFile(path.win32.join(systemRoot(), 'System32', 'taskkill.exe'), ['/PID', String(root), '/T', '/F'], { timeout: ASK_MS, windowsHide: true }, () => resolve()));
        let left = 0;
        for (const [pid, startedAt] of known) {
            if (!isAlive({ pid, startedAt }, platform)) continue;
            left++;
            try {
                process.kill(pid, 'SIGKILL');
            } catch {
                // It ended between the question and the order.
            }
        }
        if (left === 0) return true;
        await new Promise((resolve) => setTimeout(resolve, 50));
    } while (Date.now() < until);
    return [...known].every(([pid, startedAt]) => !isAlive({ pid, startedAt }, platform));
}
