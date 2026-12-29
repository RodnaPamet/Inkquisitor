/**
 * NextAuth v4 configuration. SIGN-IN IS SOCIAL ONLY (owner decision 2026-12-10, D44): Google, Microsoft and Apple,
 * each registered only when every one of its variables is set. There is no email-and-password provider. JWT sessions,
 * each backed by a `UserSession` row.
 *
 *   providers   google     GOOGLE_CLIENT_ID / _SECRET.
 *               azure-ad   MICROSOFT_CLIENT_ID / _SECRET, the multi-tenant `common` endpoint (work, school and
 *                          personal accounts). Its profile is the ID token's claims alone: the provider's default
 *                          fetches a photo from Microsoft Graph with the access token, which we never send anywhere.
 *               apple      APPLE_CLIENT_ID / _TEAM_ID / _KEY_ID / _PRIVATE_KEY. Apple's client secret is a short-lived
 *                          JWT signed with the key (`currentAppleClientSecret`), read afresh by a getter.
 *               test-sign-in   ONLY where `testSignInEnabled` says so (`AUTH_TEST_SIGN_IN=1`; in production only on a
 *                          loopback server, with a WARN at every start): whoever names an address is that account.
 *                          The suites' and a local machine's way in. Never registered otherwise.
 *   signIn      A social sign-in → `resolveSocialSignIn` (src/app-layer/usecases/sign-up.ts): REFUSES an address its
 *               provider did not vouch for (`oauthEmailIsVerified`), answers the linked account, links the identity to
 *               the account holding the same vouched address, or provisions a new one with its workspace — a NEW one
 *               only within the sign-up throttle (7.H-a; `?error=SignUpThrottled` past it).
 *   jwt         At sign-in: resolve the database user, read the membership claims, record a `UserSession` (throws if
 *               it cannot: an unrevocable session is not handed out), audit USER_SIGNED_IN. On every later pass:
 *               `verifySession` — a revoked, expired or missing row, or a bumped `sessionVersion`, THROWS
 *               `SessionRevokedError`, so `getServerSession` returns null. Never a flag. The membership claims are
 *               read again on an explicit update, or once older than MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS (5 min) on a
 *               pass that writes the cookie back (`refreshMembershipClaims`, issue #12).
 *   session     Exposes id, email (the account's STORED address, read with the membership claims: issue #106 item 6),
 *               name and image. Nothing else.
 *   signOut     Revokes the session's row and audits USER_SIGNED_OUT.
 *
 * Adapted from inflect-compliance's `src/auth.ts` (see docs/carve-manifest.md). Dropped: SAML and OIDC SSO, SCIM, the
 * MFA policy, API keys, invites, and the Prisma adapter (accounts are created by the sign-up usecase, so the adapter
 * would be a second writer).
 */
import { getServerSession, type NextAuthOptions, type Session } from 'next-auth';
import AppleProvider from 'next-auth/providers/apple';
import AzureADProvider from 'next-auth/providers/azure-ad';
import CredentialsProvider from 'next-auth/providers/credentials';
import GoogleProvider from 'next-auth/providers/google';
import { env } from '@/env';
import { currentAppleClientSecret } from '@/lib/auth/apple-client-secret';
import { authSecret } from '@/lib/auth/auth-secret';
import { NEXTAUTH_LOG_CODE_MAX } from '@/lib/auth/credential-post';
import { passWritesSessionCookie } from '@/lib/auth/claims-refresh';
import { applyMembershipClaims, refreshMembershipClaims } from '@/lib/auth/membership-claims';
import { SessionRevokedError } from '@/lib/auth/session-revoked';
import {
    SOCIAL_PROVIDER_IDS,
    TEST_SIGN_IN_PROVIDER_ID,
    configuredSocialProviders,
    testSignInEnabled,
    type AuthEnvRecord,
    type SocialProviderId,
} from '@/lib/auth/social-providers';
import { recordUserAuthEvent } from '@/lib/audit/user-auth-events';
import { capabilities, editionVariables } from '@/lib/edition';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { extractErrorMeta, logger } from '@/lib/observability/logger';
import {
    SESSION_MAX_AGE_SECONDS,
    recordNewSession,
    revokeSessionBySessionId,
    verifySession,
} from '@/lib/security/session-tracker';
import { SIGN_UP_THROTTLED_SIGN_IN_ERROR, SignUpThrottledError } from '@/lib/security/sign-up-rate-limit';
import { resolveSocialSignIn, resolveTestSignIn, UnvouchedEmailError } from '@/app-layer/usecases/sign-up';

