/** PATCH …/game-studies/:studyId/units/:unitId { state }: a part READ or CUT, as the author says (Phase 17.2; `game.study`). */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { setStudyUnitState } from '@/app-layer/usecases/game-study-play';

type Params = { workspaceSlug: string; studyId: string; unitId: string };

export const PATCH = withApiErrorHandling(
    requirePermission<Params>('game.study', async (req, { params }, ctx) => NextResponse.json({ workbook: await setStudyUnitState(ctx, params.studyId, params.unitId, await readJsonBody(req)) })),
);
