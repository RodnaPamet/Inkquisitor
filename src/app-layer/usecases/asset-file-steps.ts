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
import type { AssetCheckPayload, AssetErrandPayload, AssetFilePayload, AssetPreviewPayload } from '@/app-layer/jobs/types';
import { GameAssetRepository, GameAssetVersionRepository } from '@/app-layer/repositories/game-asset.repository';
import { WorkspaceRepository } from '@/app-layer/repositories/workspace.repository';
import { AssetVersionInput } from '@/app-layer/schemas/assets';
import { AppError } from '@/lib/errors/types';
import { isAskReason, type AskReason, type AssetAsk } from '@/lib/game/asset/ask';
import type { AssetContent, CheckResult } from '@/lib/game/asset/schema';
import type { VersionState } from '@/lib/game/asset/states';
import { storedAsk, storedManifest } from '@/lib/game/asset/storage';
import type { IntakeFormat } from '@/lib/game/asset/intake/kinds';
import type { AssetFileKind } from '@/lib/game/asset/vocabulary';
import { writeTrail } from './agent-run-common';
import { askInTx, forgetAskInTx } from './asset-files';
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
    /** What it is kept as (14.6). */
    readonly format: IntakeFormat;
}

/** Where bytes of this game are already: the asset, by its key, the version and the file's name in it. */
export interface HeldAt {
    readonly assetId: string;
    readonly key: string;
    readonly version: number;
    readonly path: string;
}
/** What was recorded of where a file came from, as one text to compare: its licence, its maker and its address. Never shown. */
export const cameFromKey = (from: { licence: string | null; author: string | null; sourceUrl: string | null }): string => JSON.stringify([from.licence, from.author, from.sourceUrl]);
/** Versions read for one such list. A game with more says so (`cut`), and what it did not read is not called new. */
export const FILES_OF_GAME_VERSIONS_MAX = 5_000;
const VERSIONS_A_PAGE = 100;

/**
 * Every file of a game's versions by its hash (14.6): the oldest version that holds each. Read a page at a time, each in a
 * transaction of its own, under the host's scope: a manifest is decrypted, and nothing of it leaves but ids, keys and paths
 * of ours.
 */
