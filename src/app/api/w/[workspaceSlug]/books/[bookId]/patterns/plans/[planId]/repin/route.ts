/**
 * POST …/patterns/plans/:planId/repin — pin a pattern of the plan to the catalogue's version of it now (Phase 8.3;
 *      `patterns.plan`). Body: `{ expectedVersion, position }`. 409 PATTERN_NOT_CHANGED when it is current already.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { repinPattern } from '@/app-layer/usecases/recombination-plans';

type Params = { workspaceSlug: string; bookId: string; planId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('patterns.plan', async (req, { params }, ctx) => NextResponse.json(await repinPattern(ctx, params.bookId, params.planId, await readJsonBody(req)))),
);
