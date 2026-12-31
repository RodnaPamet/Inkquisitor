/**
 * POST …/game-studies/:studyId/asks/:askId/answer { text, marks?, picture? }: answer the question asked now (Phase 17.2;
 * `game.study`). One note of play, then the next question or the sitting's end.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { answerStudyQuestion } from '@/app-layer/usecases/game-study-play';

type Params = { workspaceSlug: string; studyId: string; askId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.study', async (req, { params }, ctx) => NextResponse.json({ workbook: await answerStudyQuestion(ctx, params.studyId, params.askId, () => readJsonBody(req)) })),
);
