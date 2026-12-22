/**
 * POST …/books/:bookId/sources/upload — upload a source into the book's library (Phase 4.0, `bible.edit`). The body is
 * the file itself, read to at most `SOURCE_UPLOAD_MAX_BYTES` (413 past it, unread); its name travels in the
 * `x-source-filename` header, percent-encoded. Virus-scanned, sniffed, parsed and chunked; only the encrypted chunks are
 * kept. 201 with the source and its cost estimate; nothing is sent to a model.
 *
 * Its own path, apart from the library's GET (`…/sources`), because the proxy does not run for it (owner decision 10,
 * src/proxy.ts): Next never copies its body before this handler runs, so the upload is admitted (`withSourceUpload`)
 * before its first byte is read. A path the proxy skips holds no read handler, which the read tier would no longer count.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { withSourceUpload } from '@/lib/sources/upload-admission';
import { filenameFromHeader, SOURCE_FILENAME_HEADER } from '@/app-layer/schemas/sources';
import { uploadSource } from '@/app-layer/usecases/source-library';

type Params = { workspaceSlug: string; bookId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('bible.edit', async (req, { params }, ctx) => {
        const source = await withSourceUpload(req, ctx.workspaceId, (bytes) => uploadSource(ctx, { kind: 'book', bookId: params.bookId }, { bytes, filename: filenameFromHeader(req.headers.get(SOURCE_FILENAME_HEADER)) }));
        return NextResponse.json({ source }, { status: 201 });
    }),
);
