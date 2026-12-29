/**
 * THE TOOLS' SANDBOX (Phase 6.H-b, owner decision D42: "namespaces in-container"). EPUBCheck and Chromium read the
 * author's book, and the book is untrusted input to them; each runs under bubblewrap with the smallest world that
 * lets it work, and under CPU and memory caps a watchdog enforces. Server-only; used by `epubcheck.ts` and
 * `chromium-pdf.ts`, which keep their own wall-clock timeouts and output caps beside these.
 *
 * THE POLICY (`bwrapArgs`):
 *   - `--unshare-all` (network, IPC, PID, UTS, cgroup and, where the kernel allows, a user namespace): no network
 *     interface but loopback, nothing of the host's processes, no host IPC;
 *   - `--die-with-parent` (the tool dies with its sandbox) and `--new-session` (no terminal to inject keystrokes into);
 *   - `--cap-drop ALL`: no capability inside, whoever starts it. bubblewrap drops them itself for an unprivileged
 *     caller, but run by ROOT (a development container) it KEEPS every capability in the new user namespace, and a
 *     tool could then `mount -o remount,bind,rw /usr` and write to the host's /usr through its own read-only bind;
 *   - a root of its own that is READ-ONLY (`--remount-ro /`), holding only what a tool needs to run: /usr, the
 *     /bin, /lib, /lib64 and /sbin of the host (or their symlinks), the dynamic loader's cache, and the tool's own
 *     install directory (and the targets of the symlinks in it, such as a JDK's conf), each read-only;
 *   - ONE writable directory (a second one only for a caller that asks, `writable`), the run's private directory, at its own path: a TMPFS of its own (`--perms 0700 --size
 *     N --tmpfs`, owner decision of 2026-12-05, issue #96), `diskBytes` in size, so a tool that fills it gets ENOSPC
 *     and never the exporter's /tmp. It is not the host's directory: what the caller wrote there for the tool (the
 *     EPUB, the fontconfig file) is bound into it READ-ONLY, file by file (`inputs`), and nothing a tool writes is
 *     read back from it (both tools answer over a pipe: EPUBCheck's report on stdout, Chromium's PDF over the
 *     DevTools pipe), so it is gone with the sandbox;
 *   - never a read-only path that is the root or holds the app's directory (`assertBindable`): a JDK link or an
 *     EPUBCHECK_JAR placed at the app's top level would otherwise put the app's files and env files inside;
 *   - a minimal /proc of the new PID namespace and a minimal /dev, itself READ-ONLY (`--remount-ro /dev`: bubblewrap's
 *     /dev is a writable tmpfs, whose files are memory no cap would see); no /etc but the loader's cache, no /home, no /run,
 *     no /var, no /tmp of the host — so neither the app's directory, its env files, /etc/passwd nor another run's
 *     files exist inside;
 *   - an environment of its own (`--clearenv`): PATH, HOME and TMPDIR (the private directory), LANG, TZ, and what
 *     the caller adds (FONTCONFIG_FILE for Chromium). No secret of the exporter's reaches a tool.
 * Inside it, `/bin/sh -c 'ulimit …; "$0" "$@" …'` sets per-process limits before the tool starts: no core files, a
 * file-size cap (one file stops at it), and a CPU-time backstop a little above the tree's cap. When the tool exits
 * with a failure, the shell asks whether its directory is full (`OUT_OF_SPACE_RESERVE_BYTES` written there); if so, it prints
 * `OUT_OF_SPACE_MARKER` on stderr and exits `OUT_OF_SPACE_EXIT`, so a tool that failed BECAUSE the directory filled,
 * and exited before the watchdog looked, is named by that cap rather than by whatever error it printed.
 *
 * THE CAPS (`watchTree`): the process tree's summed CPU time, its memory and its private directory, polled from
 * /proc. CPU is user plus system time of every process in the tree (with the time of its reaped children). Memory is
 * each process's private resident pages plus the largest shared set (Chromium's processes share one binary), from
 * `statm`, which stays readable when Chromium marks a renderer undumpable, PLUS what the private directory holds:
 * tmpfs pages are memory, so the directory is counted WITHIN the memory cap (`diskBytes` < `memoryBytes`). The
 * directory is read with `statfs` through a process inside the sandbox (`/proc/<pid>/root<dir>`: its own mount
 * namespace, which this process may read because it owns the sandbox's user namespace; a process in THIS mount
 * namespace, or whose directory is the host's own device, is never read, `privateDirUsage`); a directory with less
 * than `OUT_OF_SPACE_RESERVE_BYTES` free is the `disk` cap. Over any cap, the whole tree is killed (SIGKILL; the PID
 * namespace's init dying takes the rest, and every process naming the run's directory is killed too) and the caller
 * names the cap (`SandboxLimitError`) AT ONCE: `whenTripped` rejects the moment it trips, and a caller races every
 * wait on the tool with it, because a tool's driver does not always fail the call it was making when the tool dies.
 * Before a run settles it awaits `killAndWait`: SIGKILL is only sent, and under load a killed process can still be
 * alive, holding its pipes and memory, after `kill()` returned. Per-process address
 * space limits are not used: the JVM and V8 reserve far more address space than they ever touch.
 *
 * THE MODES: `EXPORT_SANDBOX=bwrap` (the default) needs a working bubblewrap: `sandboxAvailable()` runs a probe once
 * per process, and a tool that cannot be sandboxed is NOT run (`SandboxUnavailableError`). `off` runs the tool
 * directly, still under the caps and the ulimits, for a development machine without bubblewrap; production refuses
 * that flag and a failing probe at start (`exporterConfigProblems`, `exporterSandboxCheck` in src/lib/startup-checks.ts).
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { env } from '@/env';

export type SandboxMode = 'bwrap' | 'off';

export function sandboxMode(): SandboxMode {
    return env.EXPORT_SANDBOX === 'off' ? 'off' : 'bwrap';
}

export function bwrapPath(): string {
    return env.EXPORT_BWRAP_PATH ?? '/usr/bin/bwrap';
}

export interface SandboxLimits {
    /** CPU seconds, summed over the tool's whole process tree. */
    cpuSeconds: number;
    /** Resident memory of the whole tree, in bytes, the private directory's contents included. */
    memoryBytes: number;
    /** The largest file the tool may write, in bytes. */
    fileBytes: number;
    /**
     * The private directory's size, in bytes: under bubblewrap a tmpfs of this size (issue #96). Its pages are memory,
     * so it is counted within `memoryBytes` and must be smaller than it. Unsandboxed (`EXPORT_SANDBOX=off`, a
     * development machine) the directory is the host's and only `fileBytes` bounds a file.
     */
    diskBytes: number;
}

