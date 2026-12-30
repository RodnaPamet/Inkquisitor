/**
 * WHAT IS IN A FOLDER THE AUTHOR NAMED (Phase 14.6): a list first, and nothing copied. At most `FOLDER_FILES_MAX` files
 * (our own limit; the list says when it was cut), by name in the order of their names, folders inside it included a few
 * deep. For each: what it is by its name; whether its own reader refuses it, and why (the same readers a copy is held to:
 * `prefilterGlb`, `preReadLoose`, `packGltf`); and the hash of what would be kept, so that the caller can say which are in
 * the game already.
 *
 * A LINK IS NOT FOLLOWED, to a file or to a folder: what the author named is this folder. Each file is opened once, judged
 * and hashed through that one opening. A folder of ours or of a tool (`.git`, `.inkquisitor`, anything whose name begins
 * with a dot) is passed by. Hashing stops at `FOLDER_HASH_BYTES_MAX` in all: a file past that is listed with no hash, and
 * is then not called new or known. Node only; the tool host's.
 *
 * A FILE IS ASKED FOR AGAIN BY ITS FULL PATH, which is kept as every path the author names is kept (`toolPathForStorage`,
 * over `cleanRootPath`). That keeps no control character, no space at a path's end and no path past its bound: of such a
 * file the path that was kept would name nothing, or another file. So one whose path would not be kept as it is, is
 * listed as refused (NAME_NOT_KEPT) and is never opened; its name is cut where it is too long to list.
 *
 * THE HOST GOES ON LIVING WHILE IT READS: a list may hash some gigabytes, and the process that does it also keeps its
 * job's claim alive and hears that it is to stop. So the event loop is given a turn after every file and after every
 * `HASH_TURN_BYTES` of one, counted, never timed.
 */
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { PREFILTER_BOUNDS } from '../check-limits';
import { openedFile } from '../opened-file';
import { JSON_BYTES_MAX, prefilterGlb } from '../prefilter';
import { cleanRootPath } from '@/lib/tools/root-path';
import { truncateGraphemes } from '@/lib/text/truncate';
import { fileUnder, FOLDER_DEPTH_MAX, FOLDER_FILES_MAX, FOLDER_NAME_MAX, FOLDER_NAME_SHOWN_MAX, type FolderFile } from './errand-words';
import { packGltf, sideFileReader } from './gltf-pack';
import { intakeKindOf } from './kinds';
import { preReadLoose } from './pre-read';

export const FOLDER_HASH_BYTES_MAX = 8 * 1024 * 1024 * 1024;
const PIECE = 1024 * 1024;
export type ListedFile = Omit<FolderFile, 'heldAt' | 'match'>;

const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export const HASH_TURN_BYTES = 16 * PIECE;
const turn = (): Promise<void> => new Promise((done) => setImmediate(done));

async function hashOpened(fd: number, size: number, signal: AbortSignal): Promise<string | null> {
    const hash = createHash('sha256');
    const piece = Buffer.alloc(PIECE);
    let at = 0;
    for (let sinceTurn = 0; ; ) {
        signal.throwIfAborted();
        const n = readSync(fd, piece, 0, PIECE, at);
        if (n === 0) break;
        at += n;
        hash.update(piece.subarray(0, n));
        if ((sinceTurn += n) >= HASH_TURN_BYTES) {
            sinceTurn = 0;
            await turn();
        }
    }
    return at === size ? hash.digest('hex') : null;
}

