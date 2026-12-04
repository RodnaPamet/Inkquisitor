/**
 * GET /api/w/:workspaceSlug/books/:bookId/exports/:exportId/file?expires=…&sig=… — the file, through a signed URL
 * the download route issued (Phase 6.2, D39). The session is still required: the route asks `books.export` and the
 * workspace like every other, and the signature must name THIS caller and not have expired (403 otherwise). The file
 * is opened from its sealed object, checked against its SHA-256 and served as an attachment, never cached.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { contentDispositionHeader } from '@/lib/http/content-disposition';
import { requirePermission } from '@/lib/security/permission-middleware';
import { serveExportDownload } from '@/app-layer/usecases/exports';

type Params = { workspaceSlug: string; bookId: string; exportId: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('books.export', async (req, { params }, ctx) => {
        const file = await serveExportDownload(ctx, params.bookId, params.exportId, { expires: req.nextUrl.searchParams.get('expires'), sig: req.nextUrl.searchParams.get('sig') });
        return new NextResponse(new Uint8Array(file.bytes), {
            status: 200,
            headers: {
                'content-type': file.contentType,
                'content-disposition': contentDispositionHeader(file.fileName),
                'content-length': String(file.bytes.byteLength),
                'cache-control': 'no-store',
                'x-content-type-options': 'nosniff',
            },
        });
    }),
);
