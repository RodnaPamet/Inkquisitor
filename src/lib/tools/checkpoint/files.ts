/**
 * THE FILE STEPS OF THE CHECKPOINT STORE (Phase 13.3): small, each safe to be cut off after it, and none that overwrites.
 *
 * NOTHING HERE REPLACES A FILE. Node cannot swap two names in one step, and a rename onto a name that is taken throws
 * away what stood there, a save of the author's a moment ago included. So a file is first moved aside, looked at where
 * it then lies, and only then does the other one take the free name, by a hard link that fails when somebody was
 * faster (`placeFree`). A disk without hard links (exFAT) is asked and then renamed on, which leaves a very small gap.
 *
 * NO LINK IS FOLLOWED. Every folder on the way to a path is asked for by name and has to be a real folder
 * (`placeOf`), so a folder that was swapped for a link leads nowhere. As in `paths.ts`, another program of the same user
 * can still swap one between our look and the step: Node cannot open a file relative to an open folder.
 *
 * Paths here are the ones the disk gave, not `ProjectPath`s: a project may hold names no plan may name (`Icon\r` on a
 * Mac), and those are the author's work too. Node only.
 */
import { createHash } from 'node:crypto';
import { constants, type BigIntStats } from 'node:fs';
import { chmod, copyFile, link, lstat, mkdir, open, readlink, realpath, rename, statfs, symlink, unlink } from 'node:fs/promises';
import path from 'node:path';
import type { Sha256 } from '../contract';

/** What a test may put something else in place of. */
export interface Disk {
    copyFile(from: string, to: string): Promise<void>;
    rename(from: string, to: string): Promise<void>;
    freeBytes(folder: string): Promise<number>;
    now(): Date;
    /** Runs before and after each lasting step. A test ends the work here. */
    step(name: string): Promise<void>;
}

export const realDisk: Disk = {
    // A copy that shares its blocks where the disk can do that, a full one elsewhere. Never `_FORCE`, which always fails on Windows.
    copyFile: (from, to) => copyFile(from, to, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE),
    rename,
    freeBytes: async (folder) => {
        const s = await statfs(folder);
        return s.bavail * s.bsize;
    },
    now: () => new Date(),
    step: async () => undefined,
};

export const errorCode = (err: unknown): string => (err !== null && typeof err === 'object' && 'code' in err && typeof err.code === 'string' ? err.code : 'UNKNOWN');
export const isMissing = (err: unknown): boolean => ['ENOENT', 'ENOTDIR'].includes(errorCode(err));
export const isDiskFull = (err: unknown): boolean => ['ENOSPC', 'EDQUOT', 'EFBIG'].includes(errorCode(err));

/** What is at `p` itself, a link not followed, or null. */
export async function look(p: string): Promise<BigIntStats | null> {
    try {
        return await lstat(p, { bigint: true });
    } catch (err) {
        if (isMissing(err)) return null;
        throw err;
    }
}

/** Runs `work` over `items`, `FILES_AT_ONCE` at a time. The first failure stops the rest from starting, and is thrown once all have ended. */
export async function eachOf<T>(items: Iterable<T>, atOnce: number, work: (item: T) => Promise<void>): Promise<void> {
    const queue = items[Symbol.iterator]();
    let failed: { err: unknown } | null = null;
    const line = async () => {
        for (let next = queue.next(); !next.done && !failed; next = queue.next()) {
            try {
                await work(next.value);
            } catch (err) {
                failed ??= { err };
            }
        }
    };
    await Promise.all(Array.from({ length: atOnce }, line));
    if (failed) throw (failed as { err: unknown }).err;
}

