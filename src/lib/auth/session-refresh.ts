/**
 * The browser's ways to have NextAuth rewrite the session cookie, so the proxy's workspace gate reads current
 * membership claims (issue #12). Client-safe: `fetch` and storage only. The app mounts no `<SessionProvider>`, so
 * nothing calls NextAuth's session route unless a page does it on purpose.
 *
 *   refreshSessionWorkspaces()   an explicit session update (the `jwt` callback's `trigger: 'update'`): the claims are
 *                                read again now. After anything that adds a workspace the person will open next —
 *                                an accepted invitation, a restored workspace — and before navigating into it.
 *   keepSessionClaimsFresh()     a plain read of the session route, at most once per MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS
 *                                in this browser: the callback re-reads the claims when they are older than that age.
 *
 * Both resolve a boolean rather than throwing: the caller navigates either way, and the gate decides from the cookie
 * that is actually there. Calls are made ONE AT A TIME in this page (`inTurn`): each response rewrites the whole cookie,
 * so an earlier read answering after a later update would put the older claims back. Moved from
 * `src/lib/collaboration/api-client.ts`.
 */
import { MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS } from './claims-age';
import { uiStorageKey } from '@/lib/ui-storage';

const SESSION_ROUTE = '/api/auth/session';

let turn: Promise<unknown> = Promise.resolve();

/** Run `call` after every session-route call this page started before it has settled. */
function inTurn<T>(call: () => Promise<T>): Promise<T> {
    const next = turn.then(call, call);
    turn = next.catch(() => undefined);
    return next;
}

/** Re-read the session's workspace list now (an explicit update, with NextAuth's CSRF token). */
export function refreshSessionWorkspaces(): Promise<boolean> {
    return inTurn(updateSession);
}

async function updateSession(): Promise<boolean> {
    try {
        const csrf = await fetch('/api/auth/csrf', { credentials: 'same-origin', cache: 'no-store' }).then((r) => (r.ok ? (r.json() as Promise<{ csrfToken?: string }>) : {}));
        const res = await fetch(SESSION_ROUTE, {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ csrfToken: (csrf as { csrfToken?: string }).csrfToken ?? '', data: {} }),
        });
        if (res.ok) rememberTouch(Date.now());
        return res.ok;
    } catch {
        return false;
    }
}

/** When this browser last had the session route rewrite the cookie (any tab), in ms; null when unknown. */
export const SESSION_TOUCH_KEY = uiStorageKey('session-claims-touched');

function lastTouch(): number | null {
    try {
        const raw = window.localStorage.getItem(SESSION_TOUCH_KEY);
        const n = raw === null ? NaN : Number(raw);
        return Number.isFinite(n) ? n : null;
    } catch {
        return null;
    }
}

function rememberTouch(at: number): void {
    try {
        window.localStorage.setItem(SESSION_TOUCH_KEY, String(at));
    } catch {
        // No storage (a private window, blocked site data): every call reads the route, which is still bounded by the
        // caller's own cadence.
    }
}

/**
 * Read the session route when this browser has not for an age. True when it read it. A remembered time in the future
 * (a clock moved back) is not trusted.
 */
export async function keepSessionClaimsFresh(now: number = Date.now()): Promise<boolean> {
    const last = lastTouch();
    if (last !== null && last <= now && now - last < MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS * 1000) return false;
    rememberTouch(now);
    return inTurn(async () => {
        try {
            const res = await fetch(SESSION_ROUTE, { credentials: 'same-origin', cache: 'no-store' });
            return res.ok;
        } catch {
            return false;
        }
    });
}
