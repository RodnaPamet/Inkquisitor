/**
 * POST /api/email/unsubscribe — turn one lifecycle email category off (or back on) with a signed link's token, no
 * sign-in (Phase 7.2, D44).
 *
 * Two callers:
 *   - a mail client's one-click unsubscribe (RFC 8058): POST to the `List-Unsubscribe` address, the token in `?t=`,
 *     a form body we do not read. Always unsubscribes.
 *   - the `/unsubscribe` page: a JSON body `{ token, subscribed }` (the page reads the token from the URL fragment,
 *     so it is in no access log), which may also undo it.
 *
 * Unauthenticated by design: the token (HMAC under a key derived from the deployment's secret) names one account and
 * one category and can do nothing else. A bad token is a 400 `TOKEN_INVALID`.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { setPreferenceByToken } from '@/app-layer/usecases/email-preferences';

const Body = z.object({ token: z.string().max(600), subscribed: z.boolean() }).strict();

export const POST = withApiErrorHandling(async (req: NextRequest) => {
    const requestId = req.headers.get('x-request-id') ?? undefined;
    const fromQuery = req.nextUrl.searchParams.get('t');
    if (fromQuery !== null) {
        return NextResponse.json(await setPreferenceByToken(fromQuery, false, requestId));
    }
    const body = Body.parse(await readJsonBody(req));
    return NextResponse.json(await setPreferenceByToken(body.token, body.subscribed, requestId));
});
