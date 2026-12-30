/**
 * POST …/game-studies/:studyId/sessions { unitId, lengthMode, questions?, captured }: start a sitting and ask its first
 * question (Phase 17.2; `game.study`). Refused RIGHTS_BASIS_MISSING until the study's two questions are answered yes,
 * 409 SESSION_OPEN while another sitting is open. Answers the workbook, 201.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { startStudySession } from '@/app-layer/usecases/game-study-play';

type Params = { workspaceSlug: string; studyId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.study', async (req, { params }, ctx) => NextResponse.json({ workbook: await startStudySession(ctx, params.studyId, () => readJsonBody(req)) }, { status: 201 })),
);
