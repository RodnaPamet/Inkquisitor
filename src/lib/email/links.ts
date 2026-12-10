/**
 * The links an email carries (Phase 7.2, D44), built on the deployment's own origin (`APP_URL`), never on a request's
 * host: an email is read long after, and elsewhere than, the request that caused it.
 *
 * A link's token travels in the URL's FRAGMENT (`#token=…`). A fragment is never sent to a server, so the token
 * reaches no access log, no proxy, no trace's `http.target` and no `Referer`; the page reads it in the browser and
 * POSTs it in a request body. The one exception is RFC 8058's one-click unsubscribe address, which a mail client POSTs
 * to and so must carry its token in the query; that token only turns one email category off.
 */
import { env } from '@/env';
import type { LifecycleEmailCategory } from './vocabulary';
import { signUnsubscribe } from './unsubscribe-token';

/** The origin email links are built on. Production requires APP_URL once a mail server is configured (start-up check). */
export function emailBaseUrl(): string {
    const configured = (env.APP_URL ?? env.NEXTAUTH_URL ?? '').trim();
    return (configured || 'http://localhost:3000').replace(/\/+$/, '');
}

export const EMAIL_PATHS = {
    verifyEmail: '/verify-email',
    resetPassword: '/reset-password',
    unsubscribe: '/unsubscribe',
    unsubscribeApi: '/api/email/unsubscribe',
} as const;

export function verifyEmailUrl(rawToken: string): string {
    return `${emailBaseUrl()}${EMAIL_PATHS.verifyEmail}#token=${rawToken}`;
}

export function resetPasswordUrl(rawToken: string): string {
    return `${emailBaseUrl()}${EMAIL_PATHS.resetPassword}#token=${rawToken}`;
}

export function unsubscribeLinks(userId: string, category: LifecycleEmailCategory): { appUrl: string; unsubscribeUrl: string; unsubscribePostUrl: string } {
    const token = signUnsubscribe({ userId, category });
    const base = emailBaseUrl();
    return {
        appUrl: `${base}/`,
        unsubscribeUrl: `${base}${EMAIL_PATHS.unsubscribe}#t=${token}`,
        unsubscribePostUrl: `${base}${EMAIL_PATHS.unsubscribeApi}?t=${encodeURIComponent(token)}`,
    };
}
