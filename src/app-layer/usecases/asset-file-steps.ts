/**
 * AN ASSET'S FILES (Phase 14.1, D77), the tool host's side: nothing the web server serves reaches this module
 * (`tests/guards/tool-host-stays-local.test.ts`). What the author asks for is `asset-files.ts`'s.
 *
 *   takeAssetFiles, refuseAssetFiles, registerAssetFiles   before the host copies, and after
 *   takeAssetCheck, settleAssetCheck, giveBackAssetCheck   the same for the checks
 *   takeAssetPreview                                       before a preview is made (14.5); it is kept on the disk alone
 *   settleAssetsLeftBehind                                 what a host that died was reading or checking
 *
 * WHO MAY was asked of the request, and is asked again of the person who asked, as they stand when the host begins and when
 * it registers. No transaction is open while a file is copied or checked.
 */
import type { AssetCheckPayload, AssetFilePayload, AssetPreviewPayload } from '@/app-layer/jobs/types';
import { GameAssetRepository, GameAssetVersionRepository } from '@/app-layer/repositories/game-asset.repository';
import { WorkspaceRepository } from '@/app-layer/repositories/workspace.repository';
import { AssetVersionInput } from '@/app-layer/schemas/assets';
import { AppError } from '@/lib/errors/types';
import { isAskReason, type AskReason, type AssetAsk } from '@/lib/game/asset/ask';
import type { AssetContent, CheckResult } from '@/lib/game/asset/schema';
import type { VersionState } from '@/lib/game/asset/states';
import { storedAsk, storedManifest } from '@/lib/game/asset/storage';
import type { AssetFileKind } from '@/lib/game/asset/vocabulary';
import { writeTrail } from './agent-run-common';
import { forgetAskInTx } from './asset-files';
import { claimAssetCheckInTx, giveBackAssetCheckInTx, registerAssetVersionInTx, releaseLostAssetChecksInTx, settleAssetCheckInTx, type AssetCheckClaim } from './game-assets';
import { inHostScope, memberNow } from './tool-call-steps';

// ─── The files ───────────────────────────────────

export type AssetFilesErrand = { ok: true; bookId: string; key: string; ask: AssetAsk } | { ok: false; why: 'WORKSPACE_DELETED' | 'NOTHING_ASKED' | AskReason };

/** Begin on what was asked, for the person who asked. A refusal is written down for the page as it is answered. */
export async function takeAssetFiles(of: AssetFilePayload): Promise<AssetFilesErrand> {
    const { workspaceId, assetId } = of;
    return inHostScope(workspaceId, async (db): Promise<AssetFilesErrand> => {
        if (!(await WorkspaceRepository.isLive(db, workspaceId))) return { ok: false, why: 'WORKSPACE_DELETED' };
        await GameAssetRepository.lock(db, assetId);
        const row = await GameAssetRepository.findAsk(db, workspaceId, assetId);
        // Asked twice, by two people: the second one's job finds what it was sent for gone, or the other's in its place.
        if (!row || row.askState !== 'WAITING' || row.askedById !== of.userId) return { ok: false, why: 'NOTHING_ASKED' };
        const now = await memberNow(db, workspaceId, row.bookId, of.userId);
        const ask = row.ask && storedAsk(row.ask);
        const no: AskReason | null = 'no' in now ? now.no : ask ? null : 'COULD_NOT_COPY';
        if (no !== null || !ask) {
            await GameAssetRepository.refuseAsk(db, workspaceId, assetId, 'WAITING', { reason: no ?? 'COULD_NOT_COPY', file: null });
            return { ok: false, why: no ?? 'COULD_NOT_COPY' };
        }
        return (await GameAssetRepository.claimAsk(db, workspaceId, assetId)) ? { ok: true, bookId: row.bookId, key: row.key, ask } : { ok: false, why: 'NOTHING_ASKED' };
    });
}

export const refuseAssetFiles = (of: AssetFilePayload, reason: AskReason, file: number | null = null): Promise<boolean> =>
    inHostScope(of.workspaceId, (db) => GameAssetRepository.refuseAsk(db, of.workspaceId, of.assetId, 'READING', { reason, file }));

