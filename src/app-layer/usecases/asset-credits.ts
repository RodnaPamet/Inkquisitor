/**
 * "DOWNLOAD THE CREDITS" (Phase 14.6; `bible.view`): `CREDITS.md` of a game's approved assets (`credits.ts`). Read from the
 * rows alone, a page of versions at a time, each in a transaction of its own; nothing is stored, and no tool is started.
 * One audit row of counts. What was recorded is the maker's name and an address, so a collaborator who can read the game
 * can read it; nothing of the author's own disk is in it.
 */
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { GameAssetRepository, GameAssetVersionRepository } from '@/app-layer/repositories/game-asset.repository';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { creditsFile, type CreditedAsset } from '@/lib/game/asset/credits';
import { LICENCES, type LicenceTable } from '@/lib/game/asset/licences';
import { storedManifest } from '@/lib/game/asset/storage';
import { assertToolsOffered, writeTrail } from './agent-run-common';
import { requireGame } from './bible-common';

/** One approved version an asset, so this is as many assets. A game with more says so in the file. */
export const CREDITS_ASSETS_MAX = 2_000;
const A_PAGE = 100;
export const CREDITS_FILE_NAME = 'CREDITS.md';

export async function exportAssetCredits(ctx: WorkspaceRequestContext, bookId: string, { licences = LICENCES }: { licences?: LicenceTable } = {}): Promise<{ bytes: Buffer; fileName: string; contentType: string }> {
    assertToolsOffered();
    await assertPermission(ctx, 'bible.view');
    const keys = await runInWorkspaceContext(ctx, async (db) => {
        await requireGame(db, ctx, bookId);
        return new Map((await GameAssetRepository.list(db, ctx.workspaceId, bookId, CREDITS_ASSETS_MAX)).map((a) => [a.id, a.key]));
    });
    const assets: CreditedAsset[] = [];
    let after: string | null = null;
    let cut = false;
    for (;;) {
        const page: Array<{ id: string; assetId: string; number: number; manifest: string }> = await runInWorkspaceContext(ctx, (db) => GameAssetVersionRepository.pageOfBook(db, ctx.workspaceId, bookId, after, A_PAGE, 'APPROVED'));
        for (const row of page) {
            const manifest = storedManifest(row.manifest);
            const key = keys.get(row.assetId);
            // One that this version of the application cannot read is not guessed at; it is counted as left out.
            if (!manifest || key === undefined) cut = true;
            else assets.push({ key, version: row.number, origin: manifest.origin, licence: manifest.licence, author: manifest.author, sourceUrl: manifest.sourceUrl, obtainedAt: manifest.obtainedAt });
        }
        if (page.length < A_PAGE) break;
        after = page[page.length - 1]!.id;
        if (assets.length >= CREDITS_ASSETS_MAX) {
            cut = true;
            break;
        }
    }
    const bytes = Buffer.from(creditsFile(assets, licences, { cut }), 'utf8');
    await runInWorkspaceContext(ctx, (db) => writeTrail(db, ctx, [{ action: 'GAME_ASSET_CREDITS_EXPORTED', entityType: 'Book', entityId: bookId, details: { assets: assets.length, cut } }]));
    return { bytes, fileName: CREDITS_FILE_NAME, contentType: 'text/markdown; charset=utf-8' };
}
