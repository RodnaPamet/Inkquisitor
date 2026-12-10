/**
 * The live processes of THIS test process's tool runs that name `marker` (a run's private directory prefix): for the
 * check that a tree a cap killed is gone, the sandbox's own processes included.
 *
 * Scoped by ancestry, because the machine is shared: a tool another Jest worker (or another suite run on the same
 * host) is running at that moment names the same prefix and is not a leftover of this one. A process counts when its
 * parent chain reaches this process, or reaches init without passing another Jest process (an escaped process is
 * re-parented to init or a subreaper). Zombies have exited and are not counted.
 */
import * as fs from 'node:fs';

function stat(pid: number): { ppid: number; zombie: boolean } | null {
    try {
        const raw = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
        const rest = raw.slice(raw.lastIndexOf(')') + 2).split(' ');
        return { ppid: Number(rest[1]), zombie: rest[0] === 'Z' };
    } catch {
        return null;
    }
}

function cmdline(pid: number): string {
    try {
        return fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8');
    } catch {
        return '';
    }
}

function startedHere(pid: number): boolean {
    for (let p = stat(pid)?.ppid ?? null, hops = 0; p !== null && hops < 64; p = stat(p)?.ppid ?? null, hops++) {
        if (p === process.pid || p <= 1) return true;
        if (cmdline(p).includes('jest')) return false;
    }
    return true;
}

export function liveToolProcessesNaming(marker: string): number[] {
    const out: number[] = [];
    for (const name of fs.readdirSync('/proc')) {
        if (!/^\d+$/.test(name)) continue;
        const pid = Number(name);
        if (pid === process.pid || !cmdline(pid).includes(marker)) continue;
        const s = stat(pid);
        if (s && !s.zombie && startedHere(pid)) out.push(pid);
    }
    return out;
}
