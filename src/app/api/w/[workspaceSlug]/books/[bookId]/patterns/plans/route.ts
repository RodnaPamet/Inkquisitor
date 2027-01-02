/**
 * GET  …/books/:bookId/patterns/plans — the book's recombination plans (Phase 8.3; `bible.view`; a 404 while PATTERNS
 *      is off).
 * POST …/books/:bookId/patterns/plans — make one (`patterns.plan`, the plan feature). Body: `{ title, notes? }`. 409
 *      `PLANS_FULL` past the bound.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { createPlan, listPlans } from '@/app-layer/usecases/recombination-plans';

type Params = { workspaceSlug: string; bookId: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('bible.view', async (_req, { params }, ctx) => NextResponse.json(await listPlans(ctx, params.bookId), { headers: { 'cache-control': 'no-store' } })),
);

export const POST = withApiErrorHandling(
    requirePermission<Params>('patterns.plan', async (req, { params }, ctx) => NextResponse.json({ plan: await createPlan(ctx, params.bookId, await readJsonBody(req)) }, { status: 201 })),
);
