/**
 * …/books/:bookId/assets (Phase 14.1, D77): a game's asset entries, and what was planned for each.
 *
 *   GET    `bible.view`
 *   POST   `{ elementId, key?, budgetClass?, targetProfiles? }`, `game.run`. 400 ASSET_TYPE_MISSING, 409 KEY_TAKEN
 *
 * A 404 for a novel, and for whoever asks while the tools are not offered.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getAssetList } from '@/app-layer/usecases/asset-page';
import { createGameAsset } from '@/app-layer/usecases/game-assets';

type Params = { workspaceSlug: string; bookId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('bible.view', async (_req, { params }, ctx) => NextResponse.json(await getAssetList(ctx, params.bookId))));

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.run', async (req, { params }, ctx) => NextResponse.json({ asset: await createGameAsset(ctx, params.bookId, await readJsonBody(req)) }, { status: 201 })),
);
