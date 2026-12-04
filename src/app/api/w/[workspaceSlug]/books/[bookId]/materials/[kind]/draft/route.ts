/**
 * POST …/books/:bookId/materials/:kind/draft — draft a material from its answers and the book's bible facts `{
 *     confirmWorstCaseMicroUsd }` (Phase 6.3, D40; `bible.edit`): ONE model call, every sentence held to its sources.
 *     409 NOT_READY (`missing`), CALL_OVER_BUDGET, WORKSPACE_CEILING, ESTIMATE_CHANGED (`worstCaseMicroUsd`),
 *     NOTHING_GROUNDED, GUARD_REFUSED; 503 AI_UNAVAILABLE, MATERIAL_NOT_EVALUATED (`material`), DRAFT_FAILED; 429.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { MaterialDraftInput } from '@/app-layer/schemas/materials';
import { draftMaterial } from '@/app-layer/usecases/materials';
import { kindOfSlug } from '@/lib/materials/vocabulary';

type Params = { workspaceSlug: string; bookId: string; kind: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('bible.edit', async (req, { params }, ctx) =>
        NextResponse.json(await draftMaterial(ctx, params.bookId, kindOfSlug(params.kind) ?? '', MaterialDraftInput.parse(await readJsonBody(req)))),
    ),
);
