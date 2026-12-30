/**
 * GET …/assets/versions/:versionId/preview (Phase 14.5; `bible.view`): what there is to show of each file of a version.
 * POST (`game.run`), `{ sha256 }`: have one made. 202 with `sent`. Another game's version is a 404.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { askForAssetPreview, getAssetPreviews } from '@/app-layer/usecases/asset-previews';

type Params = { workspaceSlug: string; bookId: string; versionId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('bible.view', async (_req, { params }, ctx) => NextResponse.json({ files: await getAssetPreviews(ctx, params.bookId, params.versionId) })));
export const POST = withApiErrorHandling(
    requirePermission<Params>('game.run', async (req, { params }, ctx) => NextResponse.json(await askForAssetPreview(ctx, params.bookId, params.versionId, await readJsonBody(req)), { status: 202 })),
);
