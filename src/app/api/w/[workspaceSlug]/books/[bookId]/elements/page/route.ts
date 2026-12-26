/**
 * POST /api/w/:workspaceSlug/books/:bookId/elements/page — one page of the book's elements by name, with
 *      `nextCursor` (`bible.view`). Body `{ "kind"?, "kinds"?, "q"?, "after"?, "take"? }`, the list's own query
 *      (`ElementListQuery`): the pickers' name search.
 *
 * A POST, not the list's GET with `?q=` (audit A-117): what an author types into a picker is author text, and a URL
 * is not private — Next's own request span records `http.target` with its query string, a proxy's access log the
 * URI — while no layer logs a request body (word search's reason, the 3.4 note). It reads and changes nothing, so
 * it is charged to the READ budget (`API_READ_LIMIT`), not the mutation tier: a picker asks as the author types.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { API_READ_LIMIT } from '@/lib/security/rate-limit';
import { listElements } from '@/app-layer/usecases/bible-elements';

type Params = { workspaceSlug: string; bookId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('bible.view', async (req, { params }, ctx) => NextResponse.json(await listElements(ctx, params.bookId, await readJsonBody(req)))),
    { rateLimit: { config: API_READ_LIMIT, scope: 'element-page' } },
);
