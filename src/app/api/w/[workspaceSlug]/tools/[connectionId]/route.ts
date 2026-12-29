/**
 * PUT …/tools/:connectionId: turn one found program off, or on again (Phase 13.4, D77; `game.run`). Body: `{ use }`. What is
 *     off stays off, whatever is found later. 202: the tool host looks again.
 *
 * A 404 for whoever may run while the tools are not offered.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { setToolUse } from '@/app-layer/usecases/tools';

type Params = { workspaceSlug: string; connectionId: string };

export const PUT = withApiErrorHandling(
    requirePermission<Params>('game.run', async (req, { params }, ctx) => {
        await setToolUse(ctx, params.connectionId, await readJsonBody(req));
        return NextResponse.json({ ok: true }, { status: 202 });
    }),
);
