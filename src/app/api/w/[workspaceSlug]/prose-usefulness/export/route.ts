/**
 * GET /api/w/:workspaceSlug/prose-usefulness/export — the owner's overrules as `overrules.json` (Phase 5.H-b, roadmap
 * 5.H item 3; `workspace.manage`, OWNER; 404 unless `PROSE_REVIEW` is on), to commit beside the corpus.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { contentDispositionHeader } from '@/lib/http/content-disposition';
import { requirePermission } from '@/lib/security/permission-middleware';
import { exportProseUsefulnessOverrules } from '@/app-layer/usecases/prose-usefulness-review';

export const GET = withApiErrorHandling(
    requirePermission('workspace.manage', async (_req, _args, ctx) =>
        NextResponse.json(await exportProseUsefulnessOverrules(ctx), { headers: { 'content-disposition': contentDispositionHeader('overrules.json'), 'cache-control': 'no-store' } }),
    ),
);
