/**
 * OUR OWN CORNER OF THE AUTHOR'S PROJECT (Phase 13.2, D77): `<GameProject>/.inkquisitor/`. The tool host alone looks at
 * a linked folder and writes here.
 *
 *   project.json   `formatVersion`, `projectFileId`, `bookId`: a number and two ids of ours. A bridge finds its project
 *                  by it, and the host tells a moved folder from a strange one
 *   .gitignore     `local/`
 *   local/         plans and lists of ours, never committed and never part of a tool's state
 *
 * THOSE THREE ARE ALWAYS WRITTEN, because they name nothing. What does name things waits for the author's yes, since a
 * public repository would make the names of an unreleased game public:
 *
 *   spec/ layouts/ assets/ locks/   the first yes (`filesAllowed`); 14.x and later put files there
 *   bible/                          the second (`bibleAllowed`, Q26): the bible as the Markdown bundle, a file an entry
 *
 * THE BIBLE GOES ONE WAY. It is written when the author asks, over whatever stands there, and never read back by itself.
 * A file an earlier writing left, whose entry is gone, is taken away while it is still exactly what we wrote.
 *
 * NO KEY, PORT, USER NAME OR FULL PATH is ever in a file of ours. What is READ here is untrusted: anybody can edit it.
 * Of `project.json` only the two ids are taken, and they decide nothing but "this is the folder".
 *
 * WHERE THE FOLDER REALLY LEADS is asked of the disk (`findProjectFolder`), so two spellings, or a link, of one folder
 * meet. Failures are codes; no path leaves this module. Node only.
 */
import { randomBytes } from 'node:crypto';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { sha256Of } from './command';
import { sha256Schema, type AdapterError, type Result, type Sha256 } from './contract';
import { projectPathProblem } from './path-text';
import { caseRuleOf, liesInside, makeProjectFolder, readProjectFile, removeProjectFile, writeProjectFile, type CaseRule, type WriteRule } from './paths';
import { LOCAL_FOLDER } from './plan-file';

export const PROJECT_FOLDER = '.inkquisitor';
export const PROJECT_FILE = `${PROJECT_FOLDER}/project.json`;
export const BIBLE_FOLDER = `${PROJECT_FOLDER}/bible`;
/** The folders of the first yes. */
export const NAMED_FOLDERS = ['spec', 'layouts', 'assets', 'locks'] as const;
const PROJECT_FORMAT_VERSION = 1;
const PROJECT_FILE_MAX_BYTES = 4 * 1_024;

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
/** Another member is somebody else's file, or a later version's: not ours to read. */
const projectFileSchema = z.strictObject({ formatVersion: z.literal(PROJECT_FORMAT_VERSION), projectFileId: idSchema, bookId: idSchema });
type ProjectFile = z.infer<typeof projectFileSchema>;

const newProjectFileId = (): string => randomBytes(16).toString('hex');

async function readProjectIds(root: string, caseRule: CaseRule): Promise<ProjectFile | null> {
    const read = await readProjectFile(root, PROJECT_FILE, { maxBytes: PROJECT_FILE_MAX_BYTES, caseRule });
    if (!read.ok) return null;
    try {
        return projectFileSchema.parse(JSON.parse(read.value.bytes.toString('utf8')));
    } catch {
        return null;
    }
}

// ─── Is it there, and is it ours ───────────────────────────────────

export interface LinkedFolder {
    readonly rootPath: string;
    /** The id this link knows the folder by; null: nobody has looked yet. */
    readonly projectFileId: string | null;
    readonly bookId: string;
    /** The folders of the workspace's other live links, and our own app data: none may hold this one, or lie in it. */
    readonly keepApart: readonly string[];
}

export type FolderFound =
    | { state: 'LINKED'; /** Where it really is. */ root: string; projectFileId: string; caseRule: CaseRule }
    | { state: 'MISSING' }
    /** Another folder stands where the linked one was, or it is one that must be left alone. */
    | { state: 'MOVED' };

const realFolder = async (p: string): Promise<string | null> => {
    try {
        const real = await realpath(p);
        return (await stat(real)).isDirectory() ? real : null;
    } catch {
        return null;
    }
};

export async function findProjectFolder(link: LinkedFolder): Promise<FolderFound> {
    const root = await realFolder(link.rootPath);
    if (!root) return { state: 'MISSING' };
    if (path.dirname(root) === root) return { state: 'MOVED' }; // a whole disk
    const caseRule = await caseRuleOf(root);
    for (const other of link.keepApart) {
        const at = await realFolder(other);
        if (at && (liesInside(at, root, caseRule) || liesInside(root, at, caseRule))) return { state: 'MOVED' };
    }
    const there = await readProjectIds(root, caseRule);
    if (link.projectFileId) return there?.projectFileId === link.projectFileId && there.bookId === link.bookId ? { state: 'LINKED', root, projectFileId: link.projectFileId, caseRule } : { state: 'MOVED' };
    // The first look. A folder this game was linked to before keeps its id; one another game has let go gets a new one.
    return { state: 'LINKED', root, projectFileId: there?.bookId === link.bookId ? there.projectFileId : newProjectFileId(), caseRule };
}

// ─── What we keep in it ────────────────────────────────────────────

const TEXT_MAX_BYTES = 4 * 1_024 * 1_024;
const rule = (...extensions: string[]): WriteRule => ({ extensions, maxBytes: TEXT_MAX_BYTES, text: true });

