/** GET …/assets/:assetId/versions/:versionId (Phase 14.1; `bible.view`): one version, its checks and what each engine makes of it. */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getGameAssetVersion } from '@/app-layer/usecases/game-assets';

type Params = { workspaceSlug: string; bookId: string; assetId: string; versionId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('bible.view', async (_req, { params }, ctx) => NextResponse.json({ version: await getGameAssetVersion(ctx, params.bookId, params.assetId, params.versionId) })));
