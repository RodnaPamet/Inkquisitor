/**
 * THE CHECKPOINT STORE (Phase 13.3, D78): a copy of the author's project, taken and checked before an approved batch
 * changes a byte of it, so that a rollback (`rollback.ts`) can put it back byte for byte. No copy, no batch: every way
 * this can go wrong ends INCOMPLETE and the batch is refused CHECKPOINT_REQUIRED.
 *
 * WHERE. One folder a checkpoint, in a folder the caller names, outside the project: `<store>/<checkpointId>/`.
 *   - `checkpoint.json`: what it is and how far it got. The state on the disk is the authority; a row only mirrors it.
 *   - `before.jsonl`, `after.jsonl`: the project before the batch, and as the batch left it (`manifest.ts`).
 *   - `copies/<2>/<sha256>`: each different content once, named by its hash. A copy is never a hard link to the
 *     author's file, and what is put back is never a link to the copy: a program that writes into its file in place
 *     would write into both.
 *   - `kept.json`: which contents were left in Git instead (`copies.ts`).
 *   - `quarantine/`: what a rollback took out of the project. Nothing is thrown away.
 *   - `rollback/`: the journal of a rollback under way (`journal.ts`).
 * The copies are NOT encrypted. They go with the folder, which the purge of a game and of a workspace deletes (13.3's
 * second part), and by `retention.ts`.
 *
 * WHY NOT A HIDDEN GIT REF. In our tests an ordinary `git lfs prune` destroyed such a ref's large files, line endings
 * were rewritten, nested repositories kept only links, ignored files were missed, and `git push --mirror` sent it to the
 * server. So this makes no commit and no object in `.git`, and works the same with no version control at all.
 *
 * WHAT IS COPIED: every file outside `caches.ts`, but those the project's version control is sure to hold
 * (`version-control-slot.ts`): a file whose very bytes are in the last commit stays in Git once that commit is pinned.
 * NEVER ONE THE PLAN WRITES: that is copied before the change. In doubt a file is copied, so the author is shown the size
 * of the WHOLE project (`measureCheckpoint`) and says yes to that; the copy is as large at most.
 *
 * WHEN IT IS WHOLE. The project is walked, copied, and walked again. Each copy is hashed as it lies in the store, and
 * READY is written only when the second walk found what the first one did and every file of it is held. A project that
 * moves under the copy is copied again, `COPY_TRIES` times in all.
 *
 * WHAT IT DOES NOT KEEP: owners, access lists, extended attributes, times, and that two names are one file (`names`).
 *
 * One thing at a time a store, held by a lock in this process: the tool host is one process (13.2). Node only. No path
 * goes to a log; a refusal names files to its caller, who shows them to the author.
 */
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, realpath, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { sha256Of } from '../command';
import { isProjectPath, sha256Schema, TOOLS, type AdapterError, type AdapterErrorCode, type ProjectPath, type Result, type Sha256, type State, type Tool } from '../contract';
import { caseRuleOf, liesInside, resolveProjectPath, type CaseRule } from '../paths';
import { isLeftOut } from './caches';
import { bringIn, copyPlace, folderOf, heldBy, linkIn, makeCopy, saveLeft } from './copies';
import { eachOf, errorCode, hashFile, isDiskFull, isMissing, isStoredPath, look, realDisk, realPlace, settleFolder, writeWhole, type Disk } from './files';
import { CHECKPOINT_SPARE_BYTES, COPY_TRIES, FILES_AT_ONCE } from './limits';
import { changedPaths, isUntouched, manifestLines, measureProject, parseManifest, takeManifest, type Entry, type FileEntry, type Manifest, type ManifestProblem } from './manifest';
import type { InGit, VersionControlKeeper, VersionControlLook } from './version-control-slot';

export { copyPlace, folderOf, heldBy };

/** One linked project and where its checkpoints are. */
export interface Project {
    /** The folder that holds the checkpoints. Made when it is not there, and never inside the project. */
    storeFolder: string;
    /** The caller's id for this linked project. Several may share one folder. */
    projectKey: string;
    projectRoot: string;
    tool: Tool;
    /** What the project's version control may hold for it. Without one everything is copied. */
    versionControl?: VersionControlKeeper;
    /** For a test. */
    disk?: Partial<Disk>;
}

