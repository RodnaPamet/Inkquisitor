/**
 * POST …/game-studies/:studyId/claims { itemId, quote, move, slots, number?, ownReading? }: mark what a note says as a
 * claim (Phase 17.2; `game.study`), made by the author, waiting for their decision.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { markStudyNote } from '@/app-layer/usecases/game-study-play';

type Params = { workspaceSlug: string; studyId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.study', async (req, { params }, ctx) => NextResponse.json({ workbook: await markStudyNote(ctx, params.studyId, await readJsonBody(req)) }, { status: 201 })),
);
