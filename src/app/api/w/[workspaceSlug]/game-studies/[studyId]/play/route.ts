/**
 * GET …/game-studies/:studyId/play: the study and everything recorded in it, opened for its reader (Phase 17.2;
 * `game.study`): its parts, sittings, questions, notes, claims and what they add up to. A 404 for an unknown study,
 * and while studies are not offered here.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getStudyWorkbook } from '@/app-layer/usecases/game-study-play';

type Params = { workspaceSlug: string; studyId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('game.study', async (_req, { params }, ctx) => NextResponse.json({ workbook: await getStudyWorkbook(ctx, params.studyId) })));
