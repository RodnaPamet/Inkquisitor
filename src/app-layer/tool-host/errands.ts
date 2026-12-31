/**
 * THE ERRANDS OF THE ASSETS PAGE, FROM THE TOOL HOST'S SIDE (Phase 14.6): the job `asset-errand`.
 *
 *   FOLDER           list a folder the author named: what each file is, what is refused and why, which are in the game
 *                    already by their hash, and which are called as an asset is. NOTHING IS COPIED
 *   LIBRARY_SEARCH   the free library's list of one kind, searched here for the author's word
 *   LIBRARY_BRING    fetch one sky, surface or model of it, and hand the files to the same road a person's own files
 *                    take (`executeAssetFile`): origin LIBRARY, its page, the day, the hash and the licence row
 *
 * ONE OF THE TWO DOORS TO THE LIBRARY (the picture route's usecase is the other). Off, and nothing is asked of any
 * server: `searchLibrary` and `bringFromLibrary` both ask the setting themselves, before their first request.
 *
 * WHAT IS FETCHED IS NEVER WRITTEN UNDER A NAME OF THEIRS. A model's `.gltf` and its side files are held in memory and
 * packed into one GLB (`packGltf`, whose reader here is a lookup by the name the API gave, and touches no disk); a
 * surface's pictures become our three masters (`looseMasters`). Each result is written into `blobs/staging/` under a name
 * of ours and taken in by `takeIn`, which hashes it and reads its claims like any other file.
 *
 * A log line carries ids, counts and codes: never a path, a word that was searched for, or a title of theirs.
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AssetErrandPayload } from '@/app-layer/jobs/types';
import { askFromLibrary, assetKeysOfGame, errandStanding, filesOfGame } from '@/app-layer/usecases/asset-file-steps';
import type { AssetAsk } from '@/lib/game/asset/ask';
import type { ErrandResult, FolderFile } from '@/lib/game/asset/intake/errand-words';
import { readErrand, settleErrand } from '@/lib/game/asset/intake/errands';
import { redeemFileHandle } from '@/lib/game/asset/intake/file-handle';
import { keyLike, listFolder } from '@/lib/game/asset/intake/folder-list';
import { packGltf, sidePathOf } from '@/lib/game/asset/intake/gltf-pack';
import { LibraryOffError, LibraryRefusedError, libraryIsOn, searchLibrary, type LibraryDoor } from '@/lib/game/asset/library';
import { fetchLibraryFile, filesOfPolyHaven, LIBRARY_FILE_BYTES_MAX, listPolyHaven, polyHavenPage, POLYHAVEN_LICENCE, type LibraryFile, type LibraryKind, type LibrarySize } from '@/lib/game/asset/library/polyhaven';
import { looseMasters, type SurfacePart } from '@/lib/game/asset/loose-pictures';
import { PictureRefusedError } from '@/lib/game/asset/engine-pictures';
import { cleanAuthor } from '@/lib/game/asset/storage';
import { projectDataFolder } from '@/lib/tools/app-data';
import { logger } from '@/lib/observability/logger';
import { executeAssetFile, type AssetDeps } from './assets';
import type { ToolHostDeps } from './deps';

export type ErrandDeps = AssetDeps & Pick<ToolHostDeps, 'libraryFetch'>;
type Outcome = { ran: boolean; outcome: string };
/** Everything fetched for one thing that is brought in, in memory at once. */
export const LIBRARY_BRING_BYTES_MAX = 2 * LIBRARY_FILE_BYTES_MAX;

class ErrandRefused extends Error {
    constructor(readonly reason: string) {
        super(reason);
    }
}

async function listed(of: AssetErrandPayload, folder: string, deps: ErrandDeps): Promise<ErrandResult> {
    const found = await listFolder(folder, deps.signal);
    if (!found.ok) throw new ErrandRefused(found.reason);
    const { held, cut: heldCut } = await filesOfGame(of.workspaceId, of.bookId);
    const byKey = new Map((await assetKeysOfGame(of)).map((a) => [a.key, a]));
    const files: FolderFile[] = found.files.map((f) => ({ ...f, heldAt: (f.sha256 && held.get(f.sha256)) || null, match: (f.refused === null && byKey.get(keyLike(f.name))) || null }));
    return { of: 'FOLDER', root: found.root, files, cut: found.cut, heldCut };
}

