/**
 * GET …/game-studies/:studyId/notes/download: the author's notes and claims as Markdown (Phase 17.2; `game.study`),
 * built in the request from the rows and stored nowhere. Never cached.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { downloadStudyNotes } from '@/app-layer/usecases/game-study-play';

type Params = { workspaceSlug: string; studyId: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('game.study', async (_req, { params }, ctx) => {
        const { fileName, markdown } = await downloadStudyNotes(ctx, params.studyId);
        return new NextResponse(markdown, {
            status: 200,
            headers: { 'content-type': 'text/markdown; charset=utf-8', 'content-disposition': `attachment; filename="${fileName}"`, 'cache-control': 'no-store' },
        });
    }),
);
