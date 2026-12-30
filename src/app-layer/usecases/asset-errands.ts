/**
 * BRINGING FILES IN (Phase 14.6), the author's side: a folder to be listed, the free library to be searched, something of
 * it to be brought in. What the tool host makes of each is `tool-host/errands.ts`'s.
 *
 *   askAssetErrand        write down what is asked, and tell the host (`game.run`)
 *   getAssetErrand        what became of it, for the person who asked alone
 *   confirmAssetFolder    the one confirmation of a folder's list: each chosen file to its asset, all from one place
 *   getAssetLibrary, setAssetLibrary   whether this computer may ask the library; off until somebody turns it on
 *   readLibraryPicture    the small picture of one result, through our own route
 *
 * THIS SERVER OPENS NO FILE OF THE AUTHOR'S AND, BUT FOR THE PICTURES, ASKS NO SERVER: the host does both. An errand is
 * kept on the disk (`intake/errands.ts`) because it holds what a payload may not; the payload is ids.
 *
 * A PATH OR A HANDLE, as for a file (`assertFilesAskable`): where a shell stands round the application a folder comes by
 * its dialog's handle and a typed path is refused; with no shell, the other way about.
 */
import { enqueue } from '@/app-layer/jobs/queue';
import type { AssetErrandPayload } from '@/app-layer/jobs/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { GameAssetRepository } from '@/app-layer/repositories/game-asset.repository';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { hasShell } from '@/lib/edition';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors/types';
import type { AssetAsk } from '@/lib/game/asset/ask';
import { errandAskSchema, fileUnder, folderConfirmSchema, type Errand, type ErrandResult, type FolderFile } from '@/lib/game/asset/intake/errand-words';
import { dropErrand, readErrand, writeErrand } from '@/lib/game/asset/intake/errands';
import { intakeKindOf } from '@/lib/game/asset/intake/kinds';
import { libraryIsOn, libraryPicture, LibraryOffError, LibraryRefusedError, setLibraryOn, type LibraryFetch } from '@/lib/game/asset/library';
import { assetOriginSchema } from '@/lib/game/asset/schema';
import { ASKED_FILES_MAX, LOOSE_ROLE } from '@/lib/game/asset/vocabulary';
import { logger } from '@/lib/observability/logger';
import { safeErrorMeta } from '@/lib/observability/safe-error';
import { appDataRoot } from '@/lib/tools/app-data';
import { cleanRootPath } from '@/lib/tools/root-path';
import { assertToolsOffered, writeTrail } from './agent-run-common';
import { askInTx } from './asset-files';
import { requireGame } from './bible-common';
import { requireWritableGame } from './book-writability';
import { refusal, requireAsset } from './game-assets';


export interface AssetErrandDeps {
    /** A test's; in service `appDataRoot()`. */
    appData?: string | null;
    shell?: boolean;
    send?: (payload: AssetErrandPayload) => Promise<unknown>;
    sendFile?: (payload: { workspaceId: string; assetId: string; userId: string }) => Promise<unknown>;
    /** A test's; in service the platform's own. Used for the small pictures alone. */
    fetch?: LibraryFetch;
}
const dataOf = (deps: AssetErrandDeps): string => {
    const appData = deps.appData === undefined ? appDataRoot() : deps.appData;
    if (appData === null) throw new ConflictError('This application has no folder of its own to keep files in.', { reason: 'NO_APP_DATA' });
    return appData;
};
const libraryOff = (): ConflictError => new ConflictError('The library is turned off.', { reason: 'LIBRARY_OFF' });

/** An errand as the page reads it: never the folder's own place. */
export interface ErrandView {
    state: Errand['state'];
    reason: string | null;
    result: Exclude<ErrandResult, { of: 'FOLDER' }> | { of: 'FOLDER'; files: FolderFile[]; cut: boolean; heldCut: boolean } | null;
}

