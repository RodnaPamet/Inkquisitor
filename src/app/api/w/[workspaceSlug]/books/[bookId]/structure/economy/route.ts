/**
 * POST /api/w/:workspaceSlug/books/:bookId/structure/economy — a game's rounds played again (`bible.view`; Phase 12.7).
 *      Body `{ "times": 3 }`: how many times a round a thing that is won, met or finished pays, 1 to 20. 200 with the
 *      economy as the page first drew it, for that number. A book, or a game nobody may see, is a 404.
 *
 * A POST that reads and keeps nothing, as the word search is: charged to the READ budget, not the mutation tier.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { API_READ_LIMIT } from '@/lib/security/rate-limit';
import { getGameEconomy } from '@/app-layer/usecases/game-structure';

type Params = { workspaceSlug: string; bookId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('bible.view', async (req, { params }, ctx) => NextResponse.json(await getGameEconomy(ctx, params.bookId, await readJsonBody(req)))),
    { rateLimit: { config: API_READ_LIMIT, scope: 'game-economy' } },
);
