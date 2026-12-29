/**
 * POST …/versions/:versionId/check (Phase 14.1; `game.run`): check a version that waits, because its check was cut off or
 * nobody was there to make it. 202 with `sent`; 409 NOT_WAITING.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { askForAssetCheck } from '@/app-layer/usecases/asset-files';

type Params = { workspaceSlug: string; bookId: string; assetId: string; versionId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.run', async (_req, { params }, ctx) => NextResponse.json(await askForAssetCheck(ctx, params.bookId, params.assetId, params.versionId), { status: 202 })),
);
