/**
 * POST /api/email/unsubscribe — turn one lifecycle email category off with a signed link's token, no sign-in
 * (Phase 7.2, D44). It never turns one back on: that needs a sign-in (issue #106 item 3, owner decision 2026-12-18).
 *
 * Two callers:
 *   - a mail client's one-click unsubscribe (RFC 8058): POST to the `List-Unsubscribe` address, the token in `?t=`,
 *     a form body we do not read. Always unsubscribes.
 *   - the `/unsubscribe` page: a JSON body `{ token }` (the page reads the token from the URL fragment, so it is in no
 *     access log).
 *
 * GET — the same address opened in a browser (some mail clients show `List-Unsubscribe` as a link). The handler itself
 * CHANGES NOTHING (a link scanner's or a prefetch's plain GET never unsubscribes anyone): it sends the browser to the
 * `/unsubscribe` page with the token moved into the fragment, which is exactly the link in the email's own footer —
 * that page turns the category off, says so, and offers to turn it back on. It answered 405 before the 7.2 review.
 *
 * Unauthenticated by design: the token (HMAC under a key derived from the deployment's secret) names one account and
 * one category, works for a year, and can do nothing else. A bad token is a 400 `TOKEN_INVALID`, an expired one
 * `TOKEN_EXPIRED`; a body asking to subscribe is refused by the strict schema.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { withApiErrorHandling } from '@/lib/errors/api';
import { CROSS_ORIGIN_ALLOWED } from '@/lib/security/same-origin';
import { readJsonBody } from '@/lib/http/json-body';
import { unsubscribeByToken } from '@/app-layer/usecases/email-preferences';
import { EMAIL_PATHS, emailBaseUrl } from '@/lib/email/links';

const Body = z.object({ token: z.string().max(600) }).strict();

export const POST = withApiErrorHandling(
    async (req: NextRequest) => {
        const requestId = req.headers.get('x-request-id') ?? undefined;
        const fromQuery = req.nextUrl.searchParams.get('t');
        if (fromQuery !== null) {
            return NextResponse.json(await unsubscribeByToken(fromQuery, requestId));
        }
        const body = Body.parse(await readJsonBody(req));
        return NextResponse.json(await unsubscribeByToken(body.token, requestId));
    },
    // RFC 8058: a mail client's one-click POST comes from wherever the mail is read. No session is read here: the
    // signed token is the only authority, and it can only turn one category off.
    { crossOrigin: CROSS_ORIGIN_ALLOWED },
);

export const GET = withApiErrorHandling(async (req: NextRequest) => {
    const token = req.nextUrl.searchParams.get('t');
    // The deployment's own address (never the request's host), and only the token, encoded, after the `#`.
    const target = `${emailBaseUrl()}${EMAIL_PATHS.unsubscribe}${token && token.length <= 600 ? `#t=${encodeURIComponent(token)}` : ''}`;
    return new NextResponse(null, { status: 303, headers: { Location: target, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
});
