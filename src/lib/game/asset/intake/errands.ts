/**
 * WHERE AN ERRAND WAITS (Phase 14.6): `<app data>/projects/<bookId>/asset-errands/<id>.json`, one small file each, mode
 * 600. On the disk and not in the database because it holds what a job's payload may not (a folder's path, a search word)
 * and what need not outlive the day: the page writes one and sends its id, the tool host answers into it, the page reads
 * the answer. It goes with the game (`removeProjectData`), and a host that starts removes those older than a day.
 *
 * NOT ENCRYPTED, like the files beside it: names of the author's own files on the author's own disk. No log line and no
 * payload holds any of it. A record is written whole to another name and renamed into place, so a reader never sees half
 * of one. Node only.
 */
import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { projectDataFolder } from '@/lib/tools/app-data';
import { ERRAND_ID, errandSchema, type Errand } from './errand-words';

export const ERRAND_LIFETIME_MS = 24 * 60 * 60 * 1_000;
const folderOf = (appData: string, bookId: string): string => path.join(projectDataFolder(appData, bookId), 'asset-errands');
const fileOf = (appData: string, bookId: string, id: string): string => {
    if (!ERRAND_ID.test(id)) throw new Error('not an errand id');
    return path.join(folderOf(appData, bookId), `${id}.json`);
};

async function put(appData: string, bookId: string, id: string, errand: Errand): Promise<void> {
    const file = fileOf(appData, bookId, id);
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const half = `${file}.${randomBytes(6).toString('hex')}.new`;
    await writeFile(half, JSON.stringify(errandSchema.parse(errand)), { mode: 0o600, flag: 'wx' });
    await rename(half, file);
}

export async function writeErrand(appData: string, bookId: string, errand: Pick<Errand, 'askedById' | 'ask'>, now: number = Date.now()): Promise<string> {
    const id = randomBytes(16).toString('hex');
    await put(appData, bookId, id, { ...errand, askedAt: now, state: 'WAITING', reason: null, result: null });
    return id;
}

/** Null for one that is not there, is not an id, or cannot be read. */
export async function readErrand(appData: string, bookId: string, id: string): Promise<Errand | null> {
    if (!ERRAND_ID.test(id)) return null;
    try {
        const read = errandSchema.safeParse(JSON.parse(await readFile(fileOf(appData, bookId, id), 'utf8')));
        return read.success ? read.data : null;
    } catch {
        return null;
    }
}

export const settleErrand = (appData: string, bookId: string, id: string, errand: Errand, settled: Pick<Errand, 'state' | 'reason' | 'result'>): Promise<void> => put(appData, bookId, id, { ...errand, ...settled });
export const dropErrand = (appData: string, bookId: string, id: string): Promise<void> => rm(fileOf(appData, bookId, id), { force: true });

/** As a host starts: errands older than a day, in every game, and whatever was half written. How many went. */
export async function sweepErrands(appData: string, now: number = Date.now()): Promise<number> {
    const projects = path.join(appData, 'projects');
    let gone = 0;
    for (const game of await readdir(projects, { withFileTypes: true }).catch(() => [])) {
        if (!game.isDirectory()) continue;
        const folder = path.join(projects, game.name, 'asset-errands');
        for (const name of await readdir(folder).catch(() => [] as string[])) {
            const id = name.endsWith('.json') ? name.slice(0, -5) : '';
            const errand = ERRAND_ID.test(id) ? await readErrand(appData, game.name, id) : null;
            if (errand && now - errand.askedAt <= ERRAND_LIFETIME_MS) continue;
            await rm(path.join(folder, name), { force: true });
            gone++;
        }
    }
    return gone;
}