async function judged(absolute: string, name: string, room: { bytes: number }, signal: AbortSignal): Promise<ListedFile> {
    const named = intakeKindOf(name);
    let fd: number;
    try {
        fd = openSync(absolute, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    } catch {
        return { name, bytes: 0, is: named.ok ? named.kind.is : null, refused: 'NOT_ALLOWED_TO_READ', sha256: null };
    }
    try {
        const stat = fstatSync(fd);
        const of = { name, bytes: stat.size, is: named.ok ? named.kind.is : null };
        if (!stat.isFile()) return { ...of, bytes: 0, refused: 'NOT_A_FILE', sha256: null };
        if (!named.ok) return { ...of, refused: named.reason, sha256: null };
        const { kind } = named;
        if (kind.packed) {
            if (stat.size > JSON_BYTES_MAX) return { ...of, refused: 'JSON_TOO_LARGE', sha256: null };
            const gltf = Buffer.alloc(stat.size);
            readSync(fd, gltf, 0, stat.size, 0);
            const made = await packGltf(gltf, sideFileReader(path.dirname(absolute)), PREFILTER_BOUNDS.bytes);
            if (!made.ok) return { ...of, refused: made.reason, sha256: null };
            const claims = prefilterGlb({ size: made.glb.length, read: (at, n) => made.glb.subarray(at, at + n) }, PREFILTER_BOUNDS);
            return { ...of, refused: claims.ok ? null : claims.reason, sha256: claims.ok ? createHash('sha256').update(made.glb).digest('hex') : null };
        }
        const claims = kind.format === 'glb' ? prefilterGlb(openedFile(fd), PREFILTER_BOUNDS) : preReadLoose(openedFile(fd), kind.format, PREFILTER_BOUNDS);
        if (!claims.ok) return { ...of, refused: claims.reason, sha256: null };
        if (stat.size > room.bytes) return { ...of, refused: null, sha256: null };
        room.bytes -= stat.size;
        const sha256 = await hashOpened(fd, stat.size, signal);
        return sha256 === null ? { ...of, refused: 'FILE_CHANGED', sha256 } : { ...of, refused: null, sha256 };
    } finally {
        closeSync(fd);
    }
}

/** Whether the full path of a listed file is kept as it is: the same text, but for the capital of a drive's letter. */
export function keptAsItIs(root: string, name: string): boolean {
    const full = fileUnder(root, name);
    const kept = cleanRootPath(full);
    return kept.ok && (kept.path === full || (/^[a-z]:\\/.test(full) && kept.path === full[0]!.toUpperCase() + full.slice(1)));
}

export type FolderListed = { ok: true; root: string; files: ListedFile[]; cut: boolean } | { ok: false; reason: 'FILE_MISSING' | 'NOT_A_FOLDER' | 'NOT_ALLOWED_TO_READ' };

export async function listFolder(folder: string, signal: AbortSignal): Promise<FolderListed> {
    const root = path.resolve(folder);
    const names: string[] = [];
    let cut = false;
    const walk = async (relative: string, depth: number): Promise<void> => {
        const entries = (await readdir(path.join(root, relative), { withFileTypes: true })).sort((a, b) => byName(a.name, b.name));
        for (const entry of entries) {
            signal.throwIfAborted();
            if (cut) return;
            if (entry.name.startsWith('.')) continue;
            const at = relative === '' ? entry.name : `${relative}/${entry.name}`;
            if (entry.isFile()) {
                if (names.length >= FOLDER_FILES_MAX) cut = true;
                else names.push(at);
            } else if (entry.isDirectory() && depth < FOLDER_DEPTH_MAX) await walk(at, depth + 1).catch(() => undefined);
        }
    };
    try {
        await walk('', 1);
    } catch (err) {
        signal.throwIfAborted();
        const code = (err as NodeJS.ErrnoException).code;
        return { ok: false, reason: code === 'ENOENT' ? 'FILE_MISSING' : code === 'ENOTDIR' ? 'NOT_A_FOLDER' : 'NOT_ALLOWED_TO_READ' };
    }
    const room = { bytes: FOLDER_HASH_BYTES_MAX };
    const files: ListedFile[] = [];
    for (const name of names) {
        if (!keptAsItIs(root, name)) {
            const named = intakeKindOf(name);
            // Cut between characters; and once more by length, for a name made of a few characters that are each very long.
            files.push({ name: truncateGraphemes(name, FOLDER_NAME_SHOWN_MAX).slice(0, FOLDER_NAME_MAX), bytes: 0, is: named.ok ? named.kind.is : null, refused: 'NAME_NOT_KEPT', sha256: null });
            continue;
        }
        files.push(await judged(path.join(root, ...name.split('/')), name, room, signal));
        await turn();
        signal.throwIfAborted();
    }
    return { ok: true, root, files, cut };
}

/** What a file is called as an asset would be: its name without its folder, its ending and its level, in small letters and underscores. */
export function keyLike(name: string): string {
    const base = name.slice(name.lastIndexOf('/') + 1);
    const stem = base.includes('.') ? base.slice(0, base.lastIndexOf('.')) : base;
    return stem.replace(/_LOD\d{1,2}$/i, '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}
