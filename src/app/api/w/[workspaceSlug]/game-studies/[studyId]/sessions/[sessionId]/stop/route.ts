/** POST …/game-studies/:studyId/sessions/:sessionId/stop: end the sitting (Phase 17.2; `game.study`). What was answered stays. */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { stopStudySession } from '@/app-layer/usecases/game-study-play';

type Params = { workspaceSlug: string; studyId: string; sessionId: string };

export const POST = withApiErrorHandling(requirePermission<Params>('game.study', async (_req, { params }, ctx) => NextResponse.json({ workbook: await stopStudySession(ctx, params.studyId, params.sessionId) })));
