/**
 * PUT …/patterns/plans/:planId/steps — say which beat realizes a plan step, or that the book skips it (Phase 8.3;
 *     `patterns.plan`). Body: `{ expectedVersion, stepKey, beatId | null, skipped? }`.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { setStep } from '@/app-layer/usecases/recombination-plans';

type Params = { workspaceSlug: string; bookId: string; planId: string };

export const PUT = withApiErrorHandling(
    requirePermission<Params>('patterns.plan', async (req, { params }, ctx) => NextResponse.json(await setStep(ctx, params.bookId, params.planId, await readJsonBody(req)))),
);