/** A project whose folders were found. */
export interface Ground {
    readonly projectKey: string;
    readonly tool: Tool;
    readonly root: string;
    readonly store: string;
    readonly caseRule: CaseRule;
    readonly disk: Disk;
    readonly versionControl: VersionControlKeeper | null;
}

export const CHECKPOINT_STATES = ['WRITING', 'READY', 'INCOMPLETE', 'ROLLED_BACK', 'PRUNED'] as const;
export type CheckpointState = (typeof CHECKPOINT_STATES)[number];

/** Why something was refused. The first group stops a checkpoint, the second a rollback. */
export type Why =
    | ManifestProblem
    | 'STORE_IN_PROJECT'
    | 'WRITE_REFUSED'
    | 'SIZE_NOT_CONFIRMED'
    | 'NO_SPACE'
    | 'DISK_ERROR'
    | 'ID_TAKEN'
    | 'NO_SUCH_CHECKPOINT'
    | 'NOT_READY'
    | 'BATCH_CLOSED'
    | 'EDITOR'
    | 'ROLLBACK_PENDING'
    // a rollback
    | 'CHANGED_SINCE'
    | 'IN_THE_WAY'
    | 'NOTHING_TO_DO'
    | 'COPY_DAMAGED'
    /** The old content was left in Git, and cannot be had there any more. */
    | 'GONE_FROM_GIT'
    | 'FILE_HELD'
    | 'UNFINISHED';

/** What the caller answers with: the contract's codes, and the store's own three. */
export type StoreCode = AdapterErrorCode | 'CHECKPOINT_NO_SPACE' | 'ROLLBACK_PENDING' | 'ROLLBACK_REFUSED';

export interface Refusal {
    code: StoreCode;
    why: Why;
    /** Paths inside the project, for the author's eyes alone: never a log, an audit row or a job. */
    files: readonly string[];
    space?: { neededBytes: number; freeBytes: number; disk: 'STORE' | 'PROJECT' };
    /** What the editor said, when it was the editor. */
    editor?: AdapterError;
}
export type Outcome<T> = { ok: true; value: T } | { ok: false; error: Refusal };

export const refuse = (code: StoreCode, why: Why, files: readonly string[] = [], more: Partial<Refusal> = {}): { ok: false; error: Refusal } => ({ ok: false, error: { code, why, files, ...more } });
/** For what only reads: a disk that fails is an answer too, never a throw a caller may forget to catch. */
const orRefuse = <T>(work: () => Promise<Outcome<T>>): Promise<Outcome<T>> => work().catch(() => blocked('DISK_ERROR'));
const blocked = (why: Why, files: readonly string[] = [], more: Partial<Refusal> = {}) => refuse('CHECKPOINT_REQUIRED', why, files, more);

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
const FORMAT_VERSION = 1;
const infoSchema = z.strictObject({
    formatVersion: z.literal(FORMAT_VERSION),
    id: idSchema,
    projectKey: idSchema,
    tool: z.enum(TOOLS),
    /** BATCH: before a plan runs. UNDO: before a rollback, so that it can be taken back too. */
    kind: z.enum(['BATCH', 'UNDO']),
    state: z.enum(CHECKPOINT_STATES),
    /** Which run of the program is behind it. Another one's WRITING is a leftover, and another one's batch was cut off. */
    takenBy: z.string().max(64),
    createdAt: z.iso.datetime(),
    verifiedAt: z.iso.datetime().nullable(),
    rolledBackAt: z.iso.datetime().nullable(),
    files: z.int().min(0),
    /** What the copies weigh, and the quarantine. A disk that shares blocks uses less. */
    bytes: z.int().min(0),
    beforeSha256: sha256Schema.nullable(),
    afterSha256: sha256Schema.nullable(),
    /** The second manifest was taken by another run of the program, so what the author did in between is in it. */
    afterLate: z.boolean(),
    /** What the plan said it would write. */
    declared: z.array(z.custom<string>(isStoredPath)),
    /** Why it is INCOMPLETE. */
    why: z.string().max(40).nullable(),
    /** What was left in Git: the pinned commit it is in, and the hash of the list of it. Null: everything is in `copies`. */
    kept: z
        .strictObject({
            commit: z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/),
            sha256: sha256Schema,
            /** What the batch changed was brought in: right after it, or at a later start when that was cut off. */
            sought: z.boolean(),
        })
        .nullable()
        .default(null),
});
export type CheckpointInfo = z.infer<typeof infoSchema>;

/** This run of the program. */
export const THIS_RUN = randomUUID();

