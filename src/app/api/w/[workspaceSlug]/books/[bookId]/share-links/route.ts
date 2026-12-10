/**
 * GET  /api/w/:ws/books/:bookId/share-links — the book's read-only share links (`books.share`, the OWNER; Phase 7.3, D46).
 * POST /api/w/:ws/books/:bookId/share-links { subject, mapKind?, days? } — make one; the answer carries its URL ONCE.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { CreateShareLinkInput } from '@/app-layer/schemas/collaboration';
import { createShareLink, listShareLinks } from '@/app-layer/usecases/share-links';

type Params = { workspaceSlug: string; bookId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('books.share', async (_req, { params }, ctx) => NextResponse.json(await listShareLinks(ctx, params.bookId))));

export const POST = withApiErrorHandling(
    requirePermission<Params>('books.share', async (req, { params }, ctx) => NextResponse.json(await createShareLink(ctx, params.bookId, CreateShareLinkInput.parse(await readJsonBody(req))), { status: 201 })),
);
