/**
 * GET /api/w/:workspaceSlug/pattern-catalogue-review/export?work= — the owner's verdicts on one work as `review.json`
 * (Phase 8.2, D111; `workspace.manage`; a 404 outside the operator's workspace, or unless PATTERN_CATALOGUE_REVIEW and
 * PATTERNS are on), to commit beside the reading.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { contentDispositionHeader } from '@/lib/http/content-disposition';
import { requirePermission } from '@/lib/security/permission-middleware';
import { exportPatternCatalogueReview } from '@/app-layer/usecases/pattern-catalogue-review';

export const GET = withApiErrorHandling(
    requirePermission('workspace.manage', async (req, _args, ctx) => {
        const work = new URL(req.url).searchParams.get('work');
        return NextResponse.json(await exportPatternCatalogueReview(ctx, work === null ? {} : { work }), {
            headers: { 'content-disposition': contentDispositionHeader('review.json'), 'cache-control': 'no-store' },
        });
    }),
);
