/**
 * GET  …/patterns/plans/:planId/proposals — the structure the plan proposes, pending and lately decided (Phase 8.4;
 *      `bible.view`). Codes and ids, and the names of the entries they name, read now.
 * POST …/patterns/plans/:planId/proposals — "Propose structure" (`patterns.plan`): the proposals the plan's gaps make
 *      now, made by code. 429 `PATTERN_CHECK_BUSY` with Retry-After while the process runs as many checks as it may.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { listProposals, proposeStructure } from '@/app-layer/usecases/pattern-proposals';

type Params = { workspaceSlug: string; bookId: string; planId: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('bible.view', async (_req, { params }, ctx) => NextResponse.json(await listProposals(ctx, params.bookId, params.planId), { headers: { 'cache-control': 'no-store' } })),
);

export const POST = withApiErrorHandling(requirePermission<Params>('patterns.plan', async (_req, { params }, ctx) => NextResponse.json(await proposeStructure(ctx, params.bookId, params.planId))));
