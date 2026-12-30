/**
 * GET, PUT …/tools/library (Phase 14.6; `game.run`): whether this computer may ask the one free library (Poly Haven) for
 * this workspace. Off until somebody turns it on; PUT `{ on }`. A setting of this computer, kept on its disk. 404 where
 * the tools are not offered.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getAssetLibrary, setAssetLibrary } from '@/app-layer/usecases/asset-errands';

type Params = { workspaceSlug: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('game.run', async (_req, _params, ctx) => {
        return NextResponse.json(await getAssetLibrary(ctx), { headers: { 'cache-control': 'no-store' } });
    }),
);

export const PUT = withApiErrorHandling(
    requirePermission<Params>('game.run', async (req, _params, ctx) => {
        return NextResponse.json(await setAssetLibrary(ctx, await readJsonBody(req)));
    }),
);