export async function askAssetErrand(ctx: WorkspaceRequestContext, bookId: string, input: unknown, deps: AssetErrandDeps = {}): Promise<{ errandId: string; sent: boolean }> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const read = errandAskSchema.safeParse(input);
    if (!read.success) throw new ValidationError('That cannot be asked.', { reason: 'INVALID' });
    const ask = read.data;
    if (ask.do === 'FOLDER') {
        const shell = deps.shell ?? hasShell();
        if ((ask.path === null) === (ask.handle === null)) throw new ValidationError('A folder comes by its path or by the dialog, one of the two.', { reason: 'INVALID' });
        if (ask.handle !== null && !shell) throw new ValidationError('No file dialog of the application gave that.', { reason: 'HANDLE_NOT_TAKEN' });
        if (ask.path !== null) {
            if (shell) throw new ValidationError('Choose the folder in the dialog.', { reason: 'PATH_NOT_TAKEN' });
            const clean = cleanRootPath(ask.path);
            if (!clean.ok) throw new ValidationError('That is not a folder this computer could have.', { reason: 'PATH_INVALID', problem: clean.problem });
            ask.path = clean.path;
        }
    }
    // A book that is no game has none of this, whatever else is so: the same 404 as every route of the page.
    await runInWorkspaceContext(ctx, (db) => requireGame(db, ctx, bookId));
    const appData = dataOf(deps);
    if (ask.do !== 'FOLDER' && !(await libraryIsOn(appData, ctx.workspaceId))) throw libraryOff();
    if (ask.do === 'LIBRARY_BRING') {
        // What is brought in becomes a version: the game has to take writes, and the asset files.
        await runInWorkspaceContext(ctx, async (db) => {
            await requireWritableGame(db, ctx, bookId);
            const asset = await requireAsset(db, ctx, bookId, ask.assetId);
            if (asset.state === 'RETIRED' || asset.elementId === null) throw refusal('ASSET_RETIRED');
        });
    }
    const errandId = await writeErrand(appData, bookId, { askedById: ctx.userId, ask });
    const payload: AssetErrandPayload = { workspaceId: ctx.workspaceId, bookId, errandId, userId: ctx.userId };
    try {
        await (deps.send ? deps.send(payload) : enqueue('asset-errand', payload));
        return { errandId, sent: true };
    } catch (err) {
        const { name, code } = safeErrorMeta(err);
        logger.error('game_asset.not_sent', { component: 'asset-errands', job: 'asset-errand', workspaceId: ctx.workspaceId, code: code ?? name });
        await dropErrand(appData, bookId, errandId);
        return { errandId, sent: false };
    }
}

/** The person's own errand of this game, or the 404 one that is not there gets. */
async function ownErrand(ctx: WorkspaceRequestContext, bookId: string, errandId: string, deps: AssetErrandDeps): Promise<Errand> {
    await runInWorkspaceContext(ctx, (db) => requireGame(db, ctx, bookId));
    const errand = await readErrand(dataOf(deps), bookId, errandId);
    if (!errand || errand.askedById !== ctx.userId) throw new NotFoundError('Nothing was asked under that name.');
    return errand;
}

export async function getAssetErrand(ctx: WorkspaceRequestContext, bookId: string, errandId: string, deps: AssetErrandDeps = {}): Promise<ErrandView> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const { state, reason, result } = await ownErrand(ctx, bookId, errandId, deps);
    if (result?.of !== 'FOLDER') return { state, reason, result };
    const { files, cut, heldCut } = result;
    return { state, reason, result: { of: 'FOLDER', files, cut, heldCut } };
}

const originAnswers = assetOriginSchema.pick({ licence: true, author: true, sourceUrl: true, obtainedAt: true });

/**
 * THE ONE CONFIRMATION of a folder's list. Every chosen file is one the list offers: not refused, with a hash, and not in
 * the game already. Each goes to the asset the author named for it, at most `ASKED_FILES_MAX` an asset, with the hash and
 * the size the list found, so that a file changed since is not taken for it. Where they came from is said once for all.
 * An asset that cannot take files now (other files of it are being read, it was put away) is answered by name, and the
 * others go on. Nothing is copied here: the host does that, asset by asset.
 */
