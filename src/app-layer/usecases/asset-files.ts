/**
 * AN ASSET'S FILES (Phase 14.1, D77), the author's side. What the tool host makes of it is `asset-file-steps.ts`'s.
 *
 *   askForAssetFiles     files on this computer, by their paths, to become the asset's next version (`game.run`)
 *   askForAssetCheck     check a version that is waiting: its first check was cut off, or no host was there (`game.run`)
 *
 * The page sends paths, never bytes: this server never opens them, and the host reads them as the person who runs both. A
 * path is author text here (it names folders of theirs): encrypted, on no log line and in no payload.
 */
import { enqueue } from '@/app-layer/jobs/queue';
import type { AssetCheckPayload, AssetFilePayload } from '@/app-layer/jobs/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { GameAssetRepository, GameAssetVersionRepository } from '@/app-layer/repositories/game-asset.repository';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors/types';
import { hasShell } from '@/lib/edition';
import { assetAskInput, type AskedFile, type AssetAsk } from '@/lib/game/asset/ask';
import { intakeKindOf } from '@/lib/game/asset/intake/kinds';
import { LOOSE_ROLE } from '@/lib/game/asset/vocabulary';
import { assetAskForStorage } from '@/lib/game/asset/storage';
import { logger } from '@/lib/observability/logger';
import { safeErrorMeta } from '@/lib/observability/safe-error';
import { cleanRootPath } from '@/lib/tools/root-path';
import { assertToolsOffered, writeTrail } from './agent-run-common';
import { requireWritableGame } from './book-writability';
import { refusal, requireAsset } from './game-assets';

export interface AssetFileDeps {
    /** A test's; in service `hasShell()` (`src/lib/edition.ts`). */
    shell?: boolean;
    send?: (name: 'asset-file' | 'asset-check', payload: AssetFilePayload | AssetCheckPayload) => Promise<unknown>;
}
const send = (deps: AssetFileDeps, name: 'asset-file' | 'asset-check', payload: AssetFilePayload | AssetCheckPayload): Promise<unknown> => (deps.send ? deps.send(name, payload) : name === 'asset-file' ? enqueue(name, payload as AssetFilePayload) : enqueue(name, payload as AssetCheckPayload));

/** Whether it was sent. The row says what was asked, so a queue that is away loses nothing: the author is told, and asks again. */
async function sent(deps: AssetFileDeps, name: 'asset-file' | 'asset-check', payload: AssetFilePayload | AssetCheckPayload): Promise<boolean> {
    try {
        await send(deps, name, payload);
        return true;
    } catch (err) {
        const { name: kind, code } = safeErrorMeta(err);
        logger.error('game_asset.not_sent', { component: 'asset-files', job: name, workspaceId: payload.workspaceId, code: code ?? kind });
        return false;
    }
}

// ─── What the author asks for ──────────────────────────────────────

/**
 * HOW A FILE MAY BE NAMED (14.6). Where a shell stands round the application its own dialog chose the file, and the
 * request brings that dialog's one-use handle: a typed path is refused there (400 PATH_NOT_TAKEN), since any page script
 * could write one. Where there is no shell the typed path is the only road, and a handle is refused (HANDLE_NOT_TAKEN):
 * nothing could have issued it. A path's name also says what the file is, so a model in a format that is not read, and a
 * loose picture or a sky asked for an engine, are refused here, before anything is written; of a handle the tool host
 * asks the same of the name it stands for.
 */
export function assertFilesAskable(files: readonly AskedFile[], shell: boolean): void {
    for (const [index, f] of files.entries()) {
        if ('handle' in f) {
            if (!shell) throw new ValidationError('No file dialog of the application gave that.', { reason: 'HANDLE_NOT_TAKEN', index });
            continue;
        }
        if (shell) throw new ValidationError('Choose the file in the dialog.', { reason: 'PATH_NOT_TAKEN', index });
        const clean = cleanRootPath(f.path);
        if (!clean.ok) throw new ValidationError('That is not a file this computer could have.', { reason: 'PATH_INVALID', problem: clean.problem, index });
        const named = intakeKindOf(clean.path);
        if (!named.ok) throw new ValidationError('That kind of file is not read here.', { reason: named.reason, index });
        if (named.kind.is !== 'MODEL' && f.role !== LOOSE_ROLE) throw new ValidationError('A picture or a sky is what things are made from.', { reason: 'ROLE_NOT_FOR_FILE', index });
    }
}

