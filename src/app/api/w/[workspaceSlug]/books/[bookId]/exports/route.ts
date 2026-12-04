/**
 * GET  /api/w/:workspaceSlug/books/:bookId/exports — the exports page's view: the book's exports newest first, its
 *      cover, the options (Phase 6.2, D39; `books.export`).
 * POST /api/w/:workspaceSlug/books/:bookId/exports — request one: `{ kind, …options }` (codes only). 202 with the
 *      export QUEUED; the exporter builds it. An empty manuscript or bible is 409 (rule 6).
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getExportsPage, requestExport } from '@/app-layer/usecases/exports';

type Params = { workspaceSlug: string; bookId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('books.export', async (_req, { params }, ctx) => NextResponse.json(await getExportsPage(ctx, params.bookId), { headers: { 'cache-control': 'no-store' } })));

export const POST = withApiErrorHandling(
    requirePermission<Params>('books.export', async (req, { params }, ctx) => {
        const created = await requestExport(ctx, params.bookId, await readJsonBody(req));
        return NextResponse.json({ export: created }, { status: 202 });
    }),
);
