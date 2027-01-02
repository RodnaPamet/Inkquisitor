/**
 * PUT …/patterns/plans/:planId/roles — bind a plan role to one of the book's elements, or unbind it (Phase 8.3;
 *     `patterns.plan`). Body: `{ expectedVersion, roleKey, elementId | null }`. 400 ROLE_KIND for an element of a kind
 *     the role does not take.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { bindRole } from '@/app-layer/usecases/recombination-plans';

type Params = { workspaceSlug: string; bookId: string; planId: string };

export const PUT = withApiErrorHandling(
    requirePermission<Params>('patterns.plan', async (req, { params }, ctx) => NextResponse.json(await bindRole(ctx, params.bookId, params.planId, await readJsonBody(req)))),
);
