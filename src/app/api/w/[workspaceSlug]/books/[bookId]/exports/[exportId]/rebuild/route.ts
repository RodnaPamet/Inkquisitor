/**
 * POST /api/w/:workspaceSlug/books/:bookId/exports/:exportId/rebuild — build the same file again from the export's
 * RECORDED version (its snapshot), never the book as it now stands (Phase 6.2, D39; `books.export`). 202 with the new
 * export; 409 NOT_REBUILDABLE when its version is gone or it is still being built.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { rebuildExport } from '@/app-layer/usecases/exports';

type Params = { workspaceSlug: string; bookId: string; exportId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('books.export', async (_req, { params }, ctx) => NextResponse.json({ export: await rebuildExport(ctx, params.bookId, params.exportId) }, { status: 202 })),
);
