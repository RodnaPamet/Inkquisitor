/**
 * GET /api/w/:workspaceSlug/books/:bookId/export/ai-use — the book's AI-use record (Phase 7.4) as one Markdown file,
 * downloaded as `ai-use-record-<book id>.md` (`books.export`: a full member who exports, or a co-author for a granted
 * book). Counts and dates only: no text of the book, unless the author asks for its title with `?title=true` (owner
 * decision 2026-12-10; absent or `false` is the default, anything else a 400 `INVALID_TITLE_FLAG`).
 */
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withApiErrorHandling } from '@/lib/errors/api';
import { contentDispositionHeader } from '@/lib/http/content-disposition';
import { requirePermission } from '@/lib/security/permission-middleware';
import { ValidationError } from '@/lib/errors/types';
import { exportAiUseRecord } from '@/app-layer/usecases/ai-use-record';
import { AI_USE_RECORD_TITLE_DEFAULT, AI_USE_RECORD_TITLE_FLAGS } from '@/lib/ai-use/record';

const TitleFlag = z.enum(AI_USE_RECORD_TITLE_FLAGS).nullable();

type Params = { workspaceSlug: string; bookId: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('books.export', async (req, { params }, ctx) => {
        const flag = TitleFlag.safeParse(req.nextUrl.searchParams.get('title'));
        if (!flag.success) throw new ValidationError('title must be true or false.', { reason: 'INVALID_TITLE_FLAG' });
        const includeTitle = flag.data === null ? AI_USE_RECORD_TITLE_DEFAULT : flag.data === 'true';
        const file = await exportAiUseRecord(ctx, params.bookId, { includeTitle });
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
