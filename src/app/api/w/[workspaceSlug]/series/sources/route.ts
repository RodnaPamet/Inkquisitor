/**
 * GET  …/series/sources — the workspace's series library (Phase 4.0, D26, `bible.view`).
 * POST …/series/sources — where an upload was sent before owner decision 10: a 307 to `…/series/sources/upload`, the
 *      body unread (the final review). Kept for ONE release, for a page loaded before it, and removed in the next.
 *
 * An upload into it is `POST …/series/sources/upload`, a path of its own the proxy does not run for (owner decision
 * 10): this read stays where the proxy charges it to the read tier. The old POST answers a page loaded before the move
 * with a 307 to the upload's own path (`movedUpload`, and the book library's route says why).
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { movedUpload } from '@/lib/sources/moved-upload';
import { SOURCES_API } from '@/lib/sources/api-client';
import { listSeriesSources } from '@/app-layer/usecases/source-library';

type Params = { workspaceSlug: string };

export const GET = withApiErrorHandling(requirePermission<Params>('bible.view', async (_req, _route, ctx) => NextResponse.json(await listSeriesSources(ctx))));

export const POST = withApiErrorHandling(requirePermission<Params>('bible.edit', async (_req, { params }) => movedUpload(SOURCES_API.upload({ slug: params.workspaceSlug, bookId: null }))));
