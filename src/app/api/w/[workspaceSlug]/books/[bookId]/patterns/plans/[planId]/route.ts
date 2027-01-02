/**
 * GET    …/patterns/plans/:planId — a plan with its check, worked out now (Phase 8.3; `bible.view`). 429
 *        `PATTERN_CHECK_BUSY` with Retry-After while the process runs as many checks as it may.
 * PATCH  …/patterns/plans/:planId — its title and notes (`patterns.plan`). Body: `{ expectedVersion, title?, notes? }`.
 * DELETE …/patterns/plans/:planId?expectedVersion=N — delete it (`patterns.plan`), against the version the author saw.
 * Every change names the version it read: 409 VERSION_CONFLICT with `currentVersion` otherwise.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { deletePlan, getPlan, updatePlan } from '@/app-layer/usecases/recombination-plans';

type Params = { workspaceSlug: string; bookId: string; planId: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('bible.view', async (_req, { params }, ctx) => NextResponse.json({ plan: await getPlan(ctx, params.bookId, params.planId) }, { headers: { 'cache-control': 'no-store' } })),
);

export const PATCH = withApiErrorHandling(
    requirePermission<Params>('patterns.plan', async (req, { params }, ctx) => NextResponse.json(await updatePlan(ctx, params.bookId, params.planId, await readJsonBody(req)))),
);

export const DELETE = withApiErrorHandling(
    requirePermission<Params>('patterns.plan', async (req, { params }, ctx) => NextResponse.json(await deletePlan(ctx, params.bookId, params.planId, new URL(req.url).searchParams.get('expectedVersion')))),
);
