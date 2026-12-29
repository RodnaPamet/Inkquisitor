/**
 * PUT …/books/:bookId/engine/projects/:projectLinkId/checkpoints: where copies of the project go (Phase 13.3, D78;
 * `game.run`). Body: `{ folder }`, a full path, or null for the app's own data. 400 PATH_INVALID, 409 RUN_IN_PROGRESS while
 * a run on it is not over, 409 ROLLBACK_PENDING while it is being put back. The copies there are stay where they are.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { setCheckpointFolder } from '@/app-layer/usecases/game-projects';

type Params = { workspaceSlug: string; bookId: string; projectLinkId: string };

export const PUT = withApiErrorHandling(
    requirePermission<Params>('game.run', async (req, { params }, ctx) => {
        await setCheckpointFolder(ctx, params.bookId, params.projectLinkId, await readJsonBody(req));
        return NextResponse.json({ saved: true });
    }),
);
