/**
 * POST /api/share { token } — open a read-only share link, signed out (Phase 7.3, D46). PUBLIC by design: the token,
 * read by the `/share` page from its URL's fragment and sent in this body (never a URL), is checked against its
 * stored SHA-256. It names one book's bible or one of its maps; the answer is that, read only, and nothing else. A
 * POST, so the mutation tier of `withApiErrorHandling` rate-limits it by client address. Never cached.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { OpenShareInput } from '@/app-layer/schemas/collaboration';
import { openShareLink } from '@/app-layer/usecases/share-links';

export const POST = withApiErrorHandling(async (req: NextRequest) => {
    const requestId = req.headers.get('x-request-id') ?? crypto.randomUUID();
    const view = await openShareLink(requestId, OpenShareInput.parse(await readJsonBody(req)).token);
    return NextResponse.json(view, { headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' } });
});
