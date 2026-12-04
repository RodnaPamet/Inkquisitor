/**
 * POST /api/w/:workspaceSlug/books/:bookId/exports/:exportId/download — issue a short-lived signed URL for a ready
 * export's file (Phase 6.2, D39; `books.export`). The URL is built on `publicBaseUrl()` (APP_URL), never the request's
 * host, names the caller in its signature and is good for `DOWNLOAD_URL_TTL_SECONDS`.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { publicBaseUrl } from '@/lib/http/public-base-url';
import { requirePermission } from '@/lib/security/permission-middleware';
import { issueExportDownload } from '@/app-layer/usecases/exports';

type Params = { workspaceSlug: string; bookId: string; exportId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('books.export', async (req, { params }, ctx) =>
        NextResponse.json(await issueExportDownload(ctx, params.bookId, params.exportId, publicBaseUrl(req)), { headers: { 'cache-control': 'no-store' } }),
    ),
);