/** The hash of what is there now, null for nothing. A write over it says so, and is refused if it changes meanwhile. */
async function hashNow(root: string, file: string, caseRule: CaseRule): Promise<Result<Sha256 | null>> {
    const read = await readProjectFile(root, file, { maxBytes: TEXT_MAX_BYTES, caseRule });
    if (read.ok) return { ok: true, value: read.value.sha256 };
    return read.error.code === 'INVALID_ARGS' ? { ok: true, value: null } : read;
}
async function put(root: string, file: string, text: string, extension: string, caseRule: CaseRule): Promise<{ ok: true; changed: boolean; sha256: Sha256 } | { ok: false; error: AdapterError }> {
    const now = await hashNow(root, file, caseRule);
    if (!now.ok) return now;
    const w = await writeProjectFile(root, file, Buffer.from(text, 'utf8'), { rule: rule(extension), expected: now.value, caseRule });
    return w.ok ? { ok: true, ...w.value } : { ok: false, error: w.error };
}

/** Write what always stands there, and the folders of the first yes. The same again writes nothing. */
export async function keepProjectFolder(found: Extract<FolderFound, { state: 'LINKED' }>, o: { bookId: string; filesAllowed: boolean }): Promise<Result<null>> {
    const { root, caseRule } = found;
    const file: ProjectFile = { formatVersion: PROJECT_FORMAT_VERSION, projectFileId: found.projectFileId, bookId: o.bookId };
    const written = await put(root, PROJECT_FILE, `${JSON.stringify(file, null, 2)}\n`, '.json', caseRule);
    if (!written.ok) return written;
    // The author may have written more into it: one that is there stays as it is.
    const ignore = await writeProjectFile(root, `${PROJECT_FOLDER}/.gitignore`, Buffer.from('local/\n'), { rule: rule(''), expected: null, caseRule });
    if (!ignore.ok && ignore.error.code !== 'STATE_CHANGED') return { ok: false, error: ignore.error };
    for (const folder of [LOCAL_FOLDER, ...(o.filesAllowed ? NAMED_FOLDERS.map((n) => `${PROJECT_FOLDER}/${n}`) : [])]) {
        const made = await makeProjectFolder(root, folder, { caseRule });
        if (!made.ok) return made;
    }
    return { ok: true, value: null };
}

// ─── The bible, one way ────────────────────────────────────────────

const BIBLE_LIST = `${LOCAL_FOLDER}/bible.json`;
const BIBLE_LIST_MAX = 20_000;
const bibleListSchema = z.strictObject({ formatVersion: z.literal(1), files: z.record(z.string().max(512), sha256Schema) });

/** What an earlier writing left, by our own list. Untrusted: only a path of the bible folder is ever acted on. */
async function writtenBefore(root: string, caseRule: CaseRule): Promise<Map<string, Sha256>> {
    const read = await readProjectFile(root, BIBLE_LIST, { maxBytes: TEXT_MAX_BYTES, caseRule });
    if (!read.ok) return new Map();
    try {
        const { files } = bibleListSchema.parse(JSON.parse(read.value.bytes.toString('utf8')));
        return new Map(Object.entries(files).filter(([file]) => file.startsWith(`${BIBLE_FOLDER}/`)).slice(0, BIBLE_LIST_MAX));
    } catch {
        return new Map();
    }
}

/** An entry named like a device of Windows (`con.md`) cannot be a file there: its name gets a line under it. */
const placeOf = (file: string): string => {
    const at = `${BIBLE_FOLDER}/${file}`;
    return projectPathProblem(at) === null ? at : at.replace(/\.md$/, '_.md');
};

export interface BibleWritten {
    written: number;
    unchanged: number;
    removed: number;
}

/** Write every file of the bundle, then take away what an earlier writing left and this one does not name. */
export async function writeBible(found: Pick<Extract<FolderFound, { state: 'LINKED' }>, 'root' | 'caseRule'>, files: ReadonlyMap<string, string>, signal?: AbortSignal): Promise<Result<BibleWritten>> {
    const { root, caseRule } = found;
    const before = await writtenBefore(root, caseRule);
    const list = new Map(before);
    const keepList = () => put(root, BIBLE_LIST, `${JSON.stringify({ formatVersion: 1, files: Object.fromEntries(list) })}\n`, '.json', caseRule);
    const now = new Set<string>();
    const count: BibleWritten = { written: 0, unchanged: 0, removed: 0 };
    // The list first, so that a writing cut short is still known for what it left.
    for (const [file, text] of files) list.set(placeOf(file), sha256Of(Buffer.from(text, 'utf8')));
    const listed = await keepList();
    if (!listed.ok) return listed;
    for (const [file, text] of files) {
        signal?.throwIfAborted();
        const at = placeOf(file);
        const w = await put(root, at, text, file.slice(file.lastIndexOf('.')), caseRule);
        if (!w.ok) return w;
        now.add(at);
        if (w.changed) count.written++;
        else count.unchanged++;
    }
    for (const [at, sha256] of before) {
        if (now.has(at)) continue;
        signal?.throwIfAborted();
        const gone = await removeProjectFile(root, at, sha256, { caseRule });
        // Edited since, it is somebody's work by now. It stays, and is no longer ours.
        if (gone.ok) count.removed++;
        else if (gone.error.code !== 'STATE_CHANGED') return gone;
        list.delete(at);
    }
    const last = await keepList();
    return last.ok ? { ok: true, value: count } : last;
}
