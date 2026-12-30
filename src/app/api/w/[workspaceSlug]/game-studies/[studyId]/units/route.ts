/** POST …/game-studies/:studyId/units { name }: list a part of the game, "not read yet" until the author says (Phase 17.2; `game.study`). */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { addStudyUnit } from '@/app-layer/usecases/game-study-play';

type Params = { workspaceSlug: string; studyId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.study', async (req, { params }, ctx) => NextResponse.json({ workbook: await addStudyUnit(ctx, params.studyId, await readJsonBody(req)) }, { status: 201 })),
);
