/**
 * PUT …/books/:bookId/readiness/path — choose the book's publishing path `{ path: 'TRADITIONAL' | 'SELF_PUBLISHING' |
 *     null }` (Phase 6.1, D38; `bible.edit`; audited with the value only).
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { setPublishingPath } from '@/app-layer/usecases/readiness';

type Params = { workspaceSlug: string; bookId: string };

export const PUT = withApiErrorHandling(requirePermission<Params>('bible.edit', async (req, { params }, ctx) => NextResponse.json(await setPublishingPath(ctx, params.bookId, await readJsonBody(req)))));
