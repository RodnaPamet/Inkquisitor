/**
 * THE CONTENTS A CHECKPOINT HOLDS (Phase 13.3, D78): `copies/<2>/<sha256>`, each once, named by its hash; and
 * `kept.json`, the ones that were left in Git, each with the id of its blob. The commit they are in is pinned.
 *
 * `bringIn` is what makes leaving a file out safe. A rollback only ever reads `copies/`, so whatever it may need is
 * brought there first, as a file of the store's own: what the plan writes before the batch (it is copied like any), what
 * changed without being named right after it, and the rest whenever a rollback asks. A content that cannot be had is
 * LOST: its files are named to the author, and stay as they are.
 *
 * A GIT LFS OBJECT is given a second name here instead of being copied (`linkIn`), so it stays when `git lfs prune` takes
 * the first. It is hashed first, and nothing of the project is one file with it: a program that wrote into that file
 * would write into ours. Once it is needed `bringIn` makes it a copy like any other.
 */
import { randomUUID } from 'node:crypto';
import { link, mkdir, open, readdir, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { sha256Of } from '../command';
import { sha256Schema, type Sha256 } from '../contract';
import { eachOf, hashFile, isDiskFull, isMissing, look, setMode, settleFile, settleFolder, writeWhole } from './files';
import { FILES_AT_ONCE } from './limits';
import type { FileEntry } from './manifest';
import type { CheckpointInfo, Ground } from './store';
import type { InGit } from './version-control-slot';

export const folderOf = (g: Ground, id: string): string => path.join(g.store, id);
const copiesOf = (g: Ground, id: string): string => path.join(folderOf(g, id), 'copies');
export const copyPlace = (g: Ground, id: string, sha256: Sha256): string => path.join(copiesOf(g, id), sha256.slice(0, 2), sha256);

/** Which contents a checkpoint holds, by their names. */
export async function heldBy(g: Ground, id: string): Promise<Set<string>> {
    const held = new Set<string>();
    const copies = copiesOf(g, id);
    for (const two of await readdir(copies).catch(() => [])) for (const name of await readdir(path.join(copies, two)).catch(() => [])) if (/^[0-9a-f]{64}$/.test(name)) held.add(name);
    return held;
}

/**
 * Makes one content of the store: `write` puts it at a name of ours, it is hashed there, and only then does it get its
 * place. False: it was not what it should be.
 */
export async function makeCopy(g: Ground, id: string, sha256: Sha256, write: (to: string) => Promise<void>, signal?: AbortSignal): Promise<boolean> {
    const beside = path.join(copiesOf(g, id), `${randomUUID()}.new`);
    try {
        await write(beside);
        await setMode(beside, 0o600);
        if ((await hashFile(beside, signal)).sha256 !== sha256) return false;
        await settleFile(beside);
        const place = copyPlace(g, id, sha256);
        await mkdir(path.dirname(place), { recursive: true, mode: 0o700 });
        await rename(beside, place);
        return true;
    } finally {
        await rm(beside, { force: true });
    }
}

/** Gives an LFS object a second name in the store. False: copy the file. `ofProject`: the ids of the project's own files. */
export async function linkIn(g: Ground, id: string, e: FileEntry, object: string, ofProject: ReadonlySet<string>, signal?: AbortSignal): Promise<boolean> {
    const beside = path.join(copiesOf(g, id), `${randomUUID()}.new`);
    try {
        await link(object, beside);
        const { sha256, after } = await hashFile(beside, signal); // a link that took its place is not opened
        if (sha256 !== e.sha256 || Number(after.size) !== e.size || ofProject.has(`${after.dev}:${after.ino}`)) return false;
        const handle = await open(beside, 'r');
        await handle.sync().catch(() => undefined).finally(() => handle.close()); // some systems want a right to write for it; the hash is asked for again before it is used
        const place = copyPlace(g, id, e.sha256);
        await mkdir(path.dirname(place), { recursive: true, mode: 0o700 });
        await rename(beside, place);
        return true;
    } catch (err) {
        signal?.throwIfAborted();
        if (isDiskFull(err)) throw err;
        return false; // another disk, a disk without hard links, an object that has gone
    } finally {
        await rm(beside, { force: true });
    }
}

// --- What was left in Git ---

export type Left = ReadonlyMap<Sha256, InGit>;
const leftSchema = z.array(z.strictObject({ sha256: sha256Schema, blob: z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/), size: z.int().min(0) }));
const LIST = 'kept.json';

export async function saveLeft(g: Ground, id: string, left: Left): Promise<Sha256> {
    const bytes = Buffer.from(JSON.stringify([...left].map(([sha256, { blob, size }]) => ({ sha256, blob, size }))));
    await writeWhole(path.join(folderOf(g, id), LIST), bytes);
    return sha256Of(bytes);
}

/** Null: damaged, or not there. */
async function readLeft(g: Ground, info: CheckpointInfo): Promise<Left | null> {
    try {
        const bytes = await readFile(path.join(folderOf(g, info.id), LIST));
        if (sha256Of(bytes) !== info.kept?.sha256) return null;
        const read = leftSchema.safeParse(JSON.parse(bytes.toString('utf8')));
        return read.success ? new Map(read.data.map(({ sha256, blob, size }) => [sha256, { blob, size }])) : null;
    } catch (err) {
        if (isMissing(err) || err instanceof SyntaxError) return null;
        throw err;
    }
}
export const forgetLeft = (g: Ground, id: string): Promise<void> => rm(path.join(folderOf(g, id), LIST), { force: true });

/** Sees to it that each of these contents lies in the store as a file of its own. Names the ones that cannot be had. */
export async function bringIn(g: Ground, info: CheckpointInfo, wanted: Iterable<Sha256>, signal?: AbortSignal): Promise<{ brought: number; lost: ReadonlySet<Sha256> }> {
    const { id } = info;
    const lost = new Set<Sha256>();
    const absent: Sha256[] = [];
    let brought = 0;
    for (const sha256 of new Set(wanted)) {
        const place = copyPlace(g, id, sha256);
        const there = await look(place);
        if (!there?.isFile()) absent.push(sha256);
        else if (Number(there.nlink) > 1) {
            if (await makeCopy(g, id, sha256, (to) => g.disk.copyFile(place, to), signal)) brought++;
            else lost.add(sha256); // somebody wrote into the object
        }
    }
    // A checkpoint that left nothing out and lacks a copy is a damaged one, and the rollback says that.
    if (absent.length > 0 && info.kept) {
        const left = await readLeft(g, info);
        const fetch = async (read: (blob: string) => Promise<Buffer | null>) =>
            eachOf(absent, FILES_AT_ONCE, async (sha256) => {
                signal?.throwIfAborted();
                const at = left?.get(sha256);
                const bytes = at ? await read(at.blob) : null;
                signal?.throwIfAborted();
                if (bytes && (await makeCopy(g, id, sha256, (to) => writeNew(to, bytes)))) brought++;
                else lost.add(sha256);
            });
        if (g.versionControl) await g.versionControl.reading(g.root, signal, fetch);
        else await fetch(async () => null);
    }
    if (brought > 0) {
        for (const two of await readdir(copiesOf(g, id))) await settleFolder(path.join(copiesOf(g, id), two));
        await settleFolder(copiesOf(g, id));
        await g.disk.step('brought in');
    }
    return { brought, lost };
}

async function writeNew(to: string, bytes: Buffer): Promise<void> {
    const handle = await open(to, 'wx', 0o600);
    try {
        await handle.writeFile(bytes);
    } finally {
        await handle.close();
    }
}
