/**
 * WHAT IS SHOWN OF AN ASSET'S FILES (Phase 14.5, D77), the page's side. Making one is the tool host's (`tool-host/assets.ts`).
 *
 *   getAssetPreviews       each GLB of a version, with what there is to show of it (`bible.view`)
 *   askForAssetPreview     have one made, or made again (`game.run`: it starts work on the author's computer)
 *   readAssetPreviewFile   the bytes of one file of a preview, by a name on its list (`bible.view`)
 *
 * NO ROW SAYS HOW IT STANDS: a preview is there, or its reason is, or nothing is (`preview-store.ts`). It is not part of the
 * version, so nothing here moves a hash anybody approves.
 */
import { z } from 'zod';
import type { AssetPreviewPayload } from '@/app-layer/jobs/types';
import { enqueue } from '@/app-layer/jobs/queue';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { GameAssetVersionRepository } from '@/app-layer/repositories/game-asset.repository';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { NotFoundError } from '@/lib/errors/types';
import { isSimplified, type PreviewList, type PreviewView } from '@/lib/game/asset/preview-list';
import { previewStands, readPreviewFile, readPreviewRecord } from '@/lib/game/asset/preview-store';
import type { AssetRepresentation } from '@/lib/game/asset/schema';
import { storedManifest } from '@/lib/game/asset/storage';
import { logger } from '@/lib/observability/logger';
import { safeErrorMeta } from '@/lib/observability/safe-error';
import { appDataRoot } from '@/lib/tools/app-data';
import { assertToolsOffered } from './agent-run-common';
import { requireGame } from './bible-common';
import { requireWritableGame } from './book-writability';

export interface AssetPreviewDeps {
    /** A test's; in service `appDataRoot()`. */
    appData?: string | null;
    send?: (payload: AssetPreviewPayload) => Promise<unknown>;
}

/** The files of one version of THIS game that can be shown. A version of another is not there. */
async function shownFilesOf(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, versionId: string): Promise<AssetRepresentation[]> {
    const version = await GameAssetVersionRepository.find(db, ctx.workspaceId, bookId, versionId);
    if (!version) throw new NotFoundError('Version not found.');
    return (storedManifest(version.manifest)?.representations ?? []).filter((r) => r.format === 'glb');
}
async function filesToRead(ctx: WorkspaceRequestContext, bookId: string, versionId: string): Promise<AssetRepresentation[]> {
    assertToolsOffered();
    await assertPermission(ctx, 'bible.view');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireGame(db, ctx, bookId);
        return shownFilesOf(db, ctx, bookId, versionId);
    });
}

function viewOf(list: PreviewList): Extract<PreviewView, { preview: 'READY' }>['list'] {
    const { open, levels, collision, materials, materialsUnnamed, shown } = list;
    return { open, levels, collision, materials, materialsUnnamed, shown };
}

export async function getAssetPreviews(ctx: WorkspaceRequestContext, bookId: string, versionId: string, { appData = appDataRoot() }: AssetPreviewDeps = {}): Promise<PreviewView[]> {
    const files = await filesToRead(ctx, bookId, versionId);
    const views: PreviewView[] = [];
    // One after the other: whether a preview stands is asked of every byte of it, and a version may have many files.
    for (const { path, role, sha256 } of files) {
        const kept = appData === null ? null : await readPreviewRecord(appData, bookId, sha256);
        const of = { path, role, sha256 };
        if (kept?.state === 'FAILED') views.push({ ...of, preview: 'FAILED', reason: kept.reason, at: kept.at });
        // One that lost a file, or holds a damaged one, is none: whoever asks has it made again.
        else if (!kept || !(await previewStands(appData!, bookId, sha256))) views.push({ ...of, preview: 'NONE' });
        else views.push({ ...of, preview: 'READY', list: viewOf(kept), simplified: isSimplified(kept) });
    }
    return views;
}

/** False when the queue could not be reached. The host makes nothing twice, so asking again does no harm. */
export async function askForAssetPreview(ctx: WorkspaceRequestContext, bookId: string, versionId: string, input: unknown, deps: AssetPreviewDeps = {}): Promise<{ sent: boolean }> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const { sha256 } = z.strictObject({ sha256: z.string().regex(/^[0-9a-f]{64}$/) }).parse(input);
    await runInWorkspaceContext(ctx, async (db) => {
        await requireWritableGame(db, ctx, bookId);
        if (!(await shownFilesOf(db, ctx, bookId, versionId)).some((r) => r.sha256 === sha256)) throw new NotFoundError('That version has no such file.');
    });
    const payload: AssetPreviewPayload = { workspaceId: ctx.workspaceId, bookId, versionId, sha256, userId: ctx.userId };
    try {
        await (deps.send ?? ((p: AssetPreviewPayload) => enqueue('asset-preview', p)))(payload);
        return { sent: true };
    } catch (err) {
        const { name, code } = safeErrorMeta(err);
        logger.error('game_asset.not_sent', { component: 'asset-previews', job: 'asset-preview', workspaceId: ctx.workspaceId, code: code ?? name });
        return { sent: false };
    }
}

/** `file` is looked for on the lists of this version's previews and joined to no path before it was found there. */
export async function readAssetPreviewFile(ctx: WorkspaceRequestContext, bookId: string, versionId: string, file: string, { appData = appDataRoot() }: AssetPreviewDeps = {}): Promise<{ bytes: Buffer; contentType: string }> {
    const files = await filesToRead(ctx, bookId, versionId);
    for (const { sha256 } of appData === null ? [] : files) {
        const kept = await readPreviewRecord(appData!, bookId, sha256);
        const found = kept?.state === 'READY' ? await readPreviewFile(appData!, bookId, kept, file) : null;
        if (found) return found;
    }
    throw new NotFoundError('There is no such file.');
}
