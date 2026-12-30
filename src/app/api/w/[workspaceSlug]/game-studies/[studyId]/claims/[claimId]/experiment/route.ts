/**
 * POST …/game-studies/:studyId/claims/:claimId/experiment { question, steps, tries }: "do it three times and write what
 * followed" (Phase 17.2; `game.study`): three notes and one experiment, cited by the claim.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { recordStudyExperiment } from '@/app-layer/usecases/game-study-play';

type Params = { workspaceSlug: string; studyId: string; claimId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.study', async (req, { params }, ctx) => NextResponse.json({ workbook: await recordStudyExperiment(ctx, params.studyId, params.claimId, await readJsonBody(req)) }, { status: 201 })),
);