/** Files to become the next version. What was asked before and not begun gives way to it. */
export async function askForAssetFiles(ctx: WorkspaceRequestContext, bookId: string, assetId: string, input: unknown, deps: AssetFileDeps = {}): Promise<void> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const read = assetAskInput.safeParse(input);
    if (!read.success) throw new ValidationError('That is not a list of files to add.', { reason: 'INVALID' });
    const ask = read.data;
    assertFilesAskable(ask.files, deps.shell ?? hasShell());
    await runInWorkspaceContext(ctx, async (db) => {
        await requireWritableGame(db, ctx, bookId);
        await GameAssetRepository.lock(db, assetId);
        const asset = await requireAsset(db, ctx, bookId, assetId);
        if (asset.state === 'RETIRED') throw refusal('ASSET_RETIRED');
        if (ask.parentVersion !== null && !(await GameAssetVersionRepository.findByNumber(db, ctx.workspaceId, bookId, assetId, ask.parentVersion))) throw new ValidationError('There is no such version to have made it from.', { reason: 'PARENT_UNKNOWN' });
        if (!(await GameAssetRepository.askFor(db, ctx.workspaceId, assetId, { ask: assetAskForStorage(ask), askedById: ctx.userId, askedAt: await GameAssetRepository.now(db) }))) throw new ConflictError('Other files of this asset are being read.', { reason: 'FILES_BEING_READ' });
        await writeTrail(db, ctx, [{ action: 'GAME_ASSET_FILES_ASKED', entityType: 'GameAsset', entityId: assetId, details: { bookId, files: ask.files.length, origin: ask.origin } }]);
    });
    if (await sent(deps, 'asset-file', { workspaceId: ctx.workspaceId, assetId, userId: ctx.userId })) return;
    await runInWorkspaceContext(ctx, (db) => GameAssetRepository.refuseAsk(db, ctx.workspaceId, assetId, 'WAITING', { reason: 'NOT_SENT', file: null }));
}

/**
 * Write what is asked on the asset's row, sanitised: false when other files of it are being read. Here, with the other
 * writes of the column (the sanitiser guard), for the two callers 14.6 added: a folder's confirmation, and the host's own
 * ask for what it fetched from the library.
 */
export const askInTx = async (db: PrismaTx, workspaceId: string, assetId: string, ask: AssetAsk, askedById: string): Promise<boolean> =>
    GameAssetRepository.askFor(db, workspaceId, assetId, { ask: assetAskForStorage(ask), askedById, askedAt: await GameAssetRepository.now(db) });

/** It became a version: nothing is asked any more. Here, with the other write of the column (the sanitiser guard). */
export const forgetAskInTx = (db: PrismaTx, workspaceId: string, assetId: string): Promise<void> => GameAssetRepository.clearAsk(db, workspaceId, assetId);

/** False when the queue could not be reached: the version waits, and the button stands. */
export async function askForAssetCheck(ctx: WorkspaceRequestContext, bookId: string, assetId: string, versionId: string, deps: AssetFileDeps = {}): Promise<{ sent: boolean }> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    await runInWorkspaceContext(ctx, async (db) => {
        await requireWritableGame(db, ctx, bookId);
        await requireAsset(db, ctx, bookId, assetId);
        const version = await GameAssetVersionRepository.find(db, ctx.workspaceId, bookId, versionId);
        if (!version || version.assetId !== assetId) throw new NotFoundError('Version not found.');
        if (version.state !== 'REGISTERED') throw new ConflictError('This version is not waiting to be checked.', { reason: 'NOT_WAITING', state: version.state });
    });
    return { sent: await sent(deps, 'asset-check', { workspaceId: ctx.workspaceId, bookId, versionId, userId: ctx.userId }) };
}
