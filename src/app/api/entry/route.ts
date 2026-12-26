/**
 * GET /api/entry — the entry pages' redirects, without a page (issue #121).
 *
 * The proxy rewrites a document request for `/`, `/login`, `/signup` (each when it carries a session token) and
 * `/w/<slug>` here (`src/lib/auth/entry-redirect.ts` has the rule), so a signed-in person's redirect is a bare 307
 * rather than a page whose render threw `redirect()` after its layout had streamed — whose body was that layout.
 *
 * Where it sends whom is `entryRedirectPath` (the pages' own rule, asked of the database). A visitor the database does
 * not find signed in is sent back to the page they asked for with the marker parameter (`?entry=page`), which the
 * proxy never rewrites: that request renders the page, even for a client that stores no cookie. A read that fails
 * (the database down) is answered the same way, so a document request gets the page — which fails or renders as it
 * would have without this route — never a JSON 500. Every `Location` is a path built here, never a host from the
 * request. A workspace in it is addressed at a slug the request's own session cookie claims, which is all the
 * proxy's gate reads (collab-1: `currentGateClaims`, `gateAdmittedSlug`), so a session from before a workspace was
 * renamed is sent to the alias it claims, never to /no-workspace.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { logger } from '@/lib/observability/logger';
import { entryRedirectPath } from '@/app-layer/usecases/entry-redirect';
import { currentGateClaims } from '@/lib/auth/current-session';
import { ENTRY_HEADER, entryPageWithMarker, entryTargetFromHeader } from '@/lib/auth/entry-redirect';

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
    let location: string | null;
    try {
        location = await entryRedirectPath(target, search, await currentGateClaims(req));
    } catch (err) {
        // The page asks the same questions and has its own error handling; hand the request to it.
        logger.warn('entry.read_failed', { component: 'entry', target: target.kind, code: err instanceof Error ? err.name : 'UNKNOWN' });
        return redirectTo(entryPageWithMarker(target, search));
    }
    return redirectTo(location ?? entryPageWithMarker(target, search));
});