/** The limit a tool's tree went over. */
export type SandboxLimit = 'memory' | 'cpu' | 'disk';

/** What the sandbox's shell prints on stderr when the tool failed and its private directory is full. */
export const OUT_OF_SPACE_MARKER = 'inkquisitor-sandbox: the private directory is full';
/** The shell's exit code then (EX_TEMPFAIL; neither tool exits with it). */
export const OUT_OF_SPACE_EXIT = 75;
/**
 * Less free space than this in the private directory is FULL, to the watchdog and to the shell's probe alike: a large
 * write refused near the end ("no space" with a few pages left) is named by the cap, not left to a tool's own error.
 */
export const OUT_OF_SPACE_RESERVE_BYTES = 1024 * 1024;

export class SandboxUnavailableError extends Error {
    readonly code = 'SANDBOX_UNAVAILABLE';
    constructor(readonly why: string) {
        super(`The tool's sandbox is not available (${why}).`);
        this.name = 'SandboxUnavailableError';
    }
}

/** A tool's process tree went over a cap and was killed. */
export class SandboxLimitError extends Error {
    readonly code = 'SANDBOX_LIMIT';
    constructor(readonly limit: SandboxLimit) {
        super(`The tool was stopped at its ${limit} limit.`);
        this.name = 'SandboxLimitError';
    }
}

