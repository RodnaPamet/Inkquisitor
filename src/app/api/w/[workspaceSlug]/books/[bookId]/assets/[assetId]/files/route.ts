/**
 * POST …/assets/:assetId/files (Phase 14.1; `game.run`): files on this computer to become the asset's next version, by
 * their full paths and with where they came from. PATHS, NEVER BYTES: nothing is uploaded, and the tool host copies them.
 * 202, and the asset says what became of it. 400 PATH_INVALID (`problem`, `index`), NOT_A_GLB, PARENT_UNKNOWN; 409
 * FILES_BEING_READ, ASSET_RETIRED.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { askForAssetFiles } from '@/app-layer/usecases/asset-files';

type Params = { workspaceSlug: string; bookId: string; assetId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.run', async (req, { params }, ctx) => {
        await askForAssetFiles(ctx, params.bookId, params.assetId, await readJsonBody(req));
        return NextResponse.json({ asked: true }, { status: 202 });
    }),
);
