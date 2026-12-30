/**
 * GET …/assets/library/pictures/:id (Phase 14.6; `game.run`): the small picture of one result of the free library. This
 * server fetches it from the library's own host and hands it on, so the page's policy names no host of theirs. Always a
 * PNG, by its own first bytes; 409 LIBRARY_OFF while the library is off, and then nothing was asked of anybody.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { readLibraryPicture } from '@/app-layer/usecases/asset-errands';

type Params = { workspaceSlug: string; bookId: string; id: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('game.run', async (req, { params }, ctx) => {
        const bytes = await readLibraryPicture(ctx, params.bookId, params.id, req.signal);
        return new NextResponse(new Uint8Array(bytes), { headers: { 'Content-Type': 'image/png', 'Content-Length': String(bytes.length), 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=86400' } });
    }),
);
