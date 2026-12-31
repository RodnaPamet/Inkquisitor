/**
 * GET …/books/:bookId/maps/:kind/neighbours/:elementId — what is one relation away from this entry and not on the map yet
 * (12.6; `bible.view`): `{ total, entries, relations }`, at most fifty entries by name and the relations that join them to
 * it. A game's maps only; a book's map, a map the project does not have and an entry it does not draw are each a 404.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getMapNeighbours } from '@/app-layer/usecases/map-neighbours';

type Params = { workspaceSlug: string; bookId: string; kind: string; elementId: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('bible.view', async (_req, { params }, ctx) =>
        NextResponse.json(await getMapNeighbours(ctx, params.bookId, params.kind, params.elementId)),
    ),
);
