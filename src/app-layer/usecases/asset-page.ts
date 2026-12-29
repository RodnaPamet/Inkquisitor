/**
 * What the Assets page reads (Phase 14.1): the game's asset entries, what was planned for each, and the asset to open on.
 * A 404 while the tools are not offered and for a novel, whoever asks. Whoever reads the game reads this (`bible.view`);
 * adding a file and deciding is `game.run`, and only those see where a file was on the author's computer.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { BibleElementRepository } from '@/app-layer/repositories/bible.repository';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { CHECK_LIMITS } from '@/lib/game/asset/check-limits';
import { LICENCES, type LicenceChoice } from '@/lib/game/asset/licences';
import { ASSETS_PER_GAME_LISTED_MAX } from '@/lib/game/asset/vocabulary';
import { assertToolsOffered } from './agent-run-common';
import { requireGame } from './bible-common';
import { bookEditAccess } from './book-writability';
import { getGameAsset, listGameAssets, type AssetDetail, type AssetListItem } from './game-assets';

export interface AssetList {
    /** The ASSET entries, by name. */
    entries: Array<{ id: string; name: string }>;
    entriesTruncated: boolean;
    assets: AssetListItem[];
    truncated: boolean;
}
export interface AssetsPageData {
    book: { id: string; title: string };
    list: AssetList;
    open: AssetDetail | null;
    /** `game.run`, in a game that is not read-only. */
    canRun: boolean;
    licences: LicenceChoice[];
    budgetClasses: string[];
    /** What the form's day starts at. */
    today: string;
}

export async function getAssetList(ctx: WorkspaceRequestContext, bookId: string): Promise<AssetList> {
    const { assets, truncated } = await listGameAssets(ctx, bookId);
    const rows = await runInWorkspaceContext(ctx, (db) => BibleElementRepository.page(db, ctx.workspaceId, bookId, { kinds: ['ASSET'], take: ASSETS_PER_GAME_LISTED_MAX + 1 }));
    return { entries: rows.slice(0, ASSETS_PER_GAME_LISTED_MAX).map(({ id, name }) => ({ id, name })), entriesTruncated: rows.length > ASSETS_PER_GAME_LISTED_MAX, assets, truncated };
}

export async function getAssetsPage(ctx: WorkspaceRequestContext, bookId: string): Promise<AssetsPageData> {
    assertToolsOffered();
    await assertPermission(ctx, 'bible.view');
    const { id, title } = await runInWorkspaceContext(ctx, (db) => requireGame(db, ctx, bookId));
    const list = await getAssetList(ctx, bookId);
    const first = list.assets.find((a) => a.state !== 'RETIRED');
    return {
        book: { id, title },
        list,
        open: first ? await getGameAsset(ctx, bookId, first.id) : null,
        canRun: ctx.permissions.game.run && (await bookEditAccess(ctx, bookId)).canEdit,
        licences: LICENCES.choices,
        budgetClasses: [...CHECK_LIMITS.budgetClasses],
        today: new Date().toISOString().slice(0, 10),
    };
}
