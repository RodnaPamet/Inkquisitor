/**
 * POST …/game-studies/:studyId/notes/:itemId/correction { text, marks?, picture? }: correct a note of play (Phase 17.2;
 * `game.study`). A new note naming the old one, which stands; 409 NOTE_CORRECTED for a note a newer one corrects.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { correctStudyNote } from '@/app-layer/usecases/game-study-play';

type Params = { workspaceSlug: string; studyId: string; itemId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.study', async (req, { params }, ctx) => NextResponse.json({ workbook: await correctStudyNote(ctx, params.studyId, params.itemId, () => readJsonBody(req)) }, { status: 201 })),
);
