/**
 * A PROJECT AS ITS VERSION CONTROL SEES IT (Phase 13.6, D77). Read only: nothing here writes to the project or its
 * repository, and nothing of a repository's own is started (`git.ts` says what is asked, and why no more).
 *
 *   NOT TRUSTED   that version control is there, and nothing else. Git is not started before the author has said once
 *                 that the project's files are to be trusted
 *   TRUSTED       each file's standing (`Standing`), and what the page says of the whole (`summaryOf`)
 *
 * WHETHER A FILE CHANGED is worked out from OUR manifest of the project (13.3's `takeManifest`), against the last commit:
 * its SHA-256 and size make the exact text Git LFS would have committed for it, and that text's id is looked for first;
 * any other file is read once more for the id Git gives its bytes. No filter of the repository takes part, so:
 *   - a text file whose line endings Git turns on the way in is LINE_ENDINGS: not a change, and not the
 *     committed bytes. One past 8 MiB is not read for it, and reads as changed;
 *   - where another filter is set a clean file can read as changed, and `otherFilters` says so. It can as well where an
 *     attribute names an encoding (`working-tree-encoding`) or `ident`, and nothing says so: no attribute is read.
 *
 * WHERE THE SAME BYTES ARE KEPT (`kept`): in the last commit, or as an LFS object that is on this computer. It is said
 * only where it can be kept to: never in a partial clone, whose objects may be on a server, and never of a file too
 * large to be read back. Whoever leans on it reads the bytes back and hashes them; `git.blob` and an LFS object's name
 * both carry what they have to be.
 *
 * WHAT IS NOT LOOKED INTO: a repository inside this one (a submodule, or one that just lies there) is named and its files
 * are its own; what the project's tool makes again by itself (`caches.ts`) has no standing. LFS locks are not checked.
 *
 * Paths are the project's own, with `/`, also when the repository's top is a folder above it. Node only, in the tool host
 * only.
 */
import { constants } from 'node:fs';
import { open, readdir, realpath } from 'node:fs/promises';
import { isLeftOut, isVersionControl } from '../checkpoint/caches';
import { eachOf, placeOf } from '../checkpoint/files';
import { FILES_AT_ONCE } from '../checkpoint/limits';
import type { FileEntry, Manifest } from '../checkpoint/manifest';
import type { Tool } from '../contract';
import { liesInside, type CaseRule } from '../paths';
import { detectVersionControl, type VersionControlKind } from './detect';
import { askLfsVersion, BLOB_MAX_BYTES, openGit, type Git, type GitAnswer, type GitAt, type GitFailure } from './git';
import { lfsNeedsUpdate, lfsObjectHere, lfsStore, parseLfsVersion } from './lfs';
import { blobId, parseIndex, parseNames, parseTree, pointerText, readForGit, type IndexLine, type ReadForGit, type TreeLine } from './objects';

export const FILE_STATES = [
    /** Its bytes are the committed ones, or the ones a committed LFS pointer names. */
    'CLEAN',
    'LINE_ENDINGS',
    'CHANGED',
    /** Git was told of it, and no commit has it yet. */
    'ADDED',
    'DELETED',
    'UNTRACKED',
    'IGNORED',
    /** In a repository of its own. */
    'NESTED',
    /** Committed, and not in this folder by the author's own choice (a sparse checkout). */
    'NOT_HERE',
] as const;
export type FileState = (typeof FILE_STATES)[number];

export type Kept = { in: 'GIT'; blob: string; commit: string } | { in: 'LFS'; sha256: string; size: number; object: string };

export interface Standing {
    readonly state: FileState;
    /** Where the very bytes that lie in the project now are kept as well. Null: nowhere we would lean on. */
    readonly kept: Kept | null;
}

export const UNFINISHED = ['MERGE', 'REBASE', 'CHERRY_PICK', 'REVERT', 'BISECT'] as const;
export type Unfinished = (typeof UNFINISHED)[number];
const UNFINISHED_MARKS: Readonly<Record<string, Unfinished>> = { MERGE_HEAD: 'MERGE', 'rebase-merge': 'REBASE', 'rebase-apply': 'REBASE', CHERRY_PICK_HEAD: 'CHERRY_PICK', REVERT_HEAD: 'REVERT', BISECT_LOG: 'BISECT' };

export interface GitState {
    readonly branch: string | null;
    /** Null: nothing was committed yet. */
    readonly commit: string | null;
    readonly unfinished: readonly Unfinished[];
    /** Every file of the project, and every committed one, by its path. */
    readonly files: ReadonlyMap<string, Standing>;
    readonly nested: readonly string[];
    /** Files Git was told to pass over: `skip-worktree`, and `assume-unchanged`. Its own `status` hides their changes. */
    readonly passedOver: readonly string[];
    /** Some objects may be on a server only. */
    readonly partial: boolean;
    readonly otherFilters: boolean;
    readonly hooksInSettings: boolean;
    readonly lfs: {
        readonly used: boolean;
        readonly version: string | null;
        readonly needsUpdate: boolean;
        /** Binary files that are kept in Git itself. */
        readonly binariesOutside: readonly string[];
        /** Files whose LFS object was never fetched: only the pointer lies there. */
        readonly pointersOnly: readonly string[];
        /** Changed binary files past `POINTERS_ASKED_MAX`: whether LFS has them was not asked. */
        readonly notAsked: number;
    };
}

