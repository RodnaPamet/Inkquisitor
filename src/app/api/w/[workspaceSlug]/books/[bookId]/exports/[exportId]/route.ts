/** GET /api/w/:workspaceSlug/books/:bookId/exports/:exportId — one export's state (the page polls it; `books.export`). */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getExport } from '@/app-layer/usecases/exports';

type Params = { workspaceSlug: string; bookId: string; exportId: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('books.export', async (_req, { params }, ctx) => NextResponse.json({ export: await getExport(ctx, params.bookId, params.exportId) }, { headers: { 'cache-control': 'no-store' } })),
);
