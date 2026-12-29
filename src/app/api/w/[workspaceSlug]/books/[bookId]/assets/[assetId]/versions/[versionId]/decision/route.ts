/**
 * POST …/versions/:versionId/decision (Phase 14.1; `game.run`): approve a version, ask for another, or turn it down. Body:
 * `{ decision, sha256, shareAlikeSeen? }`, the hash as the page showed it. 409 with an `AssetRefusal` when it cannot be.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { decideAssetVersion } from '@/app-layer/usecases/game-assets';

type Params = { workspaceSlug: string; bookId: string; assetId: string; versionId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.run', async (req, { params }, ctx) => NextResponse.json({ version: await decideAssetVersion(ctx, params.bookId, params.assetId, params.versionId, await readJsonBody(req)) })),
);