export interface SandboxSpec {
    /**
     * The run's private directory: the one writable place. The caller creates it (0700) on the host, writes the tool's
     * inputs there, and removes it; under bubblewrap the tool sees a fresh tmpfs at the same path instead.
     */
    dir: string;
    /** Files the caller wrote in `dir` for the tool, each bound read-only into the tool's directory at its own path. */
    inputs?: readonly string[];
    /** Further absolute paths the tool must read (its install directory); each bound read-only, symlink targets too. */
    readOnly: readonly string[];
    /**
     * One folder of the host's, bound for WRITING at its own path (14.2: a Blender job's folder, whose results have to be
     * there afterwards). Without it, as for the exporter's tools, nothing a tool writes ever reaches the host. A real
     * folder, never a link, and apart from `dir`. What a tool puts in it is not counted in `diskBytes`: a file in it is
     * bounded by `fileBytes` alone, and the caller looks at everything in it as at a stranger's.
     */
    writable?: string;
    /** Environment beside PATH, HOME, TMPDIR, LANG and TZ. */
    env?: Readonly<Record<string, string>>;
    limits: SandboxLimits;
}

/** The host directories every tool reads (absent ones skipped; a symlink, as on a merged-/usr system, recreated). */
const SYSTEM_DIRS = ['/usr', '/bin', '/sbin', '/lib', '/lib32', '/lib64', '/libx32'];
/** The dynamic loaders' caches and search paths (glibc, musl), the one part of /etc a tool sees. */
const LOADER_FILES = ['/etc/ld.so.cache', '/etc/ld.so.conf', '/etc/ld-musl-x86_64.path', '/etc/ld-musl-aarch64.path'];

function exists(p: string): fs.Stats | null {
    try {
        return fs.lstatSync(p);
    } catch {
        return null;
    }
}

function under(p: string, root: string): boolean {
    return p === root || p.startsWith(root.endsWith('/') ? root : `${root}/`);
}

/**
 * Where the symlinks under `root` point outside it (a JDK's `conf` and `lib/security/cacerts` on Debian point into
 * /etc), so they can be bound read-only too. Walks at most `limit` entries; a dangling link is skipped.
 */
export function symlinkTargetsOutside(root: string, limit = 20_000): string[] {
    const out = new Set<string>();
    const stack = [root];
    let seen = 0;
    while (stack.length > 0 && seen < limit) {
        const dir = stack.pop()!;
        let entries: fs.Dirent[];
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
            continue;
        }
        for (const e of entries) {
            if (++seen > limit) break;
            const full = path.join(dir, e.name);
            if (e.isDirectory()) stack.push(full);
            else if (e.isSymbolicLink()) {
                let target: string;
                try {
                    target = fs.realpathSync(full);
                } catch {
                    continue;
                }
                if (!under(target, root) && !SYSTEM_DIRS.some((d) => under(target, d))) out.add(fs.statSync(target).isDirectory() ? target : path.dirname(target));
            }
        }
    }
    return [...out].sort();
}

/**
 * The read-only paths a tool at `executable` needs beside the system's: its real install directory (`root` of the
 * binary's real path: its directory for Chromium, the JDK's home for Java) and the targets of the links in it.
 */
export function toolPaths(executable: string, root: (real: string) => string = path.dirname): string[] {
    const home = root(fs.realpathSync(executable));
    const all = [...new Set<string>([home, ...symlinkTargetsOutside(home)])].sort();
    // A directory already bound covers everything under it.
    return all.filter((p) => !all.some((q) => q !== p && under(p, q)));
}

function real(p: string): string {
    try {
        return fs.realpathSync(p);
    } catch {
        return path.resolve(p);
    }
}

/**
 * Refuse a read-only path that would show a tool the app: the root, or any directory holding the app's working
 * directory (its code, its env files). A tool's own directory is never one of those; a misplaced EPUBCHECK_JAR or a
 * link in an install directory can be.
 */
export function assertBindable(p: string, cwd: string = process.cwd()): void {
    const target = real(p);
    const app = real(cwd);
    if (!path.isAbsolute(p) || target === '/' || under(app, target)) throw new SandboxUnavailableError('READ_ONLY_PATH_REFUSED');
}

/** Refuse an input that is not a file directly in the run's directory (an input is never a way to bind more). */
export function assertInput(input: string, dir: string): void {
    if (!path.isAbsolute(input) || path.dirname(input) !== dir || path.basename(input).startsWith('.') || !exists(input)?.isFile()) throw new SandboxUnavailableError('INPUT_REFUSED');
}

/**
 * Refuse limits whose directory would not fit in the memory cap it is counted in, or could not hold the shell's probe
 * (the directory and the largest file must each take `OUT_OF_SPACE_RESERVE_BYTES`, or every failure reads as full).
 */
