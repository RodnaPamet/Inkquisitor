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
import { ASKED_ENDING, assetAskSchema } from '@/lib/game/asset/ask';
import { assetAskForStorage } from '@/lib/game/asset/storage';
import { logger } from '@/lib/observability/logger';
import { safeErrorMeta } from '@/lib/observability/safe-error';
import { cleanRootPath } from '@/lib/tools/root-path';
import { assertToolsOffered, writeTrail } from './agent-run-common';
import { requireWritableGame } from './book-writability';
import { refusal, requireAsset } from './game-assets';

export interface AssetFileDeps {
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

/** Files to become the next version. What was asked before and not begun gives way to it. */
export async function askForAssetFiles(ctx: WorkspaceRequestContext, bookId: string, assetId: string, input: unknown, deps: AssetFileDeps = {}): Promise<void> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const ask = assetAskSchema.parse(input);
    for (const [index, f] of ask.files.entries()) {
        const clean = cleanRootPath(f.path);
        if (!clean.ok) throw new ValidationError('That is not a file this computer could have.', { reason: 'PATH_INVALID', problem: clean.problem, index });
        if (!clean.path.toLowerCase().endsWith(ASKED_ENDING)) throw new ValidationError('Only GLB files are read.', { reason: 'NOT_A_GLB', index });
    }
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