export type GitRead = { state: 'NOT_TRUSTED' } | { state: 'FAILED'; why: GitFailure } | ({ state: 'READ' } & GitState);
export interface VersionControl {
    readonly kind: VersionControlKind;
    readonly perforce: boolean;
    /** Null where it is not Git. */
    readonly git: GitRead | null;
}

export interface ToRead extends GitAt {
    readonly tool: Tool;
    readonly caseRule: CaseRule;
    readonly manifest: Manifest;
}

/** How many committed blobs are asked whether they are LFS pointers: a start of Git for each. */
const POINTERS_ASKED_MAX = 100;

class Stops extends Error {
    constructor(readonly why: GitFailure) {
        super(why);
    }
}
const got = <T>(a: GitAnswer<T>): T => {
    if (!a.ok) throw new Stops(a.why);
    return a.value;
};
const listed = <T>(list: T | null): T => {
    if (list === null) throw new Stops('UNREADABLE');
    return list;
};

const isPartial = (names: ReadonlySet<string>): boolean => [...names].some((n) => n === 'extensions.partialclone' || (n.startsWith('remote.') && (n.endsWith('.promisor') || n.endsWith('.partialclonefilter'))));
const hasOtherFilters = (names: ReadonlySet<string>): boolean => [...names].some((n) => n.startsWith('filter.') && !n.startsWith('filter.lfs.'));

/** The file read once more. Null: it is gone, or not the one the manifest names any more. */
async function readAgain(o: ToRead, file: FileEntry, format: 'sha1' | 'sha256'): Promise<ReadForGit | null> {
    const place = await placeOf(o.root, file.path);
    if (!place.ok) return null;
    const handle = await open(place.absolute, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)).catch(() => null);
    if (!handle) return null;
    try {
        const there = await handle.stat();
        if (!there.isFile() || there.size !== file.size) return null;
        const read = await readForGit(handle, file.size, format, o.signal);
        return read?.sha256 === file.sha256 ? read : null;
    } finally {
        await handle.close();
    }
}