/** The sign-in configuration as the one reading of it (`social-providers.ts`) takes it; exported for its test. */
export function authEnv(): AuthEnvRecord {
    return {
        NODE_ENV: env.NODE_ENV,
        ...editionVariables(env),
        APP_URL: env.APP_URL,
        NEXTAUTH_URL: env.NEXTAUTH_URL,
        GOOGLE_CLIENT_ID: env.GOOGLE_CLIENT_ID,
        GOOGLE_CLIENT_SECRET: env.GOOGLE_CLIENT_SECRET,
        MICROSOFT_CLIENT_ID: env.MICROSOFT_CLIENT_ID,
        MICROSOFT_CLIENT_SECRET: env.MICROSOFT_CLIENT_SECRET,
        APPLE_CLIENT_ID: env.APPLE_CLIENT_ID,
        APPLE_TEAM_ID: env.APPLE_TEAM_ID,
        APPLE_KEY_ID: env.APPLE_KEY_ID,
        APPLE_PRIVATE_KEY: env.APPLE_PRIVATE_KEY,
        AUTH_TEST_SIGN_IN: env.AUTH_TEST_SIGN_IN,
    };
}

export interface SignInOptions {
    /** The configured providers, in the order the page shows them. */
    providers: SocialProviderId[];
    /** Whether the test sign-in is registered (a loopback test server, a development machine). */
    testSignIn: boolean;
}

/** What the sign-in page offers. */
export function signInOptions(): SignInOptions {
    const e = authEnv();
    // Where the way in is not a provider (the local edition, whose start-up refuses their variables too) there is none.
    return { providers: capabilities(e).signIn === 'SOCIAL' ? configuredSocialProviders(e) : [], testSignIn: testSignInEnabled(e) };
}

/** The error a sign-in reports when its provider did not vouch for the address. */
export const UNVOUCHED_EMAIL_SIGN_IN_ERROR = 'EmailNotVerified';

/**
 * The error a sign-in reports when resolving the account failed for any other reason (a database outage, a bug). A
 * fixed code, never the error's message: NextAuth would put a thrown message into the sign-in redirect's address, and a
 * Prisma or driver message names the database host (audit A-3). The sign-in page words it generically.
 */
export const SIGN_IN_FAILED_SIGN_IN_ERROR = 'SignInFailed';

function headerValue(headers: unknown, name: string): string | undefined {
    if (!headers || typeof headers !== 'object') return undefined;
    const value = (headers as Record<string, unknown>)[name];
    return typeof value === 'string' ? value : undefined;
}

