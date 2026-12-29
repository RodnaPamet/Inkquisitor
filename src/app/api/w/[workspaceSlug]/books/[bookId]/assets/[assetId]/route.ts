/**
 * …/assets/:assetId (Phase 14.1): one asset.
 *
 *   GET     with its versions, the newest and the approved one, and what was asked to be added (`bible.view`)
 *   PATCH   `{ baseVersion, state?, budgetClass?, targetProfiles? }`, `game.run`. 409 VERSION_CONFLICT, ASSET_LOCKED,
 *           ASSET_RETIRED
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getGameAsset, updateGameAsset } from '@/app-layer/usecases/game-assets';

type Params = { workspaceSlug: string; bookId: string; assetId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('bible.view', async (_req, { params }, ctx) => NextResponse.json(await getGameAsset(ctx, params.bookId, params.assetId))));

export const PATCH = withApiErrorHandling(
    requirePermission<Params>('game.run', async (req, { params }, ctx) => NextResponse.json({ asset: await updateGameAsset(ctx, params.bookId, params.assetId, await readJsonBody(req)) })),
);
