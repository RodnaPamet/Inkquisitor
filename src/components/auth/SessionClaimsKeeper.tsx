'use client';

/**
 * Keeps the session cookie's membership claims current while a page of the app is open (issue #12). The app mounts no
 * `<SessionProvider>`, and the `jwt` callback re-reads claims older than MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS only on
 * NextAuth's own route, the one pass that writes the cookie back. So this reads that route — on mount, when the tab
 * comes back into view, and once an age while it stays open — at most once an age in this browser
 * (`keepSessionClaimsFresh`). A workspace joined or restored on another device then reaches the proxy's gate, and a
 * removed membership leaves it, without signing in again.
 *
 * `refreshNow` (the no-workspace page, when the database lists a workspace the person belongs to) asks for an explicit
 * update on mount instead: the gate may have sent them there for a claim that is merely old.
 *
 * Renders nothing. The interval lives in the effect and is cleared with it (no module-scope timer).
 */
import { useEffect } from 'react';
import { MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS } from '@/lib/auth/claims-age';
import { keepSessionClaimsFresh, refreshSessionWorkspaces } from '@/lib/auth/session-refresh';

export function SessionClaimsKeeper({ refreshNow = false }: { refreshNow?: boolean }) {
    useEffect(() => {
        const keep = () => void keepSessionClaimsFresh();
        if (refreshNow) void refreshSessionWorkspaces();
        else keep();
        const onVisible = () => {
            if (document.visibilityState === 'visible') keep();
        };
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('focus', keep);
        const timer = window.setInterval(keep, MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS * 1000);
        return () => {
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('focus', keep);
            window.clearInterval(timer);
        };
    }, [refreshNow]);
    return null;
}
