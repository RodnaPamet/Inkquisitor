/**
 * …/elements/:elementId/layout/pins (Phase 14.3; `bible.edit`).
 *
 *   POST  `{ baseNumber, id, decision }`: one place somebody gave a thing by hand in a tool, ACCEPT (it becomes the pin) or
 *         REJECT (it is dropped). 404 when nothing is proposed for it; 409 VERSION_CONFLICT
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { decideLayoutPin } from '@/app-layer/usecases/game-layouts';

type Params = { workspaceSlug: string; bookId: string; elementId: string };

export const POST = withApiErrorHandling(requirePermission<Params>('bible.edit', async (req, { params }, ctx) => NextResponse.json(await decideLayoutPin(ctx, params.bookId, params.elementId, await readJsonBody(req)))));
