/**
 * The NextAuth v4 endpoints: /api/auth/csrf, /session, /providers, /signin,
 * /callback/*, /signout.
 *
 * Sign-in is social only (owner decision 2026-12-10): there is no password to
 * guess here. Rate limits, two layers:
 *   - the edge auth tier (src/lib/rate-limit/authRateLimit.ts), per client address;
 *   - here, `LOGIN_LIMIT` (10 per 15 minutes, then a 15-minute lockout) on the
 *     POSTs that start a sign-in (and the test sign-in's callback), keyed on
 *     the IP (the body is NextAuth's to parse); every other POST (sign-out, a
 *     session update) gets the default mutation budget.
 *
 * Every POST body handed to NextAuth is read to at most `AUTH_POST_BODY_MAX_BYTES` first (413 past it): NextAuth parses
 * it with no bound of its own. NextAuth's client-log beacon (`_log`) is answered 204 unread and never reaches NextAuth,
 * which would log the body's `code` at the level the body names (audit A-2).
 *
 * Apple's callback is a cross-site form POST, which carries none of NextAuth's
 * SameSite=Lax cookies (the PKCE verifier, the callback URL). It is answered
 * with a page that re-posts the same fields from this origin
 * (`apple-form-post-relay.ts`, issue #106 items 4 and 5), so every auth cookie
 * stays SameSite=Lax and the relayed POST reaches NextAuth with them.
 *
 * Adapted from inflect-compliance's route (see docs/carve-manifest.md).
 */
import { NextRequest } from 'next/server';
import NextAuth from 'next-auth';
import { getTranslations } from 'next-intl/server';
import { authOptions } from '@/auth';
import { withApiErrorHandling } from '@/lib/errors/api';
import { CROSS_ORIGIN_ALLOWED } from '@/lib/security/same-origin';
import { LOGIN_LIMIT } from '@/lib/security/rate-limit';
import { AUTH_POST_BODY_MAX_BYTES, carriesCredential, isClientLogBeacon } from '@/lib/auth/credential-post';
import { runWritingSessionCookie } from '@/lib/auth/claims-refresh';
import { APPLE_RELAY_BODY_MAX_BYTES, appleRelayFields, appleRelayResponse, needsAppleFormPostRelay } from '@/lib/auth/apple-form-post-relay';
import { readBoundedBytes } from '@/lib/http/bounded-body';
import { CSP_NONCE_HEADER } from '@/lib/security/csp';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ nextauth: string[] }> };

const handler = NextAuth(authOptions) as (req: NextRequest, ctx: { params: { nextauth: string[] } }) => Promise<Response>;

/**
 * A POST's body read to at most `AUTH_POST_BODY_MAX_BYTES` (413 past it, never read in full) and handed on as those
 * bytes: NextAuth parses the body itself with no bound (audit A-2). Its cookies and headers come from the request's own
 * store (`next/headers`), so the copy loses nothing.
 */
async function withBoundedBody(req: NextRequest): Promise<NextRequest> {
    if (req.method !== 'POST') return req;
    const bytes = await readBoundedBytes(req, AUTH_POST_BODY_MAX_BYTES);
    return new NextRequest(req.url, { method: req.method, headers: req.headers, body: bytes.byteLength > 0 ? Buffer.from(bytes) : null });
}

// The one place the re-signed session cookie is written back, so the `jwt` callback re-reads stale membership claims
// only here (issue #12, `@/lib/auth/claims-refresh`).
async function delegate(req: NextRequest, ctx: RouteContext): Promise<Response> {
    const params = await ctx.params;
    const bounded = await withBoundedBody(req);
    return runWritingSessionCookie(() => handler(bounded, { params }));
}

/** NextAuth's client-log beacon, dropped unread (`isClientLogBeacon`): nothing it says reaches a log line. */
async function dropClientLog(): Promise<Response> {
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}

/** Apple's cross-site form POST, answered with the same fields re-posted from this origin (never handed to NextAuth). */
async function relayAppleFormPost(req: NextRequest): Promise<Response> {
    const fields = appleRelayFields(new TextDecoder().decode(await readBoundedBytes(req, APPLE_RELAY_BODY_MAX_BYTES)));
    const t = await getTranslations('auth.appleRelay');
    return appleRelayResponse(fields, req.headers.get(CSP_NONCE_HEADER), { title: t('title'), continueLabel: t('continue') });
}

// NextAuth's endpoints skip the cross-origin check (audit A-123): Apple's callback IS a cross-site form POST, and every
// POST NextAuth acts on carries its own double-submit CSRF token. The sign-in budget is keyed on the address alone
// (`getUserId: () => null`): it bounds how fast one address starts sign-ins, whoever it is signed in as.
const NEXTAUTH_OPTIONS = { crossOrigin: CROSS_ORIGIN_ALLOWED } as const;
const appleRelayPost = withApiErrorHandling<RouteContext>(relayAppleFormPost, NEXTAUTH_OPTIONS);
const credentialPost = withApiErrorHandling<RouteContext>(delegate, { ...NEXTAUTH_OPTIONS, rateLimit: { config: LOGIN_LIMIT, scope: 'login', getUserId: () => null } });
const otherPost = withApiErrorHandling<RouteContext>(delegate, NEXTAUTH_OPTIONS);
const clientLogPost = withApiErrorHandling<RouteContext>(dropClientLog, NEXTAUTH_OPTIONS);

export const GET = withApiErrorHandling<RouteContext>(delegate, NEXTAUTH_OPTIONS);

export async function POST(req: NextRequest, ctx: RouteContext): Promise<Response> {
    const params = await ctx.params;
    const resolved: RouteContext = { params: Promise.resolve(params) };
    if (needsAppleFormPostRelay({ method: req.method, segments: params.nextauth, searchParams: req.nextUrl.searchParams, headers: req.headers })) {
        return appleRelayPost(req, resolved);
    }
    if (isClientLogBeacon(params.nextauth)) return clientLogPost(req, resolved);
    return carriesCredential(params.nextauth) ? credentialPost(req, resolved) : otherPost(req, resolved);
}
