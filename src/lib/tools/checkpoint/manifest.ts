/**
 * WHAT A PROJECT HOLDS, WRITTEN DOWN (Phase 13.3, D78): every file, link and folder outside `caches.ts`, each file with
 * its SHA-256. A checkpoint has one from before the batch and one from after it; the difference is what the batch did.
 *
 * WHEN A HASH IS USED AGAIN. Only when the disk says the same file id, size, change time and modification time as when it
 * was made, and it had been lying still then (`JUST_CHANGED_MS`). A program that sets a file's time back does not hide
 * its write: the change time is the system's own.
 *
 * WHAT STOPS IT. A name that cannot be written down, a file that cannot be read, a folder on another disk (nothing could
 * be moved back into it in one step), a file that never lies still: each is a problem with names, never a thing left
 * out silently, because the batch would then change a file nobody holds.
 *
 * WHAT IS NOT WRITTEN DOWN: the owner, access lists, extended attributes and times. A socket, a pipe or a device is
 * noted as OTHER and never opened, and so is a version-control system's own folder: that it is there, and nothing more.
 *
 * The text is one JSON value a line, so a large project never makes one huge string. Node only.
 */
import type { BigIntStats } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { sha256Schema, type Tool } from '../contract';
import type { CaseRule } from '../paths';
import { isVersionControl, treatmentOf } from './caches';
import { eachOf, errorCode, hashFile, isMissing, isStoredPath, LINK_TYPES, linkText, look, modeOf, unmoved, type Disk } from './files';
import { COPY_TRIES, FILES_AT_ONCE, JUST_CHANGED_MS, PROJECT_ENTRIES_MAX } from './limits';

const storedPath = z.custom<string>(isStoredPath);
const digits = z.string().regex(/^-?\d{1,40}$/);
const mode = z.int().min(0).max(0o7777);

const fileEntry = z.strictObject({
    kind: z.literal('FILE'),
    path: storedPath,
    mode,
    size: z.int().min(0),
    sha256: sha256Schema,
    /** The disk and the number of the file on it: one file, however it is called. */
    id: z.string().max(80),
    mtime: digits,
    ctime: digits,
    /** How many names the file has. More than one is a hard link, which a rollback cannot keep. */
    names: z.int().min(0),
    /** It had only just changed when it was hashed. */
    fresh: z.boolean(),
});
const linkEntry = z.strictObject({ kind: z.literal('LINK'), path: storedPath, target: z.string(), type: z.enum(LINK_TYPES) });
const folderEntry = z.strictObject({ kind: z.literal('FOLDER'), path: storedPath, mode });
const otherEntry = z.strictObject({ kind: z.literal('OTHER'), path: storedPath });
export const entrySchema = z.discriminatedUnion('kind', [fileEntry, linkEntry, folderEntry, otherEntry]);
export const movableSchema = z.discriminatedUnion('kind', [fileEntry, linkEntry]);

export type FileEntry = z.infer<typeof fileEntry>;
export type LinkEntry = z.infer<typeof linkEntry>;
export type FolderEntry = z.infer<typeof folderEntry>;
/** A thing with bytes or a text of its own: what a rollback moves. */
export type Movable = FileEntry | LinkEntry;
export type Entry = z.infer<typeof entrySchema>;
export type Manifest = ReadonlyMap<string, Entry>;

/** Whether two entries hold the same: what a rollback has to bring back, and what tells a change. */
export function sameEntry(a: Entry | undefined, b: Entry | undefined): boolean {
    if (!a || !b) return a === b;
    if (a.kind === 'FILE' && b.kind === 'FILE') return a.sha256 === b.sha256 && a.size === b.size && a.mode === b.mode;
    if (a.kind === 'LINK' && b.kind === 'LINK') return a.target === b.target;
    if (a.kind === 'FOLDER' && b.kind === 'FOLDER') return a.mode === b.mode;
    return a.kind === b.kind;
}

const inOrder = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Every path that is not the same in both. */
export function changedPaths(before: Manifest, after: Manifest): string[] {
    const changed = [...before.keys()].filter((p) => !sameEntry(before.get(p), after.get(p)));
    for (const p of after.keys()) if (!before.has(p)) changed.push(p);
    return changed.sort(inOrder);
}

export const MANIFEST_PROBLEMS = ['PROJECT_MISSING', 'UNREADABLE', 'NAME_NOT_TEXT', 'OTHER_DISK', 'MOVING', 'TOO_MANY_FILES', 'ABORTED'] as const;
export type ManifestProblem = (typeof MANIFEST_PROBLEMS)[number];
export type ManifestResult<T> = { ok: true; value: T } | { ok: false; why: ManifestProblem; files: string[] };

