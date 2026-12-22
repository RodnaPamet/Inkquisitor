/**
 * POST …/research/briefs/:briefId/sources — attach a file to a brief (Phase 2.6,
 * `bible.edit`), through the 1.3 import path. The body is the file itself (text,
 * Markdown, and since issue #41 item 4 PDF, DOCX or EPUB), read to at most
 * `SOURCE_UPLOAD_MAX_BYTES` (413 past it, unread), virus-scanned, read to text
 * (UTF-8, or the source library's reader) and stored as encrypted text, never as
 * a file. Its name travels in the `x-source-filename` header, percent-encoded, as
 * the source library's does: never the URL, whose query string reaches request
 * spans and access logs (a file's name is author text).
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readBoundedBytes } from '@/lib/http/bounded-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { SOURCE_UPLOAD_MAX_BYTES } from '@/app-layer/schemas/research';
import { filenameFromHeader, SOURCE_FILENAME_HEADER } from '@/app-layer/schemas/sources';
import { attachResearchSource } from '@/app-layer/usecases/research-briefs';

type Params = { workspaceSlug: string; bookId: string; briefId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('bible.edit', async (req, { params }, ctx) => {
        const mediaType = req.headers.get('content-type') ?? '';
        const bytes = await readBoundedBytes(req, SOURCE_UPLOAD_MAX_BYTES);
        const filename = filenameFromHeader(req.headers.get(SOURCE_FILENAME_HEADER));
        const source = await attachResearchSource(ctx, params.bookId, params.briefId, { bytes, mediaType, filename });
        return NextResponse.json({ source }, { status: 201 });
    }),
);