export interface CopiedFile {
    readonly path: string;
    readonly sha256: string;
    readonly bytes: number;
}
/** The files are in place: they become the asset's next version, and what was asked is done with. The version's id, or why not. */
export async function registerAssetFiles(of: AssetFilePayload, errand: Extract<AssetFilesErrand, { ok: true }>, copied: readonly CopiedFile[], kind: AssetFileKind): Promise<{ versionId: string } | { no: AskReason }> {
    const { ask, bookId } = errand;
    const representations = copied.map((c, i) => ({ role: ask.files[i]!.role, format: 'glb' as const, ...c }));
    const files = { kind, representations, recipe: null };
    // What was got is one file, or it is several and no one hash is the download's.
    const from = ask.origin === 'EDITED' ? { origin: ask.origin, parentVersion: ask.parentVersion } : { origin: ask.origin, licence: ask.licence, author: ask.author, sourceUrl: ask.sourceUrl, obtainedAt: ask.obtainedAt, parentVersion: ask.parentVersion, sourceSha256: copied.length === 1 ? copied[0]!.sha256 : null };
    try {
        return await inHostScope(of.workspaceId, async (db) => {
            const now = await memberNow(db, of.workspaceId, bookId, of.userId);
            if ('no' in now) return { no: now.no };
            const { version, trail } = await registerAssetVersionInTx(db, now.ctx, bookId, of.assetId, AssetVersionInput.parse({ ...files, ...from }));
            await forgetAskInTx(db, of.workspaceId, of.assetId);
            await writeTrail(db, now.ctx, trail);
            return { versionId: version.id };
        });
    } catch (err) {
        const reason = err instanceof AppError ? (err.details as { reason?: unknown } | undefined)?.reason : undefined;
        if (isAskReason(reason)) return { no: reason };
        throw err;
    }
}

// ─── The checks ──────────────────────────────────

export type AssetCheckErrand = { ok: true; claim: AssetCheckClaim } | { ok: false; why: 'WORKSPACE_DELETED' | 'NOT_WAITING' | 'NOT_PERMITTED' | 'BOOK_READ_ONLY' };

export async function takeAssetCheck(of: AssetCheckPayload): Promise<AssetCheckErrand> {
    return inHostScope(of.workspaceId, async (db): Promise<AssetCheckErrand> => {
        if (!(await WorkspaceRepository.isLive(db, of.workspaceId))) return { ok: false, why: 'WORKSPACE_DELETED' };
        const now = await memberNow(db, of.workspaceId, of.bookId, of.userId);
        if ('no' in now) return { ok: false, why: now.no };
        const claim = await claimAssetCheckInTx(db, of.workspaceId, of.bookId, of.versionId);
        return claim ? { ok: true, claim } : { ok: false, why: 'NOT_WAITING' };
    });
}
export const settleAssetCheck = (workspaceId: string, claim: AssetCheckClaim, found: { checkSetVersion: number; content: AssetContent; results: readonly CheckResult[] }): Promise<Extract<VersionState, 'CHECKED' | 'CHECK_FAILED'> | null> =>
    inHostScope(workspaceId, (db) => settleAssetCheckInTx(db, workspaceId, claim, found));
export const giveBackAssetCheck = (workspaceId: string, claim: AssetCheckClaim): Promise<boolean> => inHostScope(workspaceId, (db) => giveBackAssetCheckInTx(db, workspaceId, claim));

/** Whether the file is still one of that version, and the person may still have work done on this computer. */
export async function takeAssetPreview(of: AssetPreviewPayload): Promise<{ ok: true } | { ok: false; why: 'WORKSPACE_DELETED' | 'NO_SUCH_FILE' | 'NOT_PERMITTED' | 'BOOK_READ_ONLY' }> {
    return inHostScope(of.workspaceId, async (db) => {
        if (!(await WorkspaceRepository.isLive(db, of.workspaceId))) return { ok: false, why: 'WORKSPACE_DELETED' };
        const now = await memberNow(db, of.workspaceId, of.bookId, of.userId);
        if ('no' in now) return { ok: false, why: now.no };
        const version = await GameAssetVersionRepository.find(db, of.workspaceId, of.bookId, of.versionId);
        const files = version && storedManifest(version.manifest)?.representations;
        return files?.some((r) => r.format === 'glb' && r.sha256 === of.sha256) ? { ok: true } : { ok: false, why: 'NO_SUCH_FILE' };
    });
}

/**
 * What a host that is gone was reading or checking, in one workspace: the author is told that their files were not taken in,
 * and the versions wait to be checked. Asked once, as a host starts: there is one host on a computer, so whatever is held
 * then is held by nobody.
 */
export async function settleAssetsLeftBehind(workspaceId: string): Promise<number> {
    return inHostScope(workspaceId, async (db) => (await GameAssetRepository.refuseLostAsks(db, workspaceId)) + (await releaseLostAssetChecksInTx(db, workspaceId, await GameAssetRepository.now(db))));
}
