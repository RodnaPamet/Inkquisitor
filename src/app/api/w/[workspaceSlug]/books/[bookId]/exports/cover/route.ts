/**
 * POST   /api/w/:workspaceSlug/books/:bookId/exports/cover — upload the book's EPUB cover (Phase 6.2, D39;
 *        `books.export`). The body is the image itself, read to at most `COVER_MAX_BYTES` (413 past it); a JPEG or PNG
 *        by its magic bytes, measured, virus-scanned and stored sealed. 201 with the cover and the stores it falls
 *        short of. It replaces the book's current cover.
 * DELETE /api/w/:workspaceSlug/books/:bookId/exports/cover — remove the current cover (an export that carried it keeps it).
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readBoundedBytes } from '@/lib/http/bounded-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { removeExportCover, uploadExportCover } from '@/app-layer/usecases/exports';
import { COVER_MAX_BYTES } from '@/lib/export/options';

type Params = { workspaceSlug: string; bookId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('books.export', async (req, { params }, ctx) => {
        const bytes = await readBoundedBytes(req, COVER_MAX_BYTES);
        return NextResponse.json({ cover: await uploadExportCover(ctx, params.bookId, bytes) }, { status: 201 });
    }),
);

export const DELETE = withApiErrorHandling(requirePermission<Params>('books.export', async (_req, { params }, ctx) => NextResponse.json(await removeExportCover(ctx, params.bookId))));
