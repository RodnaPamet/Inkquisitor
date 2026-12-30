/**
 * POST …/assets/errands/:errandId/confirm (Phase 14.6; `game.run`): the one confirmation of a folder's list. Body:
 * `{ files: [{ index, assetId, role }], licence, author, sourceUrl, obtainedAt }`. Each chosen file becomes part of the
 * next version of the asset named for it; nothing is copied by this request. 400 FILE_NOT_OFFERED (`index`),
 * ROLE_NOT_FOR_FILE, TOO_MANY_FOR_ONE_ASSET; 409 LIST_NOT_READY. 202 with what each asset answered.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { confirmAssetFolder } from '@/app-layer/usecases/asset-errands';

type Params = { workspaceSlug: string; bookId: string; errandId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.run', async (req, { params }, ctx) => {
        return NextResponse.json(await confirmAssetFolder(ctx, params.bookId, params.errandId, await readJsonBody(req)), { status: 202 });
    }),
);