const READ_BYTES = 1_024 * 1_024;
/** No link at the last part; and a pipe that took a file's name does not hold us. Both are absent on Windows. */
const CAREFULLY = (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

/** The hash of one file, with what the disk said of it once it was read. The caller holds that against its look from before. */
export async function hashFile(file: string, signal?: AbortSignal): Promise<{ sha256: Sha256; after: BigIntStats }> {
    const handle = await open(file, constants.O_RDONLY | CAREFULLY);
    try {
        const before = await handle.stat({ bigint: true });
        if (!before.isFile()) throw Object.assign(new Error('not a file'), { code: 'ENOENT' });
        const hash = createHash('sha256');
        const buffer = Buffer.allocUnsafe(Math.min(Number(before.size) + 1, READ_BYTES));
        for (;;) {
            signal?.throwIfAborted();
            const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
            if (bytesRead === 0) break;
            hash.update(buffer.subarray(0, bytesRead));
        }
        return { sha256: hash.digest('hex') as Sha256, after: await handle.stat({ bigint: true }) };
    } finally {
        await handle.close();
    }
}

/** Whether two looks saw one file in one state. The change time counts: it moves with every write, and a program cannot set it back. */
export const unmoved = (a: BigIntStats, b: BigIntStats): boolean => a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;

/** Whether two looks saw one file under two names. */
export const isOneFile = (a: BigIntStats, b: BigIntStats): boolean => a.isFile() && b.isFile() && a.dev === b.dev && a.ino === b.ino && Number(a.ino) !== 0;

/** Puts what was written to a file on the disk itself, so that it is there after the power went. */
export async function settleFile(file: string): Promise<void> {
    const handle = await open(file, 'r+');
    try {
        await handle.sync();
    } finally {
        await handle.close();
    }
}

/** The same for the names in a folder. Windows has no such call for a folder and keeps its names by itself. */
export async function settleFolder(folder: string): Promise<void> {
    if (process.platform === 'win32') return;
    const handle = await open(folder, 'r').catch((err: unknown) => {
        if (isMissing(err)) return null;
        throw err;
    });
    try {
        await handle?.sync();
    } catch (err) {
        if (!['EINVAL', 'ENOTSUP', 'EOPNOTSUPP', 'EPERM', 'EBADF'].includes(errorCode(err))) throw err; // a disk that cannot be asked
    } finally {
        await handle?.close();
    }
}

/** Writes a file of our own whole: beside its place first, then onto the name. For the store's own files alone. */
export async function writeWhole(file: string, text: string | Uint8Array): Promise<void> {
    const beside = `${file}.new`;
    const handle = await open(beside, 'w', 0o600);
    try {
        await handle.writeFile(text);
        await handle.sync();
    } finally {
        await handle.close();
    }
    await rename(beside, file);
    await settleFolder(path.dirname(file));
}

/** Whether a path the store wrote down leads anywhere but into its project. */
export function isStoredPath(p: unknown): p is string {
    if (typeof p !== 'string' || p === '' || p.includes('\0')) return false;
    if (process.platform === 'win32' && /[\\:]/.test(p)) return false;
    return p.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

export type Place = { ok: true; absolute: string } | { ok: false; why: 'NO_FOLDER' | 'NOT_A_FOLDER' };

/** Where `relative` is under the real folder `root`, when every folder on the way is there and is a real one. */
export async function placeOf(root: string, relative: string): Promise<Place> {
    const parts = relative.split('/');
    let at = root;
    for (const part of parts.slice(0, -1)) {
        at = path.join(at, part);
        const there = await look(at);
        if (!there) return { ok: false, why: 'NO_FOLDER' };
        if (!there.isDirectory()) return { ok: false, why: 'NOT_A_FOLDER' };
    }
    return { ok: true, absolute: path.join(at, parts[parts.length - 1]) };
}

/** The same, with the folders on the way made when they are not there. */
export async function placeWithFolders(root: string, relative: string): Promise<Place> {
    const parts = relative.split('/').slice(0, -1);
    let at = root;
    for (const part of parts) {
        at = path.join(at, part);
        await mkdir(at).catch((err: unknown) => {
            if (errorCode(err) !== 'EEXIST') throw err;
        });
        if (!(await look(at))?.isDirectory()) return { ok: false, why: 'NOT_A_FOLDER' };
    }
    return placeOf(root, relative);
}

/** What a link holds. `null`: its text is no UTF-8, so it cannot be written down. */
export async function linkText(file: string): Promise<string | null> {
    const raw = await readlink(file, { encoding: 'buffer' });
    const text = raw.toString('utf8');
    return Buffer.from(text).equals(raw) ? text : null;
}
export const LINK_TYPES = ['file', 'dir', 'junction'] as const;
export type LinkType = (typeof LINK_TYPES)[number];

/** Disks and rights that give no second name to a file. */
const NO_HARD_LINKS = ['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EMLINK', 'EACCES', 'UNKNOWN', 'EISDIR', 'EINVAL'];

/**
 * Gives the file or the link at `from` the free name `to`. TAKEN when something has it, which is then left alone. Cut
 * off half way both names lead to one file, and the same call again finishes it. A link is made anew with the same text,
 * because some systems follow one when they are asked for a second name. What lies at `from` is asked of the disk, never
 * of a manifest: at the last moment a program may have put something else there, and that is what has to arrive.
 */
export async function placeFree(disk: Disk, from: string, to: string, linkType: LinkType = 'file'): Promise<'PLACED' | 'TAKEN'> {
    const there = await look(to);
    const mine = await look(from);
    if (!mine) throw Object.assign(new Error('gone'), { code: 'ENOENT' });
    const target = mine.isSymbolicLink() ? await linkText(from) : null;
    if (there) {
        const same = target !== null ? there.isSymbolicLink() && (await linkText(to)) === target : isOneFile(there, mine);
        if (!same) return 'TAKEN';
    } else {
        await disk.step('before place');
        try {
            if (target !== null) await symlink(target, to, linkType);
            else if (mine.isFile()) await link(from, to);
            else throw Object.assign(new Error('no second name for this'), { code: 'ENOTSUP' });
        } catch (err) {
            if (errorCode(err) === 'EEXIST') return 'TAKEN';
            if (!NO_HARD_LINKS.includes(errorCode(err))) throw err;
            if (await look(to)) return 'TAKEN';
            await disk.rename(from, to);
            return 'PLACED';
        }
    }
    await disk.step('placed, both names');
    await unlink(from);
    return 'PLACED';
}

/** The real place of a folder that may not be there yet: its nearest folder that is, and the rest of the way. */
export async function realPlace(folder: string): Promise<string> {
    const rest: string[] = [];
    for (let at = path.resolve(folder); ; at = path.dirname(at)) {
        try {
            return path.join(await realpath(at), ...rest);
        } catch (err) {
            if (!isMissing(err) || path.dirname(at) === at) throw err;
            rest.unshift(path.basename(at));
        }
    }
}

/** The bits a person sets on a file. Windows knows one of them. */
export const modeOf = (s: BigIntStats): number => Number(s.mode) & 0o7777;
export const setMode = (file: string, mode: number): Promise<void> => chmod(file, mode);
