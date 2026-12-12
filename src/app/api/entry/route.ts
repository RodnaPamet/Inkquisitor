/**
 * GET /api/entry — the entry pages' redirects, without a page (issue #121).
 *
 * The proxy rewrites a document request for `/`, `/login`, `/signup` (each when it carries a session token) and
 * `/w/<slug>` here (`src/lib/auth/entry-redirect.ts` has the rule), so a signed-in person's redirect is a bare 307
 * rather than a page whose render threw `redirect()` after its layout had streamed — whose body was that layout.
 *
 * Where it sends whom is `entryRedirectPath` (the pages' own rule, asked of the database). A visitor the database does
 * not find signed in is sent back to the page they asked for with the one-shot marker cookie, which tells the proxy to
 * let that page render. Every `Location` is a path built here, never a host from the request.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { publicBaseUrl } from '@/lib/http/public-base-url';
import { entryRedirectPath } from '@/app-layer/usecases/entry-redirect';
import { ENTRY_HEADER, ENTRY_MARKER_COOKIE, ENTRY_MARKER_MAX_AGE_SECONDS, entryPagePath, entryTargetFromHeader } from '@/lib/auth/entry-redirect';

export const dynamic = 'force-dynamic';

function redirectTo(location: string): NextResponse {
    return new NextResponse(null, { status: 307, headers: { Location: location, 'Cache-Control': 'private, no-store' } });
}

export const GET = withApiErrorHandling(async (req: NextRequest) => {
    // A rewrite hands the route the ORIGINAL url (the page and its query) and the page's name in a header the proxy
    // alone sets. A request that arrives any other way names no page and is a 404 — never a redirect, which a lost
    // header would turn into a loop.
    const search = req.nextUrl.searchParams;
    const target = entryTargetFromHeader(req.headers.get(ENTRY_HEADER));
    if (!target) return new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
    const location = await entryRedirectPath(target, search);
    if (location !== null) return redirectTo(location);
    const back = redirectTo(entryPagePath(target, search));
    back.cookies.set(ENTRY_MARKER_COOKIE, '1', {
        httpOnly: true,
        sameSite: 'lax',
        // Secure where the deployment is served over https (a loopback test server is not).
        secure: publicBaseUrl(req).startsWith('https:'),
        path: '/',
        maxAge: ENTRY_MARKER_MAX_AGE_SECONDS,
    });
    return back;
});
