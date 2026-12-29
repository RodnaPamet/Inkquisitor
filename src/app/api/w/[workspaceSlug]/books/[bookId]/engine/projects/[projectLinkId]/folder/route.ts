/**
 * …/books/:bookId/engine/projects/:projectLinkId/folder (Phase 13.2; `game.run`): our own files in a linked folder.
 *
 *   PUT   `{ filesAllowed, bibleAllowed }`, the author's answers. 400 BIBLE_NEEDS_FILES
 *   POST  look at the folder again
 *
 * The tool host does it: 202, and the link's state says what was found. 409 RUN_IN_PROGRESS while a run on it is not over.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { lookAtProjectFolder, setProjectFolder } from '@/app-layer/usecases/game-projects';

type Params = { workspaceSlug: string; bookId: string; projectLinkId: string };

export const PUT = withApiErrorHandling(
    requirePermission<Params>('game.run', async (req, { params }, ctx) => {
        await setProjectFolder(ctx, params.bookId, params.projectLinkId, await readJsonBody(req));
        return NextResponse.json({ sent: true }, { status: 202 });
    }),
);

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.run', async (_req, { params }, ctx) => {
        await lookAtProjectFolder(ctx, params.bookId, params.projectLinkId);
        return NextResponse.json({ sent: true }, { status: 202 });
    }),
);
