/**
 * GET /api/w/:workspaceSlug/pattern-catalogue-review?work=&unit= — the catalogue review (Phase 8.2, D111;
 *     `workspace.manage`; a 404 outside the operator's workspace, or unless PATTERN_CATALOGUE_REVIEW and PATTERNS are
 *     on): each work's reading, and one unit's occurrences with their passages and stored verdicts.
 * PUT /api/w/:workspaceSlug/pattern-catalogue-review — `{ work, contentHash, verdict: ACCEPT | CORRECT | REJECT | null,
 *     move?, args?, gloss? }`: set one occurrence's verdict, or clear it.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getPatternCatalogueReview, setPatternCatalogueVerdict } from '@/app-layer/usecases/pattern-catalogue-review';

export const GET = withApiErrorHandling(
    requirePermission('workspace.manage', async (req, _args, ctx) => {
        const params = new URL(req.url).searchParams;
        const query: Record<string, string> = {};
        for (const name of ['work', 'unit']) {
            const value = params.get(name);
            if (value !== null) query[name] = value;
        }
        return NextResponse.json(await getPatternCatalogueReview(ctx, query), { headers: { 'cache-control': 'no-store' } });
    }),
);

export const PUT = withApiErrorHandling(requirePermission('workspace.manage', async (req, _args, ctx) => NextResponse.json(await setPatternCatalogueVerdict(ctx, await readJsonBody(req)))));
