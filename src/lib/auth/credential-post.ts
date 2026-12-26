/**
 * Which NextAuth POSTs start or finish a sign-in, and so are charged `LOGIN_LIMIT`
 * (src/app/api/auth/[...nextauth]/route.ts): the `/signin/<provider>` starts, and the test sign-in's callback (the
 * one callback that is a POST from the browser; a provider's own callback is the provider's redirect, and Apple's
 * form POST is Apple's). Matched case-insensitively: over-charging costs nothing.
 */
import { TEST_SIGN_IN_PROVIDER_ID } from './sign-in-providers';

export function carriesCredential(segments: readonly string[] | undefined): boolean {
    const [action, provider] = (segments ?? []).map((s) => s.toLowerCase());
    return (action === 'callback' && provider === TEST_SIGN_IN_PROVIDER_ID) || action === 'signin';
}

/**
 * NextAuth's client-log beacon, `POST /api/auth/_log`: it needs no session and no CSRF token, and NextAuth would hand
 * its body's `level` and `code` straight to our logger. The app needs nothing from it, so the route answers it 204
 * without reading the body or calling NextAuth (audit A-2).
 */
export function isClientLogBeacon(segments: readonly string[] | undefined): boolean {
    return (segments?.[0] ?? '').toLowerCase() === '_log';
}

/**
 * The largest POST body the auth route hands to NextAuth, which parses it itself (`req.json()` / `req.text()`, with
 * no bound of its own). NextAuth's POSTs are a CSRF token, a callback URL and, for the test sign-in, an address: a few
 * hundred bytes. A longer body is refused 413 before NextAuth reads it (CLAUDE.md "Request bodies").
 */
export const AUTH_POST_BODY_MAX_BYTES = 64 * 1024;

/** The longest NextAuth log code our logger records: its own codes are short constants (`OAUTH_CALLBACK_ERROR`). */
export const NEXTAUTH_LOG_CODE_MAX = 64;
