/**
 * POST   …/patterns/plans/:planId/patterns — add a catalogue pattern at the end (Phase 8.3; `patterns.plan`). Body:
 *        `{ expectedVersion, patternKey, operator?, shares? }`; the first takes no operator, every later one CHAIN or
 *        OVERLAY. A composition the patterns cannot make is 409 with its witnesses; a malformed one 400 COMPOSITION_INVALID.
 * DELETE …/patterns/plans/:planId/patterns?expectedVersion=N — remove the last pattern (`patterns.plan`).
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { addPattern, removeLastPattern } from '@/app-layer/usecases/recombination-plans';

type Params = { workspaceSlug: string; bookId: string; planId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('patterns.plan', async (req, { params }, ctx) => NextResponse.json(await addPattern(ctx, params.bookId, params.planId, await readJsonBody(req)))),
);

export const DELETE = withApiErrorHandling(
    requirePermission<Params>('patterns.plan', async (req, { params }, ctx) => NextResponse.json(await removeLastPattern(ctx, params.bookId, params.planId, new URL(req.url).searchParams.get('expectedVersion')))),
);