const INFO = 'checkpoint.json';

/** Finds both folders and refuses a store inside the project, or a project inside the store. */
export async function openProject(p: Project): Promise<Outcome<Ground>> {
    if (!path.isAbsolute(p.storeFolder) || !path.isAbsolute(p.projectRoot) || !idSchema.safeParse(p.projectKey).success) return blocked('PROJECT_MISSING');
    const disk = { ...realDisk, ...p.disk };
    try {
        const root = await realpath(p.projectRoot).catch(() => null);
        if (!root || !(await stat(root)).isDirectory()) return blocked('PROJECT_MISSING');
        const caseRule = await caseRuleOf(root);
        const planned = await realPlace(p.storeFolder); // asked before anything is made: the wrong place is not touched
        if (liesInside(root, planned, caseRule) || liesInside(planned, root, caseRule)) return blocked('STORE_IN_PROJECT');
        await mkdir(planned, { recursive: true, mode: 0o700 });
        return { ok: true, value: { projectKey: p.projectKey, tool: p.tool, root, store: await realpath(planned), caseRule, disk, versionControl: p.versionControl ?? null } };
    } catch (err) {
        return blocked(isDiskFull(err) ? 'NO_SPACE' : 'DISK_ERROR');
    }
}

const queues = new Map<string, Promise<unknown>>();
/** One thing at a time a store. */
export async function oneAtATime<T>(g: Ground, work: () => Promise<T>): Promise<T> {
    const before = queues.get(g.store) ?? Promise.resolve();
    const mine = before.then(work, work);
    const quiet = mine.catch(() => undefined);
    queues.set(g.store, quiet);
    try {
        return await mine;
    } finally {
        if (queues.get(g.store) === quiet) queues.delete(g.store);
    }
}

export const saveInfo = (g: Ground, info: CheckpointInfo): Promise<void> => writeWhole(path.join(folderOf(g, info.id), INFO), `${JSON.stringify(info)}\n`);

/** One checkpoint of this project, or null: a folder that is not ours, or not whole, is nothing. */
export async function readInfo(g: Ground, id: string): Promise<CheckpointInfo | null> {
    if (!idSchema.safeParse(id).success) return null;
    try {
        if (!(await look(folderOf(g, id)))?.isDirectory()) return null;
        const read = infoSchema.safeParse(JSON.parse(await readFile(path.join(folderOf(g, id), INFO), 'utf8')));
        return read.success && read.data.id === id && read.data.projectKey === g.projectKey ? read.data : null;
    } catch (err) {
        if (isMissing(err) || err instanceof SyntaxError) return null;
        throw err;
    }
}

