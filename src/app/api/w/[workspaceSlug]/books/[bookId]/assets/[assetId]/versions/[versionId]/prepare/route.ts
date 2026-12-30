/**
 * …/assets/:assetId/versions/:versionId/prepare (Phase 14.4; `game.run`): a model made ready for its engines, in Blender.
 *
 *   GET    whether this version can be, whether an engine wants smaller versions, and how the last run stands
 *   POST   `{ projectLinkId, sha256, steps }`: start a run that makes the asset's next version of it. Nothing in the linked
 *          folder is changed. 409 with why it cannot be (VERSION_CHANGED, RIGGED_MODEL, LEVELS_NOT_ASKED, …), and what
 *          starting a run says
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getAssetPreparing, startAssetPreparing } from '@/app-layer/usecases/asset-prepare';

type Params = { workspaceSlug: string; bookId: string; assetId: string; versionId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('game.run', async (_req, { params }, ctx) => NextResponse.json(await getAssetPreparing(ctx, params.bookId, params.assetId, params.versionId))));

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.run', async (req, { params }, ctx) => NextResponse.json({ run: await startAssetPreparing(ctx, params.bookId, params.assetId, params.versionId, await readJsonBody(req)) }, { status: 201 })),
);
