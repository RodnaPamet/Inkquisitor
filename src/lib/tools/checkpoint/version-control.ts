/**
 * WHAT GIT HOLDS FOR A CHECKPOINT (Phase 13.3, D78): the store's slot (`version-control-slot.ts`), filled with the reader
 * of 13.6 (`../vcs/`), which alone starts Git. Node only, in the tool host only.
 *
 * THE MARK is the ref `refs/inkquisitor/pin/<checkpointId>`: the one thing we ever write into the author's `.git`, on a
 * commit that is there already. The yes to "I trust the files of this project" covers it and says so. Without that yes no
 * new checkpoint asks Git anything. One that was made under it is still read back, and its mark still taken away, after a
 * no: anything else would lose the author's files, or leave the mark there for ever.
 *
 * EVERY MARK IS WRITTEN DOWN FIRST, in `<app data>/git-marks/<checkpointId>.json`, and struck off once it is gone. That is
 * not in the game's own folder, because the purge of a game deletes that folder from a process that never starts Git. So a
 * crash, a purge, a pruning that was cut off and a folder that was let go all come to the same: `sweepMarks` finds a mark
 * nobody needs any more. The file holds the project's path and ids; it goes with the mark.
 *
 * NO PIN, SO EVERYTHING IS COPIED: a repository whose settings name hooks (`git.ts`), and one that borrows objects from
 * another (`objects/info/alternates`), where a clean-up knows nothing of our mark.
 */
import { mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { Sha256 } from '../contract';
import { openGit, type Git, type GitAt } from '../vcs/git';
import { readVersionControl } from '../vcs/read';
import { errorCode, writeWhole } from './files';
import type { InGit, VersionControlKeeper } from './version-control-slot';

/** The whole reading of a project before a copy. One too large for this is copied whole. */
const LOOK_MAX_MS = 120_000;

const MARKS = 'git-marks';
const MARK_FILE = /^([A-Za-z0-9][A-Za-z0-9_-]{7,63})\.json$/;
const markSchema = z.strictObject({
    formatVersion: z.literal(1),
    checkpointId: z.string(),
    workspaceId: z.string(),
    projectLinkId: z.string(),
    /** The project's folder: where it was, and which one it was. */
    root: z.string(),
    folder: z.string(),
});
type Mark = z.infer<typeof markSchema>;

const markFile = (appData: string, id: string): string => path.join(appData, MARKS, `${id}.json`);
const folderId = async (root: string): Promise<string | null> => {
    const s = await stat(root, { bigint: true }).catch(() => null);
    return s?.isDirectory() ? `${s.dev}:${s.ino}` : null;
};

async function readMark(appData: string, id: string): Promise<Mark | null> {
    try {
        const read = markSchema.safeParse(JSON.parse(await readFile(markFile(appData, id), 'utf8')));
        return read.success && read.data.checkpointId === id ? read.data : null;
    } catch {
        return null;
    }
}
async function writtenMarks(appData: string): Promise<string[]> {
    const names = await readdir(path.join(appData, MARKS)).catch((err: unknown) => {
        if (errorCode(err) === 'ENOENT') return [];
        throw err;
    });
    return names.flatMap((n) => MARK_FILE.exec(n)?.[1] ?? []).sort();
}
const strikeOff = (appData: string, id: string): Promise<void> => rm(markFile(appData, id), { force: true });

/** For a test: whose Git settings count. In service this process's own. */
export type GitForTests = Pick<GitAt, 'program' | 'environment'>;

async function withGit<T>(appData: string, root: string, signal: AbortSignal | undefined, o: GitForTests, work: (git: Git) => Promise<T>): Promise<T | null> {
    const scratch = path.join(appData, 'scratch');
    let git: Git | null = null;
    try {
        await mkdir(scratch, { recursive: true, mode: 0o700 });
        const opened = await openGit({ root, scratch, signal: signal ?? new AbortController().signal, ...o });
        if (!opened.ok) return null;
        git = opened.value;
        return await work(git);
    } catch {
        return null;
    } finally {
        await git?.close();
    }
}

/** Whether objects of this repository may lie in another one, whose clean-up does not ask ours. */
async function borrows(git: Git): Promise<boolean> {
    const place = await git.place();
    if (!place.ok) return true;
    const said = await readFile(path.join(place.value.commonDir, 'objects', 'info', 'alternates')).catch((err: unknown) => (errorCode(err) === 'ENOENT' ? Buffer.alloc(0) : null));
    return said === null || said.length > 0;
}

export interface KeeperOf {
    appData: string;
    workspaceId: string;
    projectLinkId: string;
    /** The author's yes, as it stands now. */
    trusted: boolean;
    git?: GitForTests;
}

export function gitKeeper({ appData, workspaceId, projectLinkId, trusted, git: o = {} }: KeeperOf): VersionControlKeeper {
    return {
        async look({ root, tool, caseRule, manifest, signal }) {
            if (!trusted) return null;
            const late = AbortSignal.timeout(LOOK_MAX_MS);
            const scratch = path.join(appData, 'scratch');
            try {
                await mkdir(scratch, { recursive: true, mode: 0o700 });
                const { git } = await readVersionControl({ root, tool, caseRule, manifest, scratch, signal: signal ? AbortSignal.any([signal, late]) : late, ...o });
                if (git?.state !== 'READ') return null;
                const inGit = new Map<Sha256, InGit>();
                const lfs = new Map<Sha256, string>();
                for (const e of manifest.values()) {
                    const kept = e.kind === 'FILE' ? git.files.get(e.path)?.kept : null;
                    if (e.kind !== 'FILE' || !kept) continue;
                    if (kept.in === 'LFS') lfs.set(e.sha256, kept.object);
                    else if (!git.hooksInSettings && kept.commit === git.commit) inGit.set(e.sha256, { blob: kept.blob, size: e.size });
                }
                return { commit: inGit.size > 0 ? git.commit : null, git: inGit, lfs };
            } catch {
                return null;
            }
        },
        async pin(checkpointId, root, commit) {
            const folder = await folderId(root);
            if (!trusted || folder === null) return false;
            try {
                await mkdir(path.join(appData, MARKS), { recursive: true, mode: 0o700 });
                const mark: Mark = { formatVersion: 1, checkpointId, workspaceId, projectLinkId, root, folder };
                await writeWhole(markFile(appData, checkpointId), `${JSON.stringify(mark)}\n`);
            } catch {
                return false; // not written down, so not made
            }
            const pinned = await withGit(appData, root, undefined, o, async (git) => !(await borrows(git)) && (await git.pin(checkpointId, commit)).ok);
            if (pinned) return true;
            await takeAway(appData, checkpointId, [root], o); // it may stand all the same: the answer was lost
            return false;
        },
        unpin: (checkpointId, root) => takeAway(appData, checkpointId, [root], o),
        async reading(root, signal, work) {
            // `work` throws for its own reasons (a full disk), and those are the caller's: only Git's trouble is an answer here.
            const scratch = path.join(appData, 'scratch');
            const opened = await mkdir(scratch, { recursive: true, mode: 0o700 })
                .then(() => openGit({ root, scratch, signal: signal ?? new AbortController().signal, ...o }))
                .catch(() => null);
            const git = opened?.ok ? opened.value : null;
            try {
                return await work(async (blob) => {
                    const r = await git?.blob(blob).catch(() => null);
                    return r?.ok ? r.value : null;
                });
            } finally {
                await git?.close();
            }
        },
    };
}

/**
 * Takes one mark away, wherever its project is now: where it was, or one of `roots` that is the same folder under another
 * name. True once it is gone, and struck off; also when none was ever written down. A folder without its repository keeps
 * the note: a `.git` that was only moved away brings the mark back with it.
 */
async function takeAway(appData: string, id: string, roots: readonly string[], o: GitForTests): Promise<boolean> {
    const mark = await readMark(appData, id);
    if (!mark) return true;
    for (const root of new Set([mark.root, ...roots])) {
        const folder = await folderId(root);
        if (folder === null) continue;
        const itself = folder === mark.folder;
        const gone = await withGit(appData, root, undefined, o, async (git) => {
            const held = await git.pinned(id);
            // Another folder with its name counts only when the mark is really in it: a copy of the project, put back.
            if (!held.ok || (held.value === null && !itself)) return false;
            return (await git.unpin(id)).ok;
        });
        if (gone) {
            await strikeOff(appData, id);
            return true;
        }
    }
    return false;
}

export interface Sweep {
    appData: string;
    /** Of these checkpoints, the ones that can still be gone back to. */
    held: (checkpointIds: readonly string[]) => Promise<ReadonlySet<string>>;
    /** Where the folders of a workspace are now: one may have been renamed and linked again. */
    roots: (workspaceId: string) => Promise<readonly string[]>;
    git?: GitForTests;
}

/** Takes away every mark whose checkpoint can no longer be gone back to. One that cannot be reached now is asked for again the next time. */
export async function sweepMarks({ appData, held, roots, git = {} }: Sweep): Promise<{ taken: number; left: number }> {
    const ids = await writtenMarks(appData);
    const count = { taken: 0, left: 0 };
    if (ids.length === 0) return count;
    const needed = await held(ids);
    for (const id of ids) {
        if (needed.has(id)) continue;
        // One of them is one project's: a workspace that is gone cannot say where its folders are, and the others go on.
        const gone = await takeAwayUnneeded(appData, id, roots, git).catch(() => false);
        if (gone) count.taken++;
        else if (gone === false) count.left++;
    }
    return count;
}

/** Null: there is no such mark that could be read. */
async function takeAwayUnneeded(appData: string, id: string, roots: Sweep['roots'], o: GitForTests): Promise<boolean | null> {
    const mark = await readMark(appData, id);
    if (!mark) return null;
    const elsewhere: string[] = [];
    if ((await folderId(mark.root)) !== mark.folder) for (const r of await roots(mark.workspaceId)) if ((await folderId(r)) === mark.folder) elsewhere.push(r);
    return takeAway(appData, id, elsewhere, o);
}
