/**
 * POST …/assets/errands (Phase 14.6; `game.run`): something for the part of the application that works with files to do,
 * and to answer under an id: `{ do: 'FOLDER', path, handle }` lists a folder and copies nothing (a typed path where there
 * is no shell, the dialog's handle where there is one: 400 PATH_NOT_TAKEN, HANDLE_NOT_TAKEN, PATH_INVALID);
 * `{ do: 'LIBRARY_SEARCH', kind, word }` and `{ do: 'LIBRARY_BRING', assetId, kind, id, size }` ask the free library, and
 * are 409 LIBRARY_OFF until it is turned on. 202 `{ errandId, sent }`.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { askAssetErrand } from '@/app-layer/usecases/asset-errands';

type Params = { workspaceSlug: string; bookId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.run', async (req, { params }, ctx) => {
        return NextResponse.json(await askAssetErrand(ctx, params.bookId, await readJsonBody(req)), { status: 202 });
    }),
);
