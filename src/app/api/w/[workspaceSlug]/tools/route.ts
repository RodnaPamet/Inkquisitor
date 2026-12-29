/**
 * GET  …/tools: the programs found on this computer, and the look for them (Phase 13.4, D77; `game.run`).
 * POST …/tools: "Choose it myself". Body: `{ tool, path }`, the full path of a program. 400 PATH_INVALID naming the problem,
 *      400 INSIDE_A_PROJECT for a file in a linked project's folder, 409 TOO_MANY_PROGRAMS. 202: the tool host looks at it.
 *
 * A 404 for whoever may run while the tools are not offered.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { chooseTool, getTools } from '@/app-layer/usecases/tools';

type Params = { workspaceSlug: string };

export const GET = withApiErrorHandling(requirePermission<Params>('game.run', async (_req, _route, ctx) => NextResponse.json(await getTools(ctx))));

export const POST = withApiErrorHandling(
    requirePermission<Params>('game.run', async (req, _route, ctx) => {
        await chooseTool(ctx, await readJsonBody(req));
        return NextResponse.json({ ok: true }, { status: 202 });
    }),
);
