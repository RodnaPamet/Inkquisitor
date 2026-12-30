/**
 * GET …/assets/credits (Phase 14.6; `bible.view`): `CREDITS.md`, every approved asset of the game with its maker, licence,
 * address and day as they were recorded. Made on each request from the rows; nothing is stored. 404 where the tools are
 * not offered, and for a book that is no game.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { contentDispositionHeader } from '@/lib/http/content-disposition';
import { requirePermission } from '@/lib/security/permission-middleware';
import { exportAssetCredits } from '@/app-layer/usecases/asset-credits';

type Params = { workspaceSlug: string; bookId: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('bible.view', async (_req, { params }, ctx) => {
        const file = await exportAssetCredits(ctx, params.bookId);
        return new NextResponse(new Uint8Array(file.bytes), { status: 200, headers: { 'content-type': file.contentType, 'content-disposition': contentDispositionHeader(file.fileName), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
    }),
);