interface Ground {
    /** The project's real folder. */
    root: string;
    tool: Tool;
    caseRule: CaseRule;
    disk: Disk;
    signal?: AbortSignal;
}

/** The folder of our own in a project. Its files are recorded like any other; that it is there is no change of a batch's. */
const OURS = '.inkquisitor';

/** `closed`: noted, and nothing in it is asked for. */
type Seen = { path: string; absolute: string; stat: BigIntStats; closed?: true };

/** Walks the project and says what is there, without opening a file. */
async function walk(g: Ground): Promise<ManifestResult<Seen[]>> {
    const top = await stat(g.root, { bigint: true }).catch(() => null);
    if (!top?.isDirectory()) return { ok: false, why: 'PROJECT_MISSING', files: [] };
    const seen: Seen[] = [];
    const bad: Record<'UNREADABLE' | 'NAME_NOT_TEXT' | 'OTHER_DISK', string[]> = { UNREADABLE: [], NAME_NOT_TEXT: [], OTHER_DISK: [] };
    const folders: { path: string; absolute: string; pass: boolean }[] = [{ path: '', absolute: g.root, pass: false }];
    for (let folder = folders.pop(); folder; folder = folders.pop()) {
        if (g.signal?.aborted) return { ok: false, why: 'ABORTED', files: [] };
        let names: Buffer[];
        try {
            names = await readdir(folder.absolute, { encoding: 'buffer' });
        } catch (err) {
            if (folder.path !== '' && isMissing(err)) continue; // it went while we looked: the last look tells
            bad.UNREADABLE.push(folder.path || '.');
            continue;
        }
        for (const raw of names) {
            const name = raw.toString('utf8');
            const at = folder.path === '' ? name : `${folder.path}/${name}`;
            if (!Buffer.from(name).equals(raw) || !isStoredPath(at)) {
                bad.NAME_NOT_TEXT.push(at);
                continue;
            }
            const absolute = path.join(folder.absolute, name);
            const there = await look(absolute).catch(() => 'UNREADABLE' as const);
            if (there === 'UNREADABLE') bad.UNREADABLE.push(at);
            if (there === 'UNREADABLE' || !there) continue;
            const isFolder = there.isDirectory();
            const as = treatmentOf(g.tool, at, isFolder, g.caseRule);
            if (as === 'SKIP' && isVersionControl(at, g.caseRule)) seen.push({ path: at, absolute, stat: there, closed: true });
            if (as === 'SKIP' || (folder.pass && !isFolder)) continue;
            if (isFolder) {
                // files are not asked: a layered disk may name another number for them
                if (there.dev !== top.dev) {
                    bad.OTHER_DISK.push(at);
                    continue;
                }
                folders.push({ path: at, absolute, pass: as === 'PASS' });
                if (as === 'PASS' || at === OURS) continue;
            }
            seen.push({ path: at, absolute, stat: there });
            if (seen.length > PROJECT_ENTRIES_MAX) return { ok: false, why: 'TOO_MANY_FILES', files: [] };
        }
    }
    for (const why of ['NAME_NOT_TEXT', 'OTHER_DISK', 'UNREADABLE'] as const) if (bad[why].length > 0) return { ok: false, why, files: bad[why].sort(inOrder) };
    return { ok: true, value: seen };
}

/** How many files the project has and what they weigh, without reading one: the figure the author is asked about. */
export async function measureProject(g: Ground): Promise<ManifestResult<{ files: number; bytes: number }>> {
    const walked = await walk(g);
    if (!walked.ok) return walked;
    const files = walked.value.filter((s) => s.stat.isFile() && !s.closed);
    return { ok: true, value: { files: files.length, bytes: files.reduce((n, s) => n + Number(s.stat.size), 0) } };
}

const idOf = (s: BigIntStats): string => `${s.dev}:${s.ino}`;

/** The file as the disk now shows it, hashed. MOVING when it did not lie still in any of the tries. */
export async function readFileEntry(absolute: string, relative: string, disk: Disk, signal?: AbortSignal): Promise<FileEntry | 'MOVING'> {
    for (let i = 0; i < COPY_TRIES; i++) {
        const before = await look(absolute);
        const started = disk.now().getTime();
        const { sha256, after } = await hashFile(absolute, signal);
        if (!before || !unmoved(before, after)) continue;
        const newest = Math.max(Number(after.mtimeMs), Number(after.ctimeMs));
        return {
            kind: 'FILE',
            path: relative,
            mode: modeOf(after),
            size: Number(after.size),
            sha256,
            id: idOf(after),
            mtime: String(after.mtimeNs),
            ctime: String(after.ctimeNs),
            names: Number(after.nlink),
            fresh: newest > started - JUST_CHANGED_MS,
        };
    }
    return 'MOVING';
}