export function assertDiskWithinMemory(limits: SandboxLimits): void {
    const ok = Number.isSafeInteger(limits.diskBytes) && limits.diskBytes >= 2 * OUT_OF_SPACE_RESERVE_BYTES && limits.diskBytes < limits.memoryBytes && limits.fileBytes > OUT_OF_SPACE_RESERVE_BYTES;
    if (!ok) throw new SandboxUnavailableError('DISK_LIMIT_REFUSED');
}

/**
 * Refuse a folder that is not the one it says: a link, or a way through one, would open another place for writing; and one
 * that holds the private directory, or lies in it, would be hidden by it or hide it.
 */
export function assertWritable(folder: string, dir: string): void {
    if (!path.isAbsolute(folder) || !exists(folder)?.isDirectory() || real(folder) !== folder || under(folder, dir) || under(dir, folder)) throw new SandboxUnavailableError('WRITABLE_PATH_REFUSED');
    assertBindable(folder);
}

/** bubblewrap's arguments for a run (everything before `--`). */
export function bwrapArgs(spec: SandboxSpec): string[] {
    assertDiskWithinMemory(spec.limits);
    const args = ['--unshare-all', '--die-with-parent', '--new-session', '--cap-drop', 'ALL'];
    for (const dir of SYSTEM_DIRS) {
        const st = exists(dir);
        if (!st) continue;
        if (st.isSymbolicLink()) args.push('--symlink', fs.readlinkSync(dir), dir);
        else args.push('--ro-bind', dir, dir);
    }
    for (const file of LOADER_FILES) if (exists(file)) args.push('--ro-bind', file, file);
    for (const p of spec.readOnly) {
        assertBindable(p);
        if (SYSTEM_DIRS.some((d) => under(p, d) && exists(d)?.isDirectory())) continue;
        args.push('--ro-bind', p, p);
    }
    args.push('--proc', '/proc', '--dev', '/dev', '--remount-ro', '/dev');
    // The one writable place: a tmpfs of its own size (never the host's directory), then the inputs, read-only.
    args.push('--perms', '0700', '--size', String(spec.limits.diskBytes), '--tmpfs', spec.dir);
    for (const input of spec.inputs ?? []) {
        assertInput(input, spec.dir);
        args.push('--ro-bind', input, input);
    }
    if (spec.writable !== undefined) {
        assertWritable(spec.writable, spec.dir);
        args.push('--bind', spec.writable, spec.writable);
    }
    args.push('--remount-ro', '/');
    args.push('--clearenv');
    for (const [k, v] of Object.entries(toolEnv(spec))) args.push('--setenv', k, v);
    args.push('--chdir', spec.dir);
    return args;
}

/** The tool's whole environment (the same in both modes). */
export function toolEnv(spec: Pick<SandboxSpec, 'dir' | 'env'>): Record<string, string> {
    return { PATH: '/usr/bin:/bin', HOME: spec.dir, TMPDIR: spec.dir, LANG: 'C.UTF-8', TZ: 'UTC', ...(spec.env ?? {}) };
}

/**
 * The shell that sets the per-process limits, then runs the tool (`$0` is the tool, `$@` its arguments) and passes on
 * its exit code; when that is a failure and `OUT_OF_SPACE_RESERVE_BYTES` cannot be written in the private directory, it names the full
 * directory instead (`OUT_OF_SPACE_MARKER`, `OUT_OF_SPACE_EXIT`). It reads no argument but the tool's own.
 */
export function ulimitPrefix(limits: SandboxLimits): string[] {
    const cpuBackstop = Math.ceil(limits.cpuSeconds) + 5;
    const fileBlocks = Math.max(1, Math.floor(limits.fileBytes / 512));
    const probe = `head -c ${OUT_OF_SPACE_RESERVE_BYTES} /dev/zero > "$TMPDIR/.inkquisitor-space-probe" 2>/dev/null`;
    const full = `if [ "$s" -ne 0 ] && ! ${probe}; then echo '${OUT_OF_SPACE_MARKER}' >&2; exit ${OUT_OF_SPACE_EXIT}; fi`;
    return ['/bin/sh', '-c', `ulimit -c 0; ulimit -t ${cpuBackstop}; ulimit -f ${fileBlocks}; "$0" "$@"; s=$?; ${full}; exit "$s"`];
}