/** What the files of one thing of the library become here: paths in `folder`, under names of ours. */
async function fetched(kind: LibraryKind, id: string, size: LibrarySize, folder: string, door: LibraryDoor): Promise<{ files: AssetAsk['files']; missing: SurfacePart[]; fetchedSha256: string }> {
    if (!(await libraryIsOn(door.appData, door.workspaceId))) throw new LibraryOffError();
    const found = await filesOfPolyHaven(kind, id, size, door);
    let room = LIBRARY_BRING_BYTES_MAX;
    const got: string[] = [];
    /** Of the one file fetched; of several, of their own hashes one after the other, in the order they were fetched. */
    const fetchedSha256 = (): string => (got.length === 1 ? got[0]! : createHash('sha256').update(got.join('')).digest('hex'));
    const get = async (file: LibraryFile | null): Promise<Buffer | null> => {
        if (!file) return null;
        const bytes = await fetchLibraryFile(file, room, door);
        room -= bytes.length;
        got.push(createHash('sha256').update(bytes).digest('hex'));
        return bytes;
    };
    const put = async (name: string, bytes: Uint8Array): Promise<string> => {
        const at = path.join(folder, name);
        await writeFile(at, bytes, { mode: 0o600, flag: 'wx' });
        return at;
    };
    if (found.kind === 'SKY') return { files: [{ role: 'master', path: await put(`sky.${found.format}`, (await get(found.file))!) }], missing: [], fetchedSha256: fetchedSha256() };
    if (found.kind === 'MODEL') {
        const gltf = (await get(found.gltf))!;
        // A side file is whatever the API listed under the very name the `.gltf` calls it: no name of theirs is a path here.
        const packed = await packGltf(gltf, async (relative) => (await get([...found.include].find(([name]) => sidePathOf(name) === relative)?.[1] ?? null)) ?? 'MISSING', LIBRARY_BRING_BYTES_MAX);
        if (!packed.ok) throw new ErrandRefused(packed.reason);
        return { files: [{ role: 'master', path: await put('model.glb', packed.glb) }], missing: [], fetchedSha256: fetchedSha256() };
    }
    const packed = await get(found.packed);
    const { made, missing } = await looseMasters({
        baseColour: await get(found.baseColour),
        normal: found.normal ? { picture: (await get(found.normal))!, green: 'UP' } : null,
        packed,
        // Only where they did not come as one picture.
        ...(packed ? {} : { occlusion: await get(found.occlusion), roughness: await get(found.roughness), metal: await get(found.metal) }),
    });
    if (made.length === 0) throw new ErrandRefused('NOT_THERE');
    const files: AssetAsk['files'] = [];
    for (const m of made) files.push({ role: 'master', path: await put(`${m.map.toLowerCase()}.png`, m.png), map: m.map });
    return { files, missing, fetchedSha256: fetchedSha256() };
}

async function brought(of: AssetErrandPayload, ask: { assetId: string; kind: LibraryKind; id: string; size: LibrarySize }, deps: ErrandDeps, door: LibraryDoor): Promise<ErrandResult> {
    if (!(await libraryIsOn(door.appData, door.workspaceId))) throw new LibraryOffError();
    // Their own name for its makers, as the list of its kind gives it: one more call, and the same one a search makes.
    const makers = (await listPolyHaven(ask.kind, door).then((l) => l.entries.find((e) => e.id === ask.id)?.makers, () => undefined)) ?? [];
    const folder = path.join(projectDataFolder(deps.appData, of.bookId), 'blobs', 'staging', randomUUID());
    await mkdir(folder, { recursive: true, mode: 0o700 });
    try {
        const { files, missing, fetchedSha256 } = await fetched(ask.kind, ask.id, ask.size, folder, door);
        const asked = await askFromLibrary(of, ask.assetId, files, { licence: POLYHAVEN_LICENCE, author: cleanAuthor(makers.join(', ').slice(0, 200)), sourceUrl: polyHavenPage(ask.id), fetchedSha256 });
        if ('no' in asked) throw new ErrandRefused(asked.no);
        const { outcome } = await executeAssetFile({ workspaceId: of.workspaceId, assetId: ask.assetId, userId: of.userId }, deps);
        return { of: 'LIBRARY_BRING', outcome, missing };
    } finally {
        await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    }
}

export async function executeAssetErrand(of: AssetErrandPayload, deps: ErrandDeps): Promise<Outcome> {
    const ids = { workspaceId: of.workspaceId, errandId: of.errandId };
    const said = (r: Outcome, counts: Record<string, number> = {}): Outcome => {
        logger.info('tool_host.asset', { component: 'tool-host', job: 'asset-errand', ...ids, outcome: r.outcome, ...counts });
        return r;
    };
    const errand = await readErrand(deps.appData, of.bookId, of.errandId);
    if (!errand || errand.state !== 'WAITING' || errand.askedById !== of.userId) return said({ ran: false, outcome: 'NOTHING_ASKED' });
    const settle = (state: 'DONE' | 'REFUSED', reason: string | null, result: ErrandResult | null) => settleErrand(deps.appData, of.bookId, of.errandId, errand, { state, reason, result });
    const { ask } = errand;
    try {
        const no = await errandStanding(of);
        if (no) throw new ErrandRefused(no);
        const door: LibraryDoor = { appData: deps.appData, workspaceId: of.workspaceId, signal: deps.signal, fetch: deps.libraryFetch ?? ((url, init) => fetch(url, init)) };
        let result: ErrandResult;
        if (ask.do === 'FOLDER') {
            let folder = ask.path;
            if (ask.handle !== null) {
                const chosen = await redeemFileHandle(deps.appData, ask.handle);
                if (!chosen.ok) throw new ErrandRefused(chosen.reason);
                if (chosen.chosen.is !== 'FOLDER') throw new ErrandRefused('NOT_A_HANDLE_FOR_A_FOLDER');
                folder = chosen.chosen.path;
            }
            if (folder === null) throw new ErrandRefused('NOTHING_ASKED');
            result = await listed(of, folder, deps);
        } else if (ask.do === 'LIBRARY_SEARCH') result = { of: 'LIBRARY_SEARCH', ...(await searchLibrary(ask.kind, ask.word, door)) };
        else result = await brought(of, ask, deps, door);
        await settle('DONE', null, result);
        return said({ ran: true, outcome: result.of === 'LIBRARY_BRING' ? result.outcome : 'DONE' }, result.of === 'FOLDER' ? { files: result.files.length } : result.of === 'LIBRARY_SEARCH' ? { found: result.found } : {});
    } catch (err) {
        const reason = err instanceof ErrandRefused ? err.reason : err instanceof LibraryOffError ? 'LIBRARY_OFF' : err instanceof LibraryRefusedError ? `LIBRARY_${err.reason}` : err instanceof PictureRefusedError ? err.reason : deps.signal.aborted ? 'HOST_STOPPED' : null;
        await settle('REFUSED', reason ?? 'COULD_NOT_COPY', null).catch(() => undefined);
        if (reason === null) throw err;
        return said({ ran: false, outcome: reason });
    }
}

