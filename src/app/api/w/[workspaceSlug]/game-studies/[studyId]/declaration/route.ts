/**
 * GET  …/game-studies/:studyId/declaration: the newest declaration, the one that counts; null when there is none.
 * POST …/game-studies/:studyId/declaration: state what is declared (Phase 17.1; `game.study`). Body: `{ lawfulCopy,
 *      noDuty, country, rightsHolder?, protection?, antiCheat?, online?, termsBarAnalysis?, details? }`. 201. Appended:
 *      an older declaration is never edited. 403 COPY_NOT_LAWFUL, DUTY_NOT_TO_LOOK or RIGHTS_BASIS_MISMATCH, each
 *      audited and not stored; 400 DECLARATION_INCOMPLETE for a study of files; 403 STUDY_LOCAL_ONLY.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { declareGameStudy, getGameStudyDeclaration } from '@/app-layer/usecases/game-studies';

type Params = { workspaceSlug: string; studyId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('game.study', async (_req, { params }, ctx) => NextResponse.json(await getGameStudyDeclaration(ctx, params.studyId))));

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.study', async (req, { params }, ctx) => NextResponse.json({ declaration: await declareGameStudy(ctx, params.studyId, await readJsonBody(req)) }, { status: 201 })),
);
