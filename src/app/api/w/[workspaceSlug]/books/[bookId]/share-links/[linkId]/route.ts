/** DELETE /api/w/:ws/books/:bookId/share-links/:linkId — revoke a share link (`books.share`; Phase 7.3, D45). */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { revokeShareLink } from '@/app-layer/usecases/share-links';

type Params = { workspaceSlug: string; bookId: string; linkId: string };

export const DELETE = withApiErrorHandling(requirePermission<Params>('books.share', async (_req, { params }, ctx) => NextResponse.json(await revokeShareLink(ctx, params.bookId, params.linkId))));