/** This project's checkpoints, newest first. */
export async function listInfos(g: Ground): Promise<CheckpointInfo[]> {
    const found = await Promise.all((await readdir(g.store)).map((id) => readInfo(g, id)));
    return found.filter((i) => i !== null).sort((a, b) => (a.createdAt === b.createdAt ? (a.id < b.id ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1));
}

export const listCheckpoints = async (p: Project): Promise<Outcome<CheckpointInfo[]>> => {
    const g = await openProject(p);
    return g.ok ? orRefuse(async () => ({ ok: true, value: await listInfos(g.value) })) : g;
};

// --- Copies ---

/** Notes what a checkpoint weighs now that something may lie in its quarantine: that room is the author's too. */
export async function noteWeight(g: Ground, info: CheckpointInfo): Promise<CheckpointInfo> {
    let bytes = 0;
    for (const part of ['copies', 'quarantine']) {
        const folder = path.join(folderOf(g, info.id), part);
        for (const inner of await readdir(folder).catch(() => [])) {
            await eachOf(await readdir(path.join(folder, inner)).catch(() => []), FILES_AT_ONCE, async (name) => {
                const there = await look(path.join(folder, inner, name));
                bytes += Number(there?.size ?? 0);
            });
        }
    }
    return { ...info, bytes };
}

export async function saveManifest(g: Ground, id: string, which: 'before' | 'after', m: Manifest): Promise<Sha256> {
    const bytes = Buffer.concat(Array.from(manifestLines(m), (line) => Buffer.from(line)));
    await writeWhole(path.join(folderOf(g, id), `${which}.jsonl`), bytes);
    return sha256Of(bytes);
}

/** A stored manifest, held against the hash the checkpoint has for it. Null: damaged, or not there. */
export async function loadManifest(g: Ground, info: CheckpointInfo, which: 'before' | 'after'): Promise<Manifest | null> {
    const wanted = which === 'before' ? info.beforeSha256 : info.afterSha256;
    if (!wanted) return null;
    try {
        const bytes = await readFile(path.join(folderOf(g, info.id), `${which}.jsonl`));
        return sha256Of(bytes) === wanted ? parseManifest(bytes) : null;
    } catch (err) {
        if (isMissing(err)) return null;
        throw err;
    }
}

const newestManifest = async (g: Ground): Promise<Manifest | null> => {
    for (const info of await listInfos(g)) {
        const m = (await loadManifest(g, info, 'after')) ?? (await loadManifest(g, info, 'before'));
        if (m) return m;
    }
    return null;
};

/** Copies one file and hashes the copy. False when the source was not the file of the manifest any more: the next round copies it again. */
async function copyIn(g: Ground, id: string, e: FileEntry, signal?: AbortSignal): Promise<boolean> {
    const source = path.join(g.root, e.path);
    try {
        const there = await look(source);
        if (!there?.isFile()) return false;
        return await makeCopy(g, id, e.sha256, (to) => g.disk.copyFile(source, to), signal); // false: it moved, before the copy or under it
    } catch (err) {
        if (isMissing(err) && !(await look(source))) return false; // it went under the copy
        throw err;
    }
}

/**
 * Brings contents of a checkpoint into its store (`bringIn`) and weighs it anew. Returns the paths among `at` whose content
 * is lost. `at`: files of the checkpoint's own manifest.
 */
export async function bringBack(g: Ground, info: CheckpointInfo, at: Iterable<FileEntry>, signal?: AbortSignal): Promise<string[]> {
    const files = [...at];
    const { brought, lost } = await bringIn(g, info, files.map((e) => e.sha256), signal);
    if (brought > 0) {
        const now = await readInfo(g, info.id);
        if (now) await saveInfo(g, await noteWeight(g, now));
    }
    return files.filter((e) => lost.has(e.sha256)).map((e) => e.path).sort();
}
export const filesOf = (m: Manifest, at: Iterable<string>): FileEntry[] => [...at].map((p) => m.get(p)).filter((e): e is FileEntry => e?.kind === 'FILE');

// --- The editor ---

/** The open editor, for the questions the store has to ask it. */
export interface OpenEditor {
    ask(): Promise<Result<State>>;
    release(paths: readonly ProjectPath[]): Promise<Result<State>>;
    reload(paths: readonly ProjectPath[]): Promise<Result<State>>;
}

/** Why the editor is not ready for its files to be copied or swapped. We never save for the author. */
export async function editorProblem(editor: OpenEditor | undefined): Promise<Outcome<null>> {
    if (!editor) return { ok: true, value: null };
    const said = await editor.ask();
    if (!said.ok) return refuse(said.error.code, 'EDITOR', [], { editor: said.error });
    if (said.value.unsaved) return refuse('UNSAVED_WORK', 'EDITOR');
    return said.value.busy === 'NO' ? { ok: true, value: null } : refuse('BUSY', 'EDITOR');
}

// --- Taking one ---

/** What a checkpoint would weigh, and whether it fits: shown to the author, who says yes to the bytes. */
export interface CheckpointSize {
    files: number;
    bytes: number;
    /** The bytes and the room that has to be left. */
    neededBytes: number;
    freeBytes: number;
    fits: boolean;
}

export async function sizeOf(g: Ground, signal?: AbortSignal): Promise<Outcome<CheckpointSize>> {
    const measured = await measureProject({ ...g, signal });
    if (!measured.ok) return blocked(measured.why, measured.files);
    const freeBytes = await g.disk.freeBytes(g.store);
    const neededBytes = measured.value.bytes + CHECKPOINT_SPARE_BYTES;
    return { ok: true, value: { ...measured.value, neededBytes, freeBytes, fits: freeBytes >= neededBytes } };
}

/**
 * The same, and when the whole project does not fit: whether it does without what version control is sure to hold. That
 * reads the project, so it is asked only then. `bytes` stays the whole: a pin may still be refused later.
 */
export async function roomFor(g: Ground, signal?: AbortSignal): Promise<Outcome<CheckpointSize>> {
    const size = await sizeOf(g, signal);
    if (!size.ok || size.value.fits || !g.versionControl) return size;
    const taken = await takeManifest({ ...g, previous: await newestManifest(g), signal });
    const seen = taken.ok ? await lookAt(g, taken.value.manifest, signal) : null;
    if (!taken.ok || !seen) return size;
    const neededBytes = weightOf(taken.value.manifest, (e) => !seen.git.has(e.sha256) && !seen.lfs.has(e.sha256)) + CHECKPOINT_SPARE_BYTES;
    return { ok: true, value: { ...size.value, neededBytes, fits: size.value.freeBytes >= neededBytes } };
}

export async function measureCheckpoint(p: Project, signal?: AbortSignal): Promise<Outcome<CheckpointSize>> {
    const g = await openProject(p);
    return g.ok ? orRefuse(() => roomFor(g.value, signal)) : g;
}

/** Each different content once. */
function weightOf(m: Manifest, counts: (e: FileEntry) => boolean): number {
    const weights = new Map<string, number>();
    for (const e of m.values()) if (e.kind === 'FILE' && counts(e)) weights.set(e.sha256, e.size);
    return [...weights.values()].reduce((a, b) => a + b, 0);
}

/** What version control holds of these files. An LFS object on another disk than the store cannot be given a name in it. */
async function lookAt(g: Ground, manifest: Manifest, signal?: AbortSignal): Promise<VersionControlLook | null> {
    const seen = (await g.versionControl?.look({ ...g, manifest, signal })) ?? null;
    signal?.throwIfAborted();
    if (!seen) return null;
    const store = await look(g.store);
    const lfs = new Map<Sha256, string>();
    for (const [sha256, object] of seen.lfs) if ((await look(object).catch(() => null))?.dev === store?.dev) lfs.set(sha256, object);
    return { ...seen, lfs };
}

export interface TakeOptions {
    /** What the plan says it will write: `DryRun.writes`. */
    writes: readonly ProjectPath[];
    /** The bytes the author said yes to. */
    confirmedBytes: number;
    editor?: OpenEditor;
    /** The caller's id for it. */
    id?: string;
    signal?: AbortSignal;
}

/** Whether a rollback of this project was cut off and has not been finished (`resumeRollbacks`). */
export async function pendingRollbacks(g: Ground): Promise<CheckpointInfo[]> {
    const found = await Promise.all((await listInfos(g)).map(async (i) => ((await look(path.join(folderOf(g, i.id), 'rollback', 'plan.json'))) ? i : null)));
    return found.filter((i) => i !== null);
}

/** Takes the copy before a batch. Anything but a value blocks the batch. */
export async function takeCheckpoint(p: Project, o: TakeOptions): Promise<Outcome<CheckpointInfo>> {
    const opened = await openProject(p);
    if (!opened.ok) return opened;
    const g = opened.value;
    return oneAtATime(g, async () => {
        try {
            if ((await pendingRollbacks(g)).length > 0) return refuse('ROLLBACK_PENDING', 'ROLLBACK_PENDING');
            const declared = await declaredPaths(g, o.writes);
            if (!declared.ok) return declared;
            const ready = await editorProblem(o.editor);
            return ready.ok ? await takeNow(g, 'BATCH', { ...o, declared: declared.value }) : ready;
        } catch (err) {
            return blocked(isDiskFull(err) ? 'NO_SPACE' : 'DISK_ERROR');
        }
    });
}

/** The write set, with Unity's `.meta` files. A place the store does not hold, or one behind a link, is refused. */
async function declaredPaths(g: Ground, writes: readonly ProjectPath[]): Promise<Outcome<string[]>> {
    const bad: string[] = [];
    const declared = new Set<string>();
    for (const w of writes) {
        const place = await resolveProjectPath(g.root, w);
        if (!isProjectPath(w) || !place.ok || place.value.throughLink || place.value.kind === 'FOLDER' || isLeftOut(g.tool, w, g.caseRule)) bad.push(w);
        else declared.add(w);
        if (g.tool === 'UNITY' && !w.endsWith('.meta')) declared.add(`${w}.meta`);
    }
    return bad.length > 0 ? blocked('WRITE_REFUSED', bad) : { ok: true, value: [...declared] };
}

/** The work itself, under the store's lock. */
export async function takeNow(g: Ground, kind: CheckpointInfo['kind'], o: Omit<TakeOptions, 'writes' | 'editor'> & { declared: string[] }): Promise<Outcome<CheckpointInfo>> {
    const id = o.id ?? randomUUID();
    if (!idSchema.safeParse(id).success) return blocked('ID_TAKEN');
    const size = await sizeOf(g, o.signal);
    if (!size.ok) return size;
    const { bytes, neededBytes, freeBytes, fits } = size.value;
    const space = { neededBytes, freeBytes, disk: 'STORE' as const };
    if (!(bytes <= o.confirmedBytes)) return blocked('SIZE_NOT_CONFIRMED', [], { space });
    if (!fits && !g.versionControl) return refuse('CHECKPOINT_NO_SPACE', 'NO_SPACE', [], { space });

    const previous = await newestManifest(g);
    try {
        await mkdir(folderOf(g, id), { mode: 0o700 });
    } catch (err) {
        if (errorCode(err) === 'EEXIST') return blocked('ID_TAKEN');
        throw err;
    }
    let info: CheckpointInfo = {
        formatVersion: FORMAT_VERSION,
        id,
        projectKey: g.projectKey,
        tool: g.tool,
        kind,
        state: 'WRITING',
        takenBy: THIS_RUN,
        createdAt: g.disk.now().toISOString(),
        verifiedAt: null,
        rolledBackAt: null,
        files: 0,
        bytes: 0,
        beforeSha256: null,
        afterSha256: null,
        afterLate: false,
        declared: o.declared,
        why: null,
        kept: null,
    };
    let failed: Outcome<never>;
    try {
        await saveInfo(g, info);
        await mkdir(path.join(folderOf(g, id), 'copies'), { mode: 0o700 });
        const copied = await copyProject(g, id, previous, { declared: o.declared, whole: fits, signal: o.signal });
        if (copied.ok) {
            const { manifest, left, commit } = copied.value;
            const here = (e: Entry) => e.kind === 'FILE' && !left.has(e.sha256);
            const kept = commit !== null && left.size > 0 ? { commit, sha256: await saveLeft(g, id, left), sought: false } : null;
            const beforeSha256 = await saveManifest(g, id, 'before', manifest);
            await g.disk.step('checkpoint: all held');
            info = { ...info, state: 'READY', verifiedAt: g.disk.now().toISOString(), files: [...manifest.values()].filter(here).length, bytes: weightOf(manifest, here), beforeSha256, kept };
            await saveInfo(g, info);
            await settleFolder(g.store);
            return { ok: true, value: info };
        }
        failed = copied;
    } catch (err) {
        const why = o.signal?.aborted ? 'ABORTED' : isDiskFull(err) ? 'NO_SPACE' : 'DISK_ERROR';
        failed = why === 'NO_SPACE' ? refuse('CHECKPOINT_NO_SPACE', why, [], { space: { ...space, freeBytes: await g.disk.freeBytes(g.store).catch(() => 0) } }) : blocked(why);
    }
    await giveUp(g, info, failed.ok ? 'DISK_ERROR' : failed.error.why).catch(() => undefined); // left WRITING, it is given up at the next start
    return failed;
}

/** INCOMPLETE: half a copy is of no use, so its room is given back first, which also makes room for the note. */
export async function giveUp(g: Ground, info: CheckpointInfo, why: string): Promise<void> {
    await emptyFolder(g, info.id);
    await saveInfo(g, { ...info, state: 'INCOMPLETE', why, declared: [], files: 0, bytes: 0, beforeSha256: null, afterSha256: null, kept: null });
    await g.versionControl?.unpin(info.id, g.root);
}

/** Deletes all of a checkpoint but its note. Everything in there is ours, and no link in it is followed. */
export async function emptyFolder(g: Ground, id: string): Promise<void> {
    const folder = folderOf(g, id);
    for (const name of await readdir(folder)) if (name !== INFO) await rm(path.join(folder, name), { recursive: true, force: true });
}

interface Copied {
    manifest: Manifest;
    /** The contents that are in Git and not here, and the pinned commit they are in. */
    left: ReadonlyMap<Sha256, InGit>;
    commit: string | null;
}

/** Copies until the project was the same before and after a copy. `whole`: all of it fits, whatever version control holds. */
async function copyProject(g: Ground, id: string, previous: Manifest | null, o: { declared: readonly string[]; whole: boolean; signal?: AbortSignal }): Promise<Outcome<Copied>> {
    const { signal } = o;
    const held = new Set<string>();
    let last = await takeManifest({ ...g, previous, signal });
    if (!last.ok) return blocked(last.why, last.files);
    const files = last.value.manifest;
    // Asked once: what it says is about contents, so it stands for a later round too.
    const seen = await lookAt(g, files, signal);
    const isDeclared = declaredBy(g, o.declared, new Map());
    let inGit = seen?.git ?? new Map<Sha256, InGit>();
    const mayStay = (e: Entry) => e.kind === 'FILE' && inGit.has(e.sha256) && !isDeclared(e.path);
    const { commit = null } = seen ?? {};
    const pinned = commit !== null && [...files.values()].some(mayStay);
    if (!pinned || !(await g.versionControl!.pin(id, g.root, commit))) inGit = new Map();
    else await g.disk.step('pinned');
    const ofProject = new Set([...files.values()].flatMap((e) => (e.kind === 'FILE' ? [e.id] : [])));
    if (!o.whole) {
        const neededBytes = weightOf(files, (e) => !mayStay(e) && (isDeclared(e.path) || !seen?.lfs.has(e.sha256))) + CHECKPOINT_SPARE_BYTES;
        const freeBytes = await g.disk.freeBytes(g.store);
        if (freeBytes < neededBytes) return refuse('CHECKPOINT_NO_SPACE', 'NO_SPACE', [], { space: { neededBytes, freeBytes, disk: 'STORE' } });
    }
    let moved: string[] = [];
    for (let i = 0; i < COPY_TRIES; i++) {
        if (!last.ok) return blocked(last.why, last.files);
        const { manifest } = last.value;
        const wanted = new Map<string, FileEntry>();
        /** Of those, the ones a file of the plan has: a copy, and never a second name. */
        const planned = new Set<string>();
        for (const e of manifest.values()) {
            if (e.kind !== 'FILE' || held.has(e.sha256) || mayStay(e)) continue;
            wanted.set(e.sha256, e);
            if (isDeclared(e.path)) planned.add(e.sha256);
        }
        const unread: string[] = [];
        const missed: string[] = [];
        await eachOf(wanted.values(), FILES_AT_ONCE, async (e) => {
            signal?.throwIfAborted();
            try {
                const object = planned.has(e.sha256) ? undefined : seen?.lfs.get(e.sha256);
                if ((object !== undefined && (await linkIn(g, id, e, object, ofProject, signal))) || (await copyIn(g, id, e, signal))) held.add(e.sha256);
                else missed.push(e.path);
            } catch (err) {
                if (signal?.aborted || isDiskFull(err) || !['EACCES', 'EPERM', 'EBUSY', 'EIO'].includes(errorCode(err))) throw err;
                unread.push(e.path);
            }
        });
        if (unread.length > 0) return blocked('UNREADABLE', unread.sort());
        const again = await takeManifest({ ...g, previous: manifest, signal });
        if (again.ok) {
            moved = [...new Set([...missed, ...changedPaths(manifest, again.value.manifest)])].sort();
            if (moved.length === 0) {
                for (const folder of await readdir(path.join(folderOf(g, id), 'copies'))) await settleFolder(path.join(folderOf(g, id), 'copies', folder));
                await settleFolder(path.join(folderOf(g, id), 'copies'));
                const left = new Map<Sha256, InGit>();
                for (const e of again.value.manifest.values()) if (e.kind === 'FILE' && !held.has(e.sha256)) left.set(e.sha256, inGit.get(e.sha256)!);
                if (left.size === 0) await g.versionControl?.unpin(id, g.root); // nothing leans on it after all
                return { ok: true, value: { manifest: again.value.manifest, left, commit } };
            }
        }
        last = again;
    }
    return last.ok ? blocked('MOVING', moved) : blocked(last.why, last.files);
}

/**
 * Asks once more, right before the batch: are the files it will write still the ones that are held? The author may have
 * saved one since. Named files mean a new checkpoint.
 */
export async function declaredStillHeld(p: Project, id: string): Promise<Outcome<{ moved: string[] }>> {
    const opened = await openProject(p);
    if (!opened.ok) return opened;
    return orRefuse(() => stillHeld(opened.value, id));
}

async function stillHeld(g: Ground, id: string): Promise<Outcome<{ moved: string[] }>> {
    const info = await readInfo(g, id);
    if (info?.state !== 'READY') return blocked(info ? 'NOT_READY' : 'NO_SUCH_CHECKPOINT');
    const before = await loadManifest(g, info, 'before');
    if (!before) return blocked('COPY_DAMAGED');
    const moved: string[] = [];
    for (const at of info.declared) {
        const [was, is] = [before.get(at), await look(path.join(g.root, at)).catch(() => null)];
        if (!was && !is) continue;
        if (was && is && isUntouched(was, is)) continue;
        const now = is?.isFile() ? await hashFile(path.join(g.root, at)).catch(() => null) : null;
        if (!(was?.kind === 'FILE' && now?.sha256 === was.sha256)) moved.push(at);
    }
    return { ok: true, value: { moved } };
}

// --- After the batch ---

export interface BatchChange {
    path: string;
    did: 'ADDED' | 'CHANGED' | 'REMOVED';
    /** Whether the plan said so. */
    declared: boolean;
}
export interface BatchEnd {
    changes: readonly BatchChange[];
    /** UNDECLARED_WRITE: something changed during the batch that no plan named. Who did it is not known. */
    stop: 'UNDECLARED_WRITE' | null;
    /** The batch was cut off and this look came later, so what the author did since is among the changes. */
    late: boolean;
    /** Files that changed though no plan named them, whose old content was left in Git and cannot be had now. */
    lost: readonly string[];
}

const did = (before: Entry | undefined, after: Entry | undefined): BatchChange['did'] => (!before ? 'ADDED' : !after ? 'REMOVED' : 'CHANGED');

/** Which changes the plan covers: its files, and the folders it had to make for them, with Unity's `.meta` beside each. */
export function declaredBy(g: Pick<Ground, 'tool' | 'caseRule'>, declared: readonly string[], before: Manifest): (at: string) => boolean {
    const as = (at: string) => (g.caseRule === 'BLIND' ? at.normalize('NFC').toLowerCase() : at);
    const covered = new Set(declared.map(as));
    for (const file of declared) {
        const parts = file.split('/');
        for (let n = 1; n < parts.length; n++) {
            const folder = parts.slice(0, n).join('/');
            if (before.has(folder)) continue;
            covered.add(as(folder));
            if (g.tool === 'UNITY') covered.add(as(`${folder}.meta`));
        }
    }
    return (at) => covered.has(as(at));
}

/** Looks at the project after the batch and keeps what each file was left with, which a rollback holds it against. */
export async function finishBatch(p: Project, id: string, o: { signal?: AbortSignal } = {}): Promise<Outcome<BatchEnd>> {
    const opened = await openProject(p);
    if (!opened.ok) return opened;
    const g = opened.value;
    return oneAtATime(g, async () => {
        try {
            const info = await readInfo(g, id);
            if (!info) return blocked('NO_SUCH_CHECKPOINT');
            if (info.state !== 'READY') return blocked('NOT_READY');
            if (info.afterSha256) return blocked('BATCH_CLOSED');
            const before = await loadManifest(g, info, 'before');
            if (!before) return blocked('COPY_DAMAGED');
            const now = await takeManifest({ ...g, previous: before, signal: o.signal });
            if (!now.ok) return blocked(now.why, now.files);
            const after = now.value.manifest;
            const late = info.takenBy !== THIS_RUN;
            const afterSha256 = await saveManifest(g, id, 'after', after);
            await saveInfo(g, { ...info, afterSha256, afterLate: late });
            const isDeclared = declaredBy(g, info.declared, before);
            const changes = changedPaths(before, after).map((at) => ({ path: at, did: did(before.get(at), after.get(at)), declared: isDeclared(at) }));
            // Now, and not when somebody wants to go back: until then a commit may be rewritten and `.git` may go.
            await g.disk.step('batch looked at');
            const old = filesOf(before, changes.map((c) => c.path));
            // A disk that is full now takes nothing from what was seen: these are named, and asked for again later.
            const lost = await bringBack(g, info, old, o.signal).catch(async () => {
                const held = await heldBy(g, id);
                return old.filter((e) => !held.has(e.sha256)).map((e) => e.path);
            });
            const seen = lost.length === 0 ? await readInfo(g, id) : null;
            if (seen?.kept) await saveInfo(g, { ...seen, kept: { ...seen.kept, sought: true } }).catch(() => undefined); // it is only asked for once more
            return { ok: true, value: { lost, changes, stop: changes.some((c) => !c.declared) ? 'UNDECLARED_WRITE' : null, late } };
        } catch (err) {
            return isDiskFull(err) ? refuse('CHECKPOINT_NO_SPACE', 'NO_SPACE') : blocked('DISK_ERROR');
        }
    });
}
