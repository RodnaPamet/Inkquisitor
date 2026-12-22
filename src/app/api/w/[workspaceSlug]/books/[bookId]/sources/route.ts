/**
 * GET …/books/:bookId/sources — the book's sources and the series sources it may draw on (Phase 4.0, `bible.view`).
 *
 * An upload into the library is `POST …/sources/upload`, a path of its own the proxy does not run for (owner decision
 * 10): this read stays where the proxy charges it to the read tier.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { listBookSources } from '@/app-layer/usecases/source-library';

type Params = { workspaceSlug: string; bookId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('bible.view', async (_req, { params }, ctx) => NextResponse.json(await listBookSources(ctx, params.bookId))));