export async function filesOfGame(workspaceId: string, bookId: string): Promise<{ held: Map<string, HeldAt>; recorded: Map<string, Set<string>>; cut: boolean }> {
    const held = new Map<string, HeldAt>();
    /** Under each hash, what every version that holds it recorded of where it came from (`cameFromKey`). */
    const recorded = new Map<string, Set<string>>();
    const keys = new Map<string, string>();
    let after: string | null = null;
    for (let read = 0; read < FILES_OF_GAME_VERSIONS_MAX; ) {
        const page: Array<{ id: string; assetId: string; number: number; manifest: string }> = await inHostScope(workspaceId, async (db) => {
            const rows = await GameAssetVersionRepository.pageOfBook(db, workspaceId, bookId, after, VERSIONS_A_PAGE);
            for (const assetId of new Set(rows.map((r) => r.assetId))) if (!keys.has(assetId)) keys.set(assetId, (await GameAssetRepository.find(db, workspaceId, bookId, assetId))?.key ?? '');
            return rows;
        });
        for (const row of page) {
            const at = { assetId: row.assetId, key: keys.get(row.assetId) ?? '', version: row.number };
            const manifest = storedManifest(row.manifest);
            for (const r of manifest?.representations ?? []) {
                recorded.set(r.sha256, (recorded.get(r.sha256) ?? new Set()).add(cameFromKey(manifest!)));
                const had = held.get(r.sha256);
                if (!had || (had.assetId === at.assetId && had.version > at.version)) held.set(r.sha256, { ...at, path: r.path });
            }
        }
        read += page.length;
        if (page.length < VERSIONS_A_PAGE) return { held, recorded, cut: false };
        after = page[page.length - 1]!.id;
    }
    return { held, recorded, cut: true };
}
/** The files are in place: they become the asset's next version, and what was asked is done with. The version's id, or why not. */
export async function registerAssetFiles(of: AssetFilePayload, errand: Extract<AssetFilesErrand, { ok: true }>, copied: readonly CopiedFile[], kind: AssetFileKind): Promise<{ versionId: string } | { no: AskReason }> {
    const { ask, bookId } = errand;
    const representations = copied.map((c, i) => ({ role: ask.files[i]!.role, ...c }));
    const files = { kind, representations, recipe: null };
    // What was got is one file, or it is several and no one hash is the download's.
    const from = ask.origin === 'EDITED' ? { origin: ask.origin, parentVersion: ask.parentVersion } : { origin: ask.origin, licence: ask.licence, author: ask.author, sourceUrl: ask.sourceUrl, obtainedAt: ask.obtainedAt, parentVersion: ask.parentVersion, sourceSha256: ask.origin === 'LIBRARY' ? ask.fetchedSha256 : copied.length === 1 ? copied[0]!.sha256 : null };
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

// ─── Errands (14.6) ──────────────────────────────

/** Whether the person who asked may still have work done on this game. */
export async function errandStanding(of: AssetErrandPayload): Promise<'WORKSPACE_DELETED' | 'NOT_PERMITTED' | 'BOOK_READ_ONLY' | null> {
    return inHostScope(of.workspaceId, async (db) => {
        if (!(await WorkspaceRepository.isLive(db, of.workspaceId))) return 'WORKSPACE_DELETED';
        const now = await memberNow(db, of.workspaceId, of.bookId, of.userId);
        // Listing a folder and searching a library write nothing in the game: a read-only one may still be looked at.
        return 'no' in now && now.no !== 'BOOK_READ_ONLY' ? now.no : null;
    });
}

/** The assets of a game that can take files, by their keys: what a file of a folder may be called after. */
export const assetKeysOfGame = (of: AssetErrandPayload): Promise<Array<{ assetId: string; key: string }>> =>
    inHostScope(of.workspaceId, async (db) => (await GameAssetRepository.list(db, of.workspaceId, of.bookId, ASSET_KEYS_READ_MAX)).filter((a) => a.state !== 'RETIRED' && a.elementId !== null).map((a) => ({ assetId: a.id, key: a.key })));
const ASSET_KEYS_READ_MAX = 1_000;

/**
 * Files the host fetched from the free library, asked for as the asset's next version in the name of the person who
 * pressed the button: the same row and the same rules as files a person named (`askForAssetFiles`), written here because
 * only the host knows where it put them. The day is the database's.
 */
export async function askFromLibrary(of: AssetErrandPayload, assetId: string, files: AssetAsk['files'], from: { licence: string; author: string | null; sourceUrl: string; fetchedSha256: string }): Promise<{ ok: true } | { no: AskReason }> {
    return inHostScope(of.workspaceId, async (db) => {
        const now = await memberNow(db, of.workspaceId, of.bookId, of.userId);
        if ('no' in now) return { no: now.no };
        await GameAssetRepository.lock(db, assetId);
        const asset = await GameAssetRepository.find(db, of.workspaceId, of.bookId, assetId);
        if (!asset || asset.state === 'RETIRED' || asset.elementId === null) return { no: 'ASSET_RETIRED' };
        const at = await GameAssetRepository.now(db);
        const ask: AssetAsk = { files, origin: 'LIBRARY', ...from, obtainedAt: at.toISOString().slice(0, 10), parentVersion: null };
        if (!(await askInTx(db, of.workspaceId, assetId, ask, of.userId))) return { no: 'FILES_BEING_READ' };
        await writeTrail(db, now.ctx, [{ action: 'GAME_ASSET_FILES_ASKED', entityType: 'GameAsset', entityId: assetId, details: { bookId: of.bookId, files: files.length, origin: ask.origin, from: 'POLYHAVEN' } }]);
        return { ok: true };
    });
}