function buildProviders(): NextAuthOptions['providers'] {
    const { providers: configured, testSignIn } = signInOptions();
    const providers: NextAuthOptions['providers'] = [];
    if (configured.includes('google')) {
        providers.push(
            GoogleProvider({
                clientId: env.GOOGLE_CLIENT_ID as string,
                clientSecret: env.GOOGLE_CLIENT_SECRET as string,
                authorization: { params: { scope: 'openid email profile' } },
            }),
        );
    }
    if (configured.includes('azure-ad')) {
        providers.push(
            AzureADProvider({
                clientId: env.MICROSOFT_CLIENT_ID as string,
                clientSecret: env.MICROSOFT_CLIENT_SECRET as string,
                tenantId: 'common',
                authorization: { params: { scope: 'openid profile email' } },
                // The ID token's claims alone. (The provider's default also asks Microsoft Graph for a photo.)
                profile(profile) {
                    return { id: profile.sub, name: profile.name ?? null, email: profile.email ?? null, image: null };
                },
            }),
        );
    }
    if (configured.includes('apple')) {
        const material = {
            clientId: env.APPLE_CLIENT_ID as string,
            teamId: env.APPLE_TEAM_ID as string,
            keyId: env.APPLE_KEY_ID as string,
            privateKey: env.APPLE_PRIVATE_KEY as string,
        };
        providers.push(
            AppleProvider({
                clientId: material.clientId,
                // Read on every request next-auth handles: the secret is a JWT that expires, minted from the key.
                // It NEVER throws: next-auth reads every provider's options on every request it handles (a session
                // read included), so a throw here would refuse every session, Google's and Microsoft's with it. An
                // unusable key (production refuses to start with one) leaves only Apple's own sign-in failing.
                get clientSecret() {
                    try {
                        return currentAppleClientSecret(material);
                    } catch {
                        logger.error('auth.apple_client_secret_failed', { component: 'auth' });
                        return '';
                    }
                },
            }),
        );
    }
    if (testSignIn) {
        providers.push(
            CredentialsProvider({
                id: TEST_SIGN_IN_PROVIDER_ID,
                name: 'Test sign-in',
                credentials: { email: { label: 'Email', type: 'email' }, name: { label: 'Name', type: 'text' } },
                async authorize(credentials, req) {
                    // Asked again at the call: the provider exists only where this is true, and must not act elsewhere.
                    if (!testSignInEnabled(authEnv())) return null;
                    try {
                        const resolved = await resolveTestSignIn(
                            { email: credentials?.email ?? '', name: credentials?.name },
                            { requestId: headerValue(req?.headers, 'x-request-id') },
                        );
                        return { id: resolved.userId, email: resolved.email, name: resolved.name };
                    } catch {
                        return null;
                    }
                },
            }),
        );
    }
    return providers;
}

function isSocialProvider(provider: string): provider is SocialProviderId {
    return (SOCIAL_PROVIDER_IDS as readonly string[]).includes(provider);
}

/** The database user a sign-in resolves to. */
async function resolveSignInUserId(user: { id?: string | null }, provider: string, providerAccountId: string): Promise<string | null> {
    if (provider === TEST_SIGN_IN_PROVIDER_ID) return testSignInEnabled(authEnv()) ? (user.id ?? null) : null;
    if (!isSocialProvider(provider)) return null;
    const link = await runWithoutRls({ reason: 'auth-identity' }, (db) =>
        db.account.findUnique({
            where: { provider_providerAccountId: { provider, providerAccountId } },
            select: { userId: true },
        }),
    );
    return link?.userId ?? null;
}

