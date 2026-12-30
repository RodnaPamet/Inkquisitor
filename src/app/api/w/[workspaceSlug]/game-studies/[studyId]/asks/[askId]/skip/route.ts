/** POST …/game-studies/:studyId/asks/:askId/skip: skip the question asked now (Phase 17.2; `game.study`). It is not asked again. */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { skipStudyQuestion } from '@/app-layer/usecases/game-study-play';

type Params = { workspaceSlug: string; studyId: string; askId: string };

export const POST = withApiErrorHandling(requirePermission<Params>('game.study', async (_req, { params }, ctx) => NextResponse.json({ workbook: await skipStudyQuestion(ctx, params.studyId, params.askId) })));