/**
 * The command that runs `argv` (the tool's absolute path, then its arguments) in the configured mode: bubblewrap and
 * the ulimit shell, or (`off`) the ulimit shell alone. The tool's environment is `toolEnv` either way: under
 * bubblewrap it is set inside (`--clearenv`), and for `off` the caller passes it to `spawn`.
 */
export function sandboxedCommand(spec: SandboxSpec, argv: readonly string[], mode: SandboxMode = sandboxMode()): { file: string; args: string[] } {
    const inner = [...ulimitPrefix(spec.limits), ...argv];
    if (mode === 'off') return { file: inner[0], args: inner.slice(1) };
    return { file: bwrapPath(), args: [...bwrapArgs(spec), '--', ...inner] };
}

type Probe = { ok: true } | { ok: false; why: string };
let probe: Probe | null = null;

/**
 * Whether bubblewrap runs here with this policy: a shell started in a sandbox of the same shape, which must find its
 * private directory writable, no /etc/passwd, /dev read-only and no capability (a container without unprivileged
 * user namespaces fails it, and so does a bubblewrap that ignores `--cap-drop`). Asked
 * once per process by `sandboxAvailable`, and at the exporter's start (`enforceExporterConfig`).
 */
export function probeBwrap(bwrap: string = bwrapPath()): Probe {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inkquisitor-sandbox-probe-'));
    try {
        const spec: SandboxSpec = { dir, readOnly: [], limits: { cpuSeconds: 5, memoryBytes: 64 * 1024 * 1024, fileBytes: 4 * 1024 * 1024, diskBytes: 4 * 1024 * 1024 } };
        // The private directory writable, no /etc/passwd, /dev read-only, and no capability left (CapEff all zero).
        const policy = 'test -w "$HOME" && ! test -e /etc/passwd && ! test -w /dev && grep -Eq "^CapEff:[[:space:]]+0+$" /proc/self/status && exit 0; exit 7';
        const cmd = sandboxedCommand(spec, ['/bin/sh', '-c', policy], 'bwrap');
        const r = spawnSync(bwrap, cmd.args, { stdio: ['ignore', 'ignore', 'pipe'], timeout: 15_000, env: {} as unknown as NodeJS.ProcessEnv });
        if (r.error) return { ok: false, why: (r.error as NodeJS.ErrnoException).code === 'ENOENT' ? 'BWRAP_NOT_FOUND' : 'BWRAP_FAILED_TO_RUN' };
        if (r.status === 7) return { ok: false, why: 'POLICY_NOT_HELD' };
        if (r.status !== 0) return { ok: false, why: 'BWRAP_REFUSED' };
        return { ok: true };
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

/** Whether a tool can be run in this mode: always in `off`; under bubblewrap, by the probe (asked once per process). */
export function sandboxAvailable(mode: SandboxMode = sandboxMode()): Probe {
    if (mode === 'off') return { ok: true };
    probe ??= probeBwrap();
    return probe;
}

/** Tests only: forget the probe's verdict. */
export function resetSandboxProbe(): void {
    probe = null;
}

/** Refuse to run a tool unsandboxed unless the operator said so (`EXPORT_SANDBOX=off`). */
export function assertSandboxAvailable(mode: SandboxMode = sandboxMode()): void {
    const p = sandboxAvailable(mode);
    if (!p.ok) throw new SandboxUnavailableError(p.why);
}

// ─── The watchdog ─────────────────────────────────────────────────

/** Linux's USER_HZ: /proc reports CPU time in these ticks on every architecture Node runs on. */
const CLOCK_TICKS = 100;
const PAGE_SIZE = 4096;
export const WATCH_INTERVAL_MS = 100;

interface ProcInfo {
    pid: number;
    ppid: number;
    cpuTicks: number;
}

function readStat(pid: number): ProcInfo | null {
    let raw: string;
    try {
        raw = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    } catch {
        return null;
    }
    // The command name is in parentheses and may hold spaces or parentheses: fields resume after the LAST ')'.
    const rest = raw.slice(raw.lastIndexOf(')') + 2).split(' ');
    // rest[0] is field 3 (state): ppid is field 4, utime 14, stime 15, cutime 16, cstime 17.
    const ppid = Number(rest[1]);
    const cpu = Number(rest[11]) + Number(rest[12]) + Number(rest[13]) + Number(rest[14]);
    return Number.isFinite(ppid) && Number.isFinite(cpu) ? { pid, ppid, cpuTicks: cpu } : null;
}

function readMemory(pid: number): { privateBytes: number; sharedBytes: number } | null {
    try {
        const [, resident, shared] = fs.readFileSync(`/proc/${pid}/statm`, 'utf8').trim().split(/\s+/).map(Number);
        return { privateBytes: Math.max(0, resident - shared) * PAGE_SIZE, sharedBytes: shared * PAGE_SIZE };
    } catch {
        return null;
    }
}

function cmdlineHas(pid: number, marker: string): boolean {
    try {
        return fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(marker);
    } catch {
        return false;
    }
}

/** Every process on the host (pid → its parent and CPU time). */
function snapshot(): Map<number, ProcInfo> {
    const all = new Map<number, ProcInfo>();
    for (const name of fs.readdirSync('/proc')) {
        if (!/^\d+$/.test(name)) continue;
        const info = readStat(Number(name));
        if (info) all.set(info.pid, info);
    }
    return all;
}

function descendants(all: Map<number, ProcInfo>, root: number): number[] {
    const children = new Map<number, number[]>();
    for (const p of all.values()) {
        const list = children.get(p.ppid) ?? [];
        list.push(p.pid);
        children.set(p.ppid, list);
    }
    const out: number[] = [];
    const stack = [root];
    while (stack.length > 0) {
        const pid = stack.pop()!;
        if (!all.has(pid)) continue;
        out.push(pid);
        stack.push(...(children.get(pid) ?? []));
    }
    return out;
}

export interface TreeUsage {
    cpuSeconds: number;
    /** The processes' memory, the private directory's contents included when it was read. */
    memoryBytes: number;
    processes: number;
    /** The private directory as the sandbox sees it, or null when no process inside could be read (or none was asked). */
    disk: { usedBytes: number; freeBytes: number } | null;
}

/** statfs's magic number for a tmpfs. */
const TMPFS_MAGIC = 0x01021994;

/** What identifies the private directory as THIS process sees it: its mount namespace and the directory's device. */
export interface HostView {
    mountNamespace: string | null;
    dev: number | null;
}

/** This process's view of `dir` (the host's directory the caller created). */
export function hostView(dir: string): HostView {
    let mountNamespace: string | null = null;
    let dev: number | null = null;
    try {
        mountNamespace = fs.readlinkSync('/proc/self/ns/mnt');
    } catch {
        // Unreadable: the device comparison below still holds.
    }
    try {
        dev = fs.statSync(dir).dev;
    } catch {
        // The directory is gone: nothing a tool sees can be compared with it, and nothing is read.
    }
    return { mountNamespace, dev };
}

/**
 * The private directory's usage as one process of the tree sees it: `statfs` of `/proc/<pid>/root<dir>`, which is the
 * sandbox's own tmpfs for a process inside it and the host's directory for one outside (bubblewrap's first process).
 * It is taken for the sandbox's ONLY when the process is in another mount namespace than this one, the directory
 * there is another device than the host's directory, and it is a tmpfs of exactly the asked size (rounded up to its
 * block). The size alone is not enough: the exporter's own /tmp is a tmpfs too, and production sizes it at 256 MiB,
 * which is EPUBCheck's directory size exactly (issue #96 review), so a process outside the sandbox — bubblewrap's
 * first one, listed first in the tree — would otherwise be read and the real directory never counted.
 */
export function privateDirUsage(pid: number, dir: string, diskBytes: number, host: HostView = hostView(dir)): { usedBytes: number; freeBytes: number } | null {
    if (host.dev === null) return null;
    let st: fs.StatsFs;
    try {
        const ns = fs.readlinkSync(`/proc/${pid}/ns/mnt`);
        if (host.mountNamespace !== null && ns === host.mountNamespace) return null;
        if (fs.statSync(`/proc/${pid}/root${dir}`).dev === host.dev) return null;
        st = fs.statfsSync(`/proc/${pid}/root${dir}`);
    } catch {
        return null;
    }
    const bsize = Number(st.bsize);
    const total = Number(st.blocks) * bsize;
    if (Number(st.type) !== TMPFS_MAGIC || bsize <= 0 || total < diskBytes || total >= diskBytes + bsize) return null;
    return { usedBytes: (Number(st.blocks) - Number(st.bfree)) * bsize, freeBytes: Number(st.bavail) * bsize };
}

/** The tree's usage now (exported for the tests); `disk` names the private directory to read, and a pid known to see it. */
export function treeUsage(root: number, disk?: { dir: string; bytes: number; seenBy?: { pid: number | null }; host?: HostView }): TreeUsage {
    const all = snapshot();
    const pids = descendants(all, root);
    let cpu = 0;
    let priv = 0;
    let shared = 0;
    for (const pid of pids) {
        cpu += all.get(pid)!.cpuTicks;
        const m = readMemory(pid);
        if (m) {
            priv += m.privateBytes;
            shared = Math.max(shared, m.sharedBytes);
        }
    }
    let dirUsage: TreeUsage['disk'] = null;
    if (disk) {
        // The pid that answered last time first (it is inside, and statfs is cheap), then the rest of the tree.
        const known = disk.seenBy?.pid;
        const host = disk.host ?? hostView(disk.dir);
        for (const pid of known !== null && known !== undefined && pids.includes(known) ? [known, ...pids] : pids) {
            dirUsage = privateDirUsage(pid, disk.dir, disk.bytes, host);
            if (dirUsage) {
                if (disk.seenBy) disk.seenBy.pid = pid;
                break;
            }
        }
    }
    return { cpuSeconds: cpu / CLOCK_TICKS, memoryBytes: priv + shared + (dirUsage?.usedBytes ?? 0), processes: pids.length, disk: dirUsage };
}

export interface TreeWatch {
    /** The cap the tree went over (it has been killed), or null. */
    readonly tripped: SandboxLimit | null;
    /** The highest usage seen. */
    readonly peak: { cpuSeconds: number; memoryBytes: number };
    /**
     * Rejects, with the cap's `SandboxLimitError`, the moment the tree goes over a cap (and never settles otherwise).
     * Race every wait on the tool with it: a tool killed mid-call does not always fail the call it was answering.
     */
    readonly whenTripped: Promise<never>;
    /** Stop watching (does not kill). */
    stop(): void;
    /** Kill the tree now. */
    kill(): void;
    /** Kill the tree and wait until it is gone (`killTreeAndWait`). */
    killAndWait(waitMs?: number): Promise<boolean>;
}

/** Every process on the host whose command line names `marker` (a run's private directory), this one left out. */
function processesNaming(marker: string): number[] {
    const out: number[] = [];
    for (const name of fs.readdirSync('/proc')) {
        if (/^\d+$/.test(name) && Number(name) !== process.pid && cmdlineHas(Number(name), marker)) out.push(Number(name));
    }
    return out;
}

/** How many times a kill looks again for what is left of a tree (a process forked while the last pass read /proc). */
export const KILL_PASSES = 5;

/**
 * Kill a tree: the root and its descendants and, when the run's private directory is known, every process whose
 * command line names it. The second half is not redundant: bubblewrap's sandbox process (a clone of bubblewrap, so
 * its command line names the directory) asks to die with its parent only once its setup is done, and a kill that
 * lands before that leaves it, and the tool it goes on to start, alive outside the tree, holding the tool's stdout
 * and stderr. Repeated until nothing is found, at most `KILL_PASSES` times.
 */
export function killTree(root: number | null, marker?: string): void {
    for (let pass = 0; pass < KILL_PASSES; pass++) {
        let pids: number[] = [];
        try {
            pids = root === null ? [] : descendants(snapshot(), root);
            if (marker) pids.push(...processesNaming(marker));
        } catch {
            pids = root === null ? [] : [root];
        }
        // A root absent from /proc is gone (and its pid free for reuse): nothing is sent to it.
        if (pids.length === 0) return;
        for (const pid of new Set(pids)) {
            try {
                process.kill(pid, 'SIGKILL');
            } catch {
                // Already gone.
            }
        }
    }
}

/** How long a run waits for its killed tree to be gone before it gives up waiting (and logs nothing: the pids are ids). */
export const KILL_WAIT_MS = 5_000;

function liveTree(root: number | null, marker?: string): number[] {
    let pids: number[] = [];
    try {
        pids = root === null ? [] : descendants(snapshot(), root);
        if (marker) pids.push(...processesNaming(marker));
    } catch {
        return [];
    }
    // A zombie has exited (its memory and its files are released); its parent reaps it.
    return [...new Set(pids)].filter((pid) => {
        try {
            const raw = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
            return raw.slice(raw.lastIndexOf(')') + 2, raw.lastIndexOf(')') + 3) !== 'Z';
        } catch {
            return false;
        }
    });
}

/**
 * Kill a tree and WAIT until nothing of it is alive, killing again what a pass finds (a process forked while the last
 * pass read /proc, one a busy host had not yet ended), at most `waitMs`. SIGKILL is only sent: under load a killed
 * process can still be in /proc, holding its pipes and its memory, well after `kill()` returned. A run awaits this
 * before it settles, so the next run never starts beside the remains of the last. Resolves `true` when the tree is gone.
 */
export async function killTreeAndWait(root: number | null, marker?: string, waitMs: number = KILL_WAIT_MS): Promise<boolean> {
    const until = Date.now() + waitMs;
    for (;;) {
        killTree(root, marker);
        if (liveTree(root, marker).length === 0) return true;
        if (Date.now() >= until) return false;
        await new Promise((resolve) => setTimeout(resolve, 25));
    }
}

/**
 * Watch a process tree against `limits`. The root is a pid (a process this one spawned) or, for a tool another
 * library spawns (playwright starts Chromium), a marker found in its command line — the run's private directory —
 * among this process's descendants. Over a cap, the tree is killed and `onTrip` is called once.
 */
export function watchTree(root: number | { marker: string }, limits: SandboxLimits, onTrip?: (limit: SandboxLimit) => void, opts: { marker?: string; disk?: { dir: string } } = {}): TreeWatch {
    const marker = typeof root === 'number' ? opts.marker : root.marker;
    let rejectTripped: (err: SandboxLimitError) => void = () => undefined;
    const whenTripped = new Promise<never>((_, reject) => {
        rejectTripped = reject;
    });
    whenTripped.catch(() => undefined);
    let rootPid: number | null = typeof root === 'number' ? root : null;
    let tripped: SandboxLimit | null = null;
    const peak = { cpuSeconds: 0, memoryBytes: 0 };
    // The host's view of the directory is read once, while the caller's directory certainly exists.
    const disk = opts.disk ? { dir: opts.disk.dir, bytes: limits.diskBytes, seenBy: { pid: null as number | null }, host: hostView(opts.disk.dir) } : undefined;
    const find = (): number | null => {
        if (typeof root === 'number') return root;
        const all = snapshot();
        // The topmost descendant of this process whose command line names the marker.
        for (const pid of descendants(all, process.pid)) {
            if (pid === process.pid || !cmdlineHas(pid, root.marker)) continue;
            const parent = all.get(pid)!.ppid;
            if (parent === process.pid || !cmdlineHas(parent, root.marker)) return pid;
        }
        return null;
    };
    const tick = () => {
        if (tripped) return;
        if (rootPid === null) rootPid = find();
        if (rootPid === null) return;
        const u = treeUsage(rootPid, disk);
        peak.cpuSeconds = Math.max(peak.cpuSeconds, u.cpuSeconds);
        peak.memoryBytes = Math.max(peak.memoryBytes, u.memoryBytes);
        // A full directory first: filling it also adds to the memory it is counted in, and the cause is the disk.
        const over: SandboxLimit | null = u.disk && u.disk.freeBytes < OUT_OF_SPACE_RESERVE_BYTES ? 'disk' : u.memoryBytes > limits.memoryBytes ? 'memory' : u.cpuSeconds > limits.cpuSeconds ? 'cpu' : null;
        if (over) {
            tripped = over;
            clearInterval(timer);
            killTree(rootPid, marker);
            onTrip?.(over);
            rejectTripped(new SandboxLimitError(over));
        }
    };
    const timer = setInterval(tick, WATCH_INTERVAL_MS);
    timer.unref?.();
    return {
        get tripped() {
            return tripped;
        },
        peak,
        whenTripped,
        stop: () => clearInterval(timer),
        kill: () => {
            if (rootPid === null) rootPid = find();
            killTree(rootPid, marker);
        },
        killAndWait: (waitMs?: number) => {
            if (rootPid === null) rootPid = find();
            return killTreeAndWait(rootPid, marker, waitMs);
        },
    };
}