async function readGit(o: ToRead, git: Git): Promise<GitState> {
    const place = got(await git.place());
    const top = await realpath(place.top).catch(() => null);
    // `core.worktree` can name any folder: a repository about another one says nothing of this project.
    if (top === null || !liesInside(top, o.root, o.caseRule)) throw new Stops('ELSEWHERE');
    const [settings, commit, branch] = [got(await git.settings()), got(await git.commit()), got(await git.branch())];
    const [index, others] = [listed(parseIndex(got(await git.index()))), parseNames(got(await git.others()))];
    const tree = commit === null ? new Map<string, TreeLine>() : listed(parseTree(got(await git.tree(commit))));
    const partial = isPartial(settings.names);
    const watchesMode = process.platform !== 'win32' && settings.values['core.filemode'] !== 'false';
    // Windows, mostly: Git lays a link there as a file that holds where it leads.
    const linksAreFiles = settings.values['core.symlinks'] === 'false';
    const store = lfsStore(place, settings);

    // On a disk that takes `Art` and `art` for one, so does Git; and a Mac may give an accent in two characters.
    const same = o.caseRule === 'BLIND' ? (p: string) => p.normalize('NFC').toLowerCase() : (p: string) => p;
    const onDisk = new Map([...o.manifest.values()].map((e) => [same(e.path), e]));

    const nested = new Set<string>();
    for (const [p, line] of [...tree, ...index]) if (line.mode === '160000') nested.add(p);
    for (const p of others) if (p.endsWith('/')) nested.add(p.slice(0, -1));
    for (const e of o.manifest.values()) if (e.kind === 'OTHER' && e.path.includes('/') && isVersionControl(e.path, o.caseRule)) nested.add(e.path.slice(0, e.path.lastIndexOf('/')));
    const nestedAs = new Set([...nested].map(same));
    const inNested = (p: string): boolean => {
        for (let at = p.lastIndexOf('/'); at > 0; at = p.lastIndexOf('/', at - 1)) if (nestedAs.has(p.slice(0, at))) return true;
        return nestedAs.has(p);
    };

    const files = new Map<string, Standing>();
    const binaries: { path: string; committed: string }[] = [];
    const pointersOnly: string[] = [];
    let used = false;

    const standingOf = async (p: string, inTree: TreeLine | undefined, inIndex: IndexLine | undefined): Promise<Standing> => {
        const there = onDisk.get(same(p));
        const committed = inTree ?? inIndex!;
        const changed: Standing = { state: inTree ? 'CHANGED' : 'ADDED', kept: null };
        if (!there || (there.kind !== 'FILE' && there.kind !== 'LINK')) return { state: inIndex?.skip && !there ? 'NOT_HERE' : 'DELETED', kept: null };
        const settled = inTree !== undefined && inIndex !== undefined && !inIndex.unmerged;
        if (there.kind === 'LINK') return settled && inTree.mode === '120000' && blobId(place.objectFormat, Buffer.from(there.target)) === inTree.id ? { state: 'CLEAN', kept: null } : changed;
        const modeStands = committed.mode === '120000' ? linksAreFiles : !watchesMode || (committed.mode === '100755') === ((there.mode & 0o100) !== 0);
        if (blobId(place.objectFormat, Buffer.from(pointerText(there.sha256, there.size))) === committed.id) {
            used = true;
            if (!settled || !modeStands) return changed;
            const object = await lfsObjectHere(store, there.sha256, there.size);
            return { state: 'CLEAN', kept: object === null ? null : { in: 'LFS', sha256: there.sha256, size: there.size, object } };
        }
        const read = await readAgain(o, there, place.objectFormat);
        if (!read) return changed; // it moves while we look, so it is not the committed one
        if (read.pointer) {
            used = true;
            pointersOnly.push(there.path);
        }
        if (read.binary) binaries.push({ path: there.path, committed: committed.id });
        if (!settled || !modeStands) return changed;
        if (read.id === inTree.id) return { state: 'CLEAN', kept: partial || commit === null || there.size > BLOB_MAX_BYTES ? null : { in: 'GIT', blob: read.id, commit } };
        return read.idWithLf === inTree.id ? { state: 'LINE_ENDINGS', kept: null } : changed;
    };

    await eachOf(new Set([...tree.keys(), ...index.keys()]), FILES_AT_ONCE, async (p) => {
        o.signal.throwIfAborted();
        // A cache the tool makes again is not in our manifest, so its absence there says nothing.
        if (inNested(same(p)) || isLeftOut(o.tool, p, o.caseRule)) return;
        files.set(p, await standingOf(p, tree.get(p), index.get(p)));
    });
    const tracked = new Set([...files.keys()].map(same));
    const untracked = new Set(others.map(same));
    for (const e of o.manifest.values()) {
        const p = same(e.path);
        if ((e.kind !== 'FILE' && e.kind !== 'LINK') || tracked.has(p)) continue;
        files.set(e.path, { state: inNested(p) ? 'NESTED' : untracked.has(p) ? 'UNTRACKED' : 'IGNORED', kept: null });
    }

    // A binary file that is not the committed one: is what was committed an LFS pointer? Each asks Git once.
    const binariesOutside: string[] = [];
    let asked = 0;
    let notAsked = 0;
    for (const { path: p, committed } of binaries.sort(inOrder)) {
        if (files.get(p)?.state === 'CLEAN') binariesOutside.push(p);
        else if (asked >= POINTERS_ASKED_MAX) notAsked++;
        else {
            asked++;
            const pointer = got(await git.pointer(committed));
            if (pointer === 'POINTER') used = true;
            else if (pointer === 'NONE') binariesOutside.push(p);
            else notAsked++;
        }
    }

    const said = await askLfsVersion(o);
    const version = said === null ? null : parseLfsVersion(said);
    const names = await readdir(place.gitDir).catch(() => []);
    return {
        branch,
        commit,
        unfinished: UNFINISHED.filter((u) => names.some((n) => UNFINISHED_MARKS[n] === u)),
        files: new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1))),
        nested: [...nested].sort(),
        passedOver: [...index].flatMap(([p, line]) => (line.skip || line.assumed ? [p] : [])).sort(),
        partial,
        otherFilters: hasOtherFilters(settings.names),
        hooksInSettings: [...settings.names].some((n) => n.startsWith('hook.')),
        lfs: { used, version, needsUpdate: version !== null && lfsNeedsUpdate(version), binariesOutside, pointersOnly: pointersOnly.sort(), notAsked },
    };
}
const inOrder = (a: { path: string }, b: { path: string }): number => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/** Only what is said before the author's yes: is it there, and which. */
export async function versionControlPresent(root: string): Promise<VersionControl> {
    const { kind, perforce } = await detectVersionControl(root);
    return { kind, perforce, git: kind === 'GIT' ? { state: 'NOT_TRUSTED' } : null };
}

/** The whole reading. The caller has the author's yes for this project. */
export async function readVersionControl(o: ToRead): Promise<VersionControl> {
    const present = await versionControlPresent(o.root);
    if (present.kind !== 'GIT') return present;
    const opened = await openGit(o);
    if (!opened.ok) return { ...present, git: { state: 'FAILED', why: opened.why } };
    try {
        return { ...present, git: { state: 'READ', ...(await readGit(o, opened.value)) } };
    } catch (err) {
        if (err instanceof Stops) return { ...present, git: { state: 'FAILED', why: err.why } };
        if (o.signal.aborted) return { ...present, git: { state: 'FAILED', why: 'STOPPED' } };
        throw err;
    } finally {
        await opened.value.close();
    }
}
