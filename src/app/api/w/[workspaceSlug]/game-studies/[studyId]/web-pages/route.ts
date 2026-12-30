/**
 * POST …/game-studies/:studyId/web-pages { address, readOn, words, quote? }: note what a piece of published writing says
 * (Phase 17.2; `game.study`). Nothing is fetched: the note reads "not checked by Inkquisitor".
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { addStudyWebNote } from '@/app-layer/usecases/game-study-play';

type Params = { workspaceSlug: string; studyId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.study', async (req, { params }, ctx) => NextResponse.json({ workbook: await addStudyWebNote(ctx, params.studyId, await readJsonBody(req)) }, { status: 201 })),
);
