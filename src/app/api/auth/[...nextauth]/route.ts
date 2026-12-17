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
 * Apple's callback is a cross-site form POST, which carries none of NextAuth's
 * SameSite=Lax cookies (the PKCE verifier, the callback URL). It is answered
 * with a page that re-posts the same fields from this origin
 * (`apple-form-post-relay.ts`, issue #106 items 4 and 5), so every auth cookie
 * stays SameSite=Lax and the relayed POST reaches NextAuth with them.
 *
 * Adapted from inflect-compliance's route (see docs/carve-manifest.md).
 */
import type { NextRequest } from 'next/server';
import NextAuth from 'next-auth';
import { getTranslations } from 'next-intl/server';
import { authOptions } from '@/auth';
import { withApiErrorHandling } from '@/lib/errors/api';
import { LOGIN_LIMIT } from '@/lib/security/rate-limit';
import { carriesCredential } from '@/lib/auth/credential-post';
import { runWritingSessionCookie } from '@/lib/auth/claims-refresh';
import { APPLE_RELAY_BODY_MAX_BYTES, appleRelayFields, appleRelayResponse, needsAppleFormPostRelay } from '@/lib/auth/apple-form-post-relay';
import { readBoundedBytes } from '@/lib/http/bounded-body';
import { CSP_NONCE_HEADER } from '@/lib/security/csp';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ nextauth: string[] }> };

const handler = NextAuth(authOptions) as (req: NextRequest, ctx: { params: { nextauth: string[] } }) => Promise<Response>;

// The one place the re-signed session cookie is written back, so the `jwt` callback re-reads stale membership claims
// only here (issue #12, `@/lib/auth/claims-refresh`).
async function delegate(req: NextRequest, ctx: RouteContext): Promise<Response> {
    const params = await ctx.params;
    return runWritingSessionCookie(() => handler(req, { params }));
}

/** Apple's cross-site form POST, answered with the same fields re-posted from this origin (never handed to NextAuth). */
async function relayAppleFormPost(req: NextRequest): Promise<Response> {
    const fields = appleRelayFields(new TextDecoder().decode(await readBoundedBytes(req, APPLE_RELAY_BODY_MAX_BYTES)));
    const t = await getTranslations('auth.appleRelay');
    return appleRelayResponse(fields, req.headers.get(CSP_NONCE_HEADER), { title: t('title'), continueLabel: t('continue') });
}

const appleRelayPost = withApiErrorHandling<RouteContext>(relayAppleFormPost);
const credentialPost = withApiErrorHandling<RouteContext>(delegate, { rateLimit: { config: LOGIN_LIMIT, scope: 'login' } });
const otherPost = withApiErrorHandling<RouteContext>(delegate);

export const GET = withApiErrorHandling<RouteContext>(delegate);

export async function POST(req: NextRequest, ctx: RouteContext): Promise<Response> {
    const params = await ctx.params;
    const resolved: RouteContext = { params: Promise.resolve(params) };
    if (needsAppleFormPostRelay({ method: req.method, segments: params.nextauth, searchParams: req.nextUrl.searchParams, headers: req.headers })) {
        return appleRelayPost(req, resolved);
    }
    return carriesCredential(params.nextauth) ? credentialPost(req, resolved) : otherPost(req, resolved);
}
