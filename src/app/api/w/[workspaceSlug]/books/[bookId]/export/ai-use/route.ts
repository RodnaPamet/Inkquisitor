/**
 * GET /api/w/:workspaceSlug/books/:bookId/export/ai-use — the book's AI-use record (Phase 7.4) as one Markdown file,
 * downloaded as `ai-use-record-<book id>.md` (`books.export`: a full member who exports, or a co-author for a granted
 * book). Counts and dates only: no text of the book.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { contentDispositionHeader } from '@/lib/http/content-disposition';
import { requirePermission } from '@/lib/security/permission-middleware';
import { exportAiUseRecord } from '@/app-layer/usecases/ai-use-record';

type Params = { workspaceSlug: string; bookId: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('books.export', async (_req, { params }, ctx) => {
        const file = await exportAiUseRecord(ctx, params.bookId);
        return new NextResponse(Buffer.from(file.bytes), {
            status: 200,
            headers: {
                'content-type': file.contentType,
                'content-disposition': contentDispositionHeader(file.fileName),
                'cache-control': 'no-store',
            },
        });
    }),
);
