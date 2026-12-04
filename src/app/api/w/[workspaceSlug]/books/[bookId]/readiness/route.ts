/**
 * GET …/books/:bookId/readiness — the book's readiness: each stage's checklist and the final checklist of its
 *     publishing path (both while none is chosen), every item computed from the book's rows on this read (Phase 6.1,
 *     D38; `bible.view`).
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getBookReadiness } from '@/app-layer/usecases/readiness';

type Params = { workspaceSlug: string; bookId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('bible.view', async (_req, { params }, ctx) => NextResponse.json({ readiness: await getBookReadiness(ctx, params.bookId) })));