/** Whether the disk says the very file an entry was made from, untouched since. */
export const isUntouched = (e: Entry | undefined, s: BigIntStats): e is FileEntry =>
    e?.kind === 'FILE' && !e.fresh && s.isFile() && Number(s.ino) !== 0 && e.id === idOf(s) && e.size === Number(s.size) && e.mtime === String(s.mtimeNs) && e.ctime === String(s.ctimeNs);

async function readLinkEntry(absolute: string, relative: string): Promise<LinkEntry | null> {
    const target = await linkText(absolute);
    if (target === null) return null;
    let type: LinkEntry['type'] = 'file';
    if (process.platform === 'win32' && (await stat(absolute).then((s) => s.isDirectory(), () => false))) {
        type = path.isAbsolute(target) ? 'junction' : 'dir'; // Node does not tell the two apart; a junction needs no right to be made again
    }
    return { kind: 'LINK', path: relative, target, type };
}

/** What is at one place now, read anew. `undefined` for nothing. */
export async function readEntry(absolute: string, relative: string, disk: Disk): Promise<Entry | 'MOVING' | undefined> {
    const there = await look(absolute);
    if (!there) return undefined;
    if (there.isFile()) return readFileEntry(absolute, relative, disk);
    if (there.isSymbolicLink()) return (await readLinkEntry(absolute, relative)) ?? { kind: 'OTHER', path: relative };
    return there.isDirectory() ? { kind: 'FOLDER', path: relative, mode: modeOf(there) } : { kind: 'OTHER', path: relative };
}

/** The manifest of the project as it is now. `previous` lends its hashes. `hashed` counts the files that were read. */
export async function takeManifest(g: Ground & { previous?: Manifest | null }): Promise<ManifestResult<{ manifest: Manifest; hashed: number }>> {
    const walked = await walk(g);
    if (!walked.ok) return walked;
    const entries: Entry[] = [];
    const bad: Record<'UNREADABLE' | 'NAME_NOT_TEXT' | 'MOVING', string[]> = { UNREADABLE: [], NAME_NOT_TEXT: [], MOVING: [] };
    let hashed = 0;
    try {
        await eachOf(walked.value, FILES_AT_ONCE, async ({ path: at, absolute, stat: s, closed }) => {
            g.signal?.throwIfAborted();
            if (closed) {
                entries.push({ kind: 'OTHER', path: at });
                return;
            }
            const old = g.previous?.get(at);
            if (isUntouched(old, s)) {
                entries.push({ ...old, mode: modeOf(s), names: Number(s.nlink) });
                return;
            }
            try {
                if (s.isFile()) {
                    hashed++;
                    const read = await readFileEntry(absolute, at, g.disk, g.signal);
                    if (read === 'MOVING') bad.MOVING.push(at);
                    else entries.push(read);
                } else if (s.isSymbolicLink()) {
                    const read = await readLinkEntry(absolute, at);
                    if (read) entries.push(read);
                    else bad.NAME_NOT_TEXT.push(at);
                } else {
                    entries.push(s.isDirectory() ? { kind: 'FOLDER', path: at, mode: modeOf(s) } : { kind: 'OTHER', path: at });
                }
            } catch (err) {
                g.signal?.throwIfAborted();
                if (isMissing(err)) return; // it went while we looked: the last look tells
                bad[errorCode(err) === 'ELOOP' ? 'MOVING' : 'UNREADABLE'].push(at);
            }
        });
    } catch (err) {
        if (g.signal?.aborted) return { ok: false, why: 'ABORTED', files: [] };
        throw err;
    }
    for (const why of ['NAME_NOT_TEXT', 'UNREADABLE', 'MOVING'] as const) if (bad[why].length > 0) return { ok: false, why, files: bad[why].sort(inOrder) };
    entries.sort((a, b) => inOrder(a.path, b.path));
    return { ok: true, value: { manifest: new Map(entries.map((e) => [e.path, e])), hashed } };
}

/** The manifest as it is stored. */
export function* manifestLines(m: Manifest): Generator<string> {
    for (const e of m.values()) yield `${JSON.stringify(e)}\n`;
}

/** Reads a stored manifest, or null for one that is not whole. The caller has held its bytes against their hash. */
export function parseManifest(bytes: Buffer): Manifest | null {
    const m = new Map<string, Entry>();
    for (let from = 0; from < bytes.length; ) {
        const end = bytes.indexOf(0x0a, from);
        if (end < 0) return null;
        let line: unknown;
        try {
            line = JSON.parse(bytes.toString('utf8', from, end));
        } catch {
            return null;
        }
        const read = entrySchema.safeParse(line);
        if (!read.success || m.has(read.data.path)) return null;
        m.set(read.data.path, read.data);
        from = end + 1;
    }
    return m;
}