export async function confirmAssetFolder(ctx: WorkspaceRequestContext, bookId: string, errandId: string, input: unknown, deps: AssetErrandDeps = {}): Promise<{ assets: Array<{ assetId: string; asked: boolean; reason: string | null; files: number }> }> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const errand = await ownErrand(ctx, bookId, errandId, deps);
    const appData = dataOf(deps);
    const read = folderConfirmSchema.safeParse(input);
    const from = read.success ? originAnswers.safeParse({ licence: read.data.licence, author: read.data.author, sourceUrl: read.data.sourceUrl, obtainedAt: read.data.obtainedAt }) : null;
    if (!read.success || !from?.success) throw new ValidationError('That is not a choice of files from the list.', { reason: 'INVALID' });
    if (errand.state !== 'DONE' || errand.result?.of !== 'FOLDER') throw new ConflictError('That list is not ready.', { reason: 'LIST_NOT_READY' });
    const { root, files } = errand.result;

    const byAsset = new Map<string, AssetAsk['files']>();
    const seen = new Set<number>();
    for (const chosen of read.data.files) {
        const file = files[chosen.index];
        // The last of these is the list's own to refuse (NAME_NOT_KEPT); asked again here, so that a path that cannot be kept is a refusal and never a fault.
        if (!file || seen.has(chosen.index) || file.refused !== null || file.sha256 === null || file.heldAt !== null || !cleanRootPath(fileUnder(root, file.name)).ok) throw new ValidationError('That file of the list cannot be taken.', { reason: 'FILE_NOT_OFFERED', index: chosen.index });
        seen.add(chosen.index);
        const named = intakeKindOf(file.name);
        if (named.ok && named.kind.is !== 'MODEL' && chosen.role !== LOOSE_ROLE) throw new ValidationError('A picture or a sky is what things are made from.', { reason: 'ROLE_NOT_FOR_FILE', index: chosen.index });
        const of = byAsset.get(chosen.assetId) ?? [];
        // The folder as the host found it, and the name it listed: both are this computer's own.
        // Of a `.gltf` the list's hash is of the GLB it would become, the files it names with it.
        of.push({ role: chosen.role, path: fileUnder(root, file.name), expect: { sha256: file.sha256, bytes: file.bytes, ...(named.ok && named.kind.packed ? { kept: true as const } : {}) } });
        if (of.length > ASKED_FILES_MAX) throw new ValidationError('That is more files than one version holds.', { reason: 'TOO_MANY_FOR_ONE_ASSET', max: ASKED_FILES_MAX, assetId: chosen.assetId });
        byAsset.set(chosen.assetId, of);
    }

    const assets: Array<{ assetId: string; asked: boolean; reason: string | null; files: number }> = [];
    for (const [assetId, asked] of byAsset) {
        const ask: AssetAsk = { files: asked, origin: 'IMPORTED', ...from.data, parentVersion: null };
        const no = await runInWorkspaceContext(ctx, async (db): Promise<string | null> => {
            await requireWritableGame(db, ctx, bookId);
            await GameAssetRepository.lock(db, assetId);
            const asset = await GameAssetRepository.find(db, ctx.workspaceId, bookId, assetId);
            if (!asset) return 'ASSET_UNKNOWN';
            if (asset.state === 'RETIRED' || asset.elementId === null) return 'ASSET_RETIRED';
            if (!(await askInTx(db, ctx.workspaceId, assetId, ask, ctx.userId))) return 'FILES_BEING_READ';
            await writeTrail(db, ctx, [{ action: 'GAME_ASSET_FILES_ASKED', entityType: 'GameAsset', entityId: assetId, details: { bookId, files: asked.length, origin: ask.origin, from: 'FOLDER' } }]);
            return null;
        });
        if (no === null) {
            const payload = { workspaceId: ctx.workspaceId, assetId, userId: ctx.userId };
            const sent = await (deps.sendFile ? deps.sendFile(payload) : enqueue('asset-file', payload)).then(() => true, () => false);
            if (!sent) await runInWorkspaceContext(ctx, (db) => GameAssetRepository.refuseAsk(db, ctx.workspaceId, assetId, 'WAITING', { reason: 'NOT_SENT', file: null }));
        }
        assets.push({ assetId, asked: no === null, reason: no, files: asked.length });
    }
    await dropErrand(appData, bookId, errandId);
    return { assets };
}

// ─── The library ─────────────────────────────────

/** Whether this computer may ask the library for this workspace. Without a folder of our own there is nowhere to say yes. */
export async function getAssetLibrary(ctx: WorkspaceRequestContext, deps: AssetErrandDeps = {}): Promise<{ on: boolean }> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const appData = deps.appData === undefined ? appDataRoot() : deps.appData;
    return { on: appData !== null && (await libraryIsOn(appData, ctx.workspaceId)) };
}

export async function setAssetLibrary(ctx: WorkspaceRequestContext, input: unknown, deps: AssetErrandDeps = {}): Promise<{ on: boolean }> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const on = (input as { on?: unknown } | null)?.on;
    if (typeof on !== 'boolean' || Object.keys(input as object).length !== 1) throw new ValidationError('Say on or off.', { reason: 'INVALID' });
    const appData = dataOf(deps);
    if ((await libraryIsOn(appData, ctx.workspaceId)) === on) return { on };
    await setLibraryOn(appData, ctx.workspaceId, on);
    await runInWorkspaceContext(ctx, (db) => writeTrail(db, ctx, [{ action: 'GAME_ASSET_LIBRARY_SET', entityType: 'Workspace', entityId: ctx.workspaceId, details: { library: 'POLYHAVEN', on } }]));
    return { on };
}

/** One result's small picture, fetched by this server from the library's own host and handed on as a PNG. */
export async function readLibraryPicture(ctx: WorkspaceRequestContext, bookId: string, id: string, signal: AbortSignal, deps: AssetErrandDeps = {}): Promise<Buffer> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    await runInWorkspaceContext(ctx, (db) => requireGame(db, ctx, bookId));
    try {
        return await libraryPicture(id, { appData: dataOf(deps), workspaceId: ctx.workspaceId, signal, fetch: deps.fetch ?? ((url, init) => fetch(url, init)) });
    } catch (err) {
        if (err instanceof LibraryOffError) throw libraryOff();
        if (err instanceof LibraryRefusedError) throw new NotFoundError('There is no such picture.');
        throw err;
    }
}
