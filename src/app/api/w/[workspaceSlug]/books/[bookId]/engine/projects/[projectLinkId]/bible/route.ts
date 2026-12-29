/**
 * POST …/books/:bookId/engine/projects/:projectLinkId/bible: write the bible into the linked folder as Markdown, one way
 * (Phase 13.2, Q26; `game.run`). 202: the tool host writes it, and `bibleWrittenAt` says when. 400 BIBLE_NOT_ALLOWED until
 * the author has said yes to it, 409 RUN_IN_PROGRESS while a run on the folder is not over.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { writeBibleToProject } from '@/app-layer/usecases/game-projects';

type Params = { workspaceSlug: string; bookId: string; projectLinkId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.run', async (_req, { params }, ctx) => {
        await writeBibleToProject(ctx, params.bookId, params.projectLinkId);
        return NextResponse.json({ sent: true }, { status: 202 });
    }),
);
