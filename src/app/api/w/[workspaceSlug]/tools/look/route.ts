/**
 * POST …/tools/look: look for the tools of this computer (Phase 13.4, D77; `game.run`), when the page is opened and when
 *      the author asks. 202 `{ asked }`; false when a look is under way already.
 *
 * A 404 for whoever may run while the tools are not offered.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { askForLook } from '@/app-layer/usecases/tools';

type Params = { workspaceSlug: string };

export const POST = withApiErrorHandling(requirePermission<Params>('game.run', async (_req, _route, ctx) => NextResponse.json(await askForLook(ctx), { status: 202 })));
