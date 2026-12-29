/**
 * ONE TOOL HOST, AND ONE HEAVY TOOL, AT A TIME ON THIS COMPUTER (Phase 13.2). An editor takes the graphics card and most
 * of the memory, so two at once is none at all.
 *
 * `<app data>/tool-host/lock.json` names the host that holds the place, and the program it has started, each by id and
 * start time (`ProcessMark`). Nothing else is in it: no path, no project, no key.
 *
 * WHO MAY TAKE IT. The file is made whole and given its name with a hard link, which fails when the name is taken. A
 * live host keeps it, and a second one does not start. A host that is gone is replaced; FIRST what it had started is
 * ended, if that very process, or on Linux the group it led, is still there. An editor the author opened is not in the file and is never touched.
 *
 * WHAT IT CANNOT DO. A host killed in the instant between starting a program and writing it down leaves a program
 * nobody knows. The two are one step of one turn (`launchTool`), so that is a matter of microseconds.
 */
import { randomBytes } from 'node:crypto';
import { closeSync, constants, fsyncSync, linkSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { anythingLeftOf, endTree, isAlive, markOf, type ProcessMark } from './processes';

const markSchema = z.strictObject({ pid: z.int().positive(), startedAt: z.string().min(1).max(200) });
const lockSchema = z.strictObject({ host: markSchema, child: markSchema.nullable() });
type LockFile = z.infer<typeof lockSchema>;

export class HostAlreadyRunningError extends Error {
    constructor() {
        super('Another tool host is running on this computer.');
        this.name = 'HostAlreadyRunningError';
    }
}
/** The one place is taken: a program of ours is still running. */
export class ToolSlotTakenError extends Error {
    constructor() {
        super('Another tool is running on this computer.');
        this.name = 'ToolSlotTakenError';
    }
}

const codeOf = (err: unknown): string | undefined => (err as NodeJS.ErrnoException).code;

function read(file: string): LockFile | null | 'NONE' {
    try {
        const said = lockSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
        return said.success ? said.data : null;
    } catch (err) {
        return codeOf(err) === 'ENOENT' ? 'NONE' : null;
    }
}

/** A new file beside the lock, whole and on the disk. */
function beside(file: string, content: LockFile): string {
    const at = `${file}.${randomBytes(8).toString('hex')}`;
    const handle = openSync(at, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
    try {
        writeFileSync(handle, JSON.stringify(content));
        fsyncSync(handle);
    } finally {
        closeSync(handle);
    }
    return at;
}
const forget = (file: string): void => {
    try {
        unlinkSync(file);
    } catch (err) {
        if (codeOf(err) !== 'ENOENT') throw err;
    }
};

export interface MachineLock {
    /** The program a host that is gone had left running, now ended. */
    readonly endedChild: boolean;
    /** Write down what was just started. Throws `ToolSlotTakenError` while an earlier one still runs. */
    started(child: ProcessMark): void;
    /** The program is gone. */
    ended(child: ProcessMark): void;
    /** Whether a program of ours is running. */
    busy(): boolean;
    /** Give the place back. Kept while a program of ours still runs: this host is gone in a moment, and the next one ends it. */
    release(): void;
}

const TRIES = 5;

/** Take the place, or throw `HostAlreadyRunningError`. */
export async function takeMachineLock(appData: string): Promise<MachineLock> {
    const folder = path.join(appData, 'tool-host');
    mkdirSync(folder, { recursive: true });
    const file = path.join(folder, 'lock.json');
    const me = markOf(process.pid);
    if (!me) throw new Error('this process cannot say when it started');
    const own: LockFile = { host: me, child: null };
    let endedChild = false;
    for (let i = 0; ; i++) {
        if (i === TRIES) throw new HostAlreadyRunningError();
        const mine = beside(file, own);
        try {
            linkSync(mine, file);
            break;
        } catch (err) {
            if (codeOf(err) !== 'EEXIST') throw err;
        } finally {
            forget(mine);
        }
        const held = read(file);
        if (held === 'NONE') continue;
        if (held && isAlive(held.host)) throw new HostAlreadyRunningError();
        if (held?.child && anythingLeftOf(held.child)) {
            if (!(await endTree(held.child))) throw new Error('a program an earlier tool host started cannot be ended');
            endedChild = true;
        }
        // Moved aside, and looked at again: two hosts that start together may both have read the old one, and the second
        // must not take away what the first has just put there.
        const aside = `${file}.${randomBytes(8).toString('hex')}`;
        try {
            renameSync(file, aside);
        } catch (err) {
            if (codeOf(err) === 'ENOENT') continue;
            throw err;
        }
        const moved = read(aside);
        if (moved && moved !== 'NONE' && isAlive(moved.host)) {
            try {
                linkSync(aside, file);
            } catch {
                // Somebody else has the place by now.
            }
            forget(aside);
            throw new HostAlreadyRunningError();
        }
        forget(aside);
    }

    let child: ProcessMark | null = null;
    const write = (next: ProcessMark | null): void => {
        const now = beside(file, { host: me, child: next });
        renameSync(now, file);
        child = next;
    };
    const busy = (): boolean => child !== null && anythingLeftOf(child);
    return {
        endedChild,
        busy,
        started(next) {
            if (busy()) throw new ToolSlotTakenError();
            write(next);
        },
        ended(gone) {
            if (child?.pid === gone.pid && child.startedAt === gone.startedAt) write(null);
        },
        release() {
            // A program that could not be ended stays written down, for the next host to end.
            if (busy()) return;
            const held = read(file);
            if (held && held !== 'NONE' && held.host.pid === me.pid && held.host.startedAt === me.startedAt) forget(file);
        },
    };
}