export const authOptions: NextAuthOptions = {
    providers: buildProviders(),
    pages: { signIn: '/login', error: '/login' },
    session: { strategy: 'jwt', maxAge: SESSION_MAX_AGE_SECONDS },
    secret: authSecret(),
    // NO `cookies` override: every auth cookie is NextAuth's own default, SameSite=Lax, for every provider (issue #106
    // item 5). NextAuth 4 has one cookie table for all providers, so 7.2's SameSite=None PKCE cookie for Apple was
    // SameSite=None for Google's and Microsoft's flows too. Apple's cross-site form POST is relayed same-origin instead
    // (`src/lib/auth/apple-form-post-relay.ts`, the auth route), so its PKCE verifier and callback URL ride a Lax cookie.
    logger: {
        error(code, metadata) {
            if (metadata instanceof SessionRevokedError) {
                logger.info('auth.session_refused', { component: 'auth', reason: metadata.reason });
                return;
            }
            logger.error('auth.nextauth_error', {
                component: 'auth',
                // Capped: a code is NextAuth's own constant, and nothing a request writes may become a long line (A-2).
                code: String(code).slice(0, NEXTAUTH_LOG_CODE_MAX),
                errorName: metadata instanceof Error ? metadata.name : undefined,
            });
        },
        warn(code) {
            logger.warn('auth.nextauth_warning', { component: 'auth', code: String(code).slice(0, NEXTAUTH_LOG_CODE_MAX) });
        },
        debug() {
            // next-auth's debug output carries tokens and profiles; never forwarded.
        },
    },
    callbacks: {
        async signIn({ account, profile, user }) {
            if (!account) return false;
            // The test sign-in resolved its account in `authorize`, and exists only where it is allowed.
            if (account.provider === TEST_SIGN_IN_PROVIDER_ID) return testSignInEnabled(authEnv());
            if (!isSocialProvider(account.provider)) return false;
            const claims = (profile ?? null) as Record<string, unknown> | null;
            try {
                await resolveSocialSignIn({
                    provider: account.provider,
                    providerAccountId: account.providerAccountId,
                    profile: claims,
                    name: typeof claims?.name === 'string' ? claims.name : (user?.name ?? null),
                    image: typeof claims?.picture === 'string' ? claims.picture : null,
                });
                return true;
            } catch (err) {
                if (err instanceof UnvouchedEmailError) return `/login?error=${UNVOUCHED_EMAIL_SIGN_IN_ERROR}`;
                // 7.H-a: too many NEW accounts from this client address this hour (an existing account is never refused).
                if (err instanceof SignUpThrottledError) return `/login?error=${SIGN_UP_THROTTLED_SIGN_IN_ERROR}`;
                // Anything else is logged by name and code only, and answered with a fixed code: a thrown message would
                // reach the address bar, the browser history and every access log on the way (audit A-3).
                logger.error('auth.sign_in_failed', { component: 'auth', provider: account.provider, error: extractErrorMeta(err) });
                return `/login?error=${SIGN_IN_FAILED_SIGN_IN_ERROR}`;
            }
        },

        async jwt({ token, user, account, trigger }) {
            if (account && user) {
                const userId = await resolveSignInUserId(user, account.provider, account.providerAccountId);
                if (!userId) throw new Error('The sign-in resolved to no account');
                await applyMembershipClaims(token, userId);
                token.provider = account.provider;
                const recorded = await recordNewSession({ userId });
                token.userSessionId = recorded.sessionId;
                await recordUserAuthEvent({
                    userId,
                    action: 'USER_SIGNED_IN',
                    details: { method: account.provider, sessionRowId: recorded.rowId },
                });
                return token;
            }

            if (!token.userId || !token.userSessionId) throw new SessionRevokedError('session_missing');
            const verdict = await verifySession(token.userSessionId);
            switch (verdict.status) {
                case 'revoked':
                case 'expired':
                    throw new SessionRevokedError('session_revoked');
                case 'missing':
                    throw new SessionRevokedError('session_missing');
                case 'active':
                    if (verdict.userId !== token.userId) throw new SessionRevokedError('session_missing');
                    if (verdict.sessionVersion > (token.sessionVersion ?? 0)) {
                        throw new SessionRevokedError('session_version_bumped');
                    }
                    break;
                case 'unavailable':
                    // A database blip lets the request through; the next pass checks again.
                    break;
            }

            // The membership claims: re-read on an explicit update, or once older than MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS on
            // a pass that writes the cookie back (issue #12; `claims-refresh.ts` says why only there). Never on every request.
            await refreshMembershipClaims(token, { force: trigger === 'update', writesCookie: passWritesSessionCookie() });
            return token;
        },

        async session({ session, token }) {
            session.user = {
                id: token.userId ?? '',
                email: token.email ?? '',
                name: token.name ?? null,
                image: token.picture ?? null,
            };
            return session;
        },
    },
    events: {
        async signOut({ token }) {
            const sessionId = token?.userSessionId;
            const userId = token?.userId;
            if (!sessionId || !userId) return;
            const revoked = await revokeSessionBySessionId(sessionId, 'signout').catch(() => false);
            if (revoked) await recordUserAuthEvent({ userId, action: 'USER_SIGNED_OUT', details: { method: token.provider ?? null } });
        },
    },
};

/** The current session in a server component or route handler, or null. */
export async function auth(): Promise<Session | null> {
    return getServerSession(authOptions);
}
