/**
 * GET …/assets/errands/:errandId (Phase 14.6; `game.run`): what became of something that was asked, for the person who
 * asked it alone: waiting, done with its answer (a folder's list, the library's results, what was brought in), or refused
 * with the code of why. 404 for anybody else's, and for one that is gone.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getAssetErrand } from '@/app-layer/usecases/asset-errands';

type Params = { workspaceSlug: string; bookId: string; errandId: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('game.run', async (_req, { params }, ctx) => {
        return NextResponse.json({ errand: await getAssetErrand(ctx, params.bookId, params.errandId) }, { headers: { 'cache-control': 'no-store' } });
    }),
);
