'use client';

/**
 * A workspace page reached at the workspace's ALIAS (collab-1, audit A-118: the name-derived slug it had before it was
 * given a neutral one; src/lib/workspace/slug-alias.ts) moves itself to the same place at the workspace's own slug.
 *
 * It moves ONLY once the new address is known to be admitted. A cookie minted before the rename claims only the old
 * slug, and the proxy's gate refuses the new address until the claims are read again, so a move made on a guess sends
 * the author to /no-workspace. Each attempt therefore:
 *
 *   1. has the session's membership claims read again (`refreshSessionWorkspaces`), and stops when that fails (no
 *      answer, or the session route answered an error);
 *   2. asks the gate itself: one workspace read at the new slug (the bell's unread count, which every member and
 *      collaborator may make). The session route answers 200 even when it could not read the claims (the `jwt`
 *      callback keeps the old ones, `refreshMembershipClaims`' `unavailable`), and only the gate can say whether the
 *      cookie now admits the new slug: a 403 there is the edge refusing it;
 *   3. replaces the address, so the alias leaves the history and every later request names the neutral slug.
 *
 * An attempt that stops leaves the page at the alias, which the cookie's own gate admits. It is tried again after each
 * of `MOVE_RETRY_DELAYS_MS`, then left there: the page works at the alias, and `SessionClaimsKeeper` reads the claims
 * again within an age. The timers live in the effect and are cleared with it. Renders nothing.
 */
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { refreshSessionWorkspaces } from '@/lib/auth/session-refresh';
import { NOTIFICATIONS_API } from '@/lib/notifications/api-client';
import { movedWorkspaceAddress } from '@/lib/workspace/slug-alias';

/** The waits before the second and third attempts; after the last, the page stays at the alias. */
export const MOVE_RETRY_DELAYS_MS: readonly number[] = [2_000, 8_000];

/** Whether this session's cookie now reaches the workspace at `slug`: a read there that the gate (and the route) admit. */
async function admittedAt(slug: string): Promise<boolean> {
    try {
        const res = await fetch(NOTIFICATIONS_API.unreadCount(slug), { credentials: 'same-origin', cache: 'no-store' });
        return res.ok;
    } catch {
        return false;
    }
}

export function WorkspaceAddressMoved({ from, to }: { from: string; to: string }) {
    const router = useRouter();
    useEffect(() => {
        let cancelled = false;
        let timer: number | undefined;

        /** One attempt: true when it is done (moved, or nothing to move), false when it should be tried again. */
        const attemptMove = async (): Promise<boolean> => {
            if (!(await refreshSessionWorkspaces())) return false;
            if (cancelled) return true;
            if (!(await admittedAt(to))) return false;
            if (cancelled) return true;
            const next = movedWorkspaceAddress(window.location, from, to);
            if (next) router.replace(next);
            return true;
        };

        const run = async (attempt: number) => {
            const done = await attemptMove();
            if (done || cancelled) return;
            const delay = MOVE_RETRY_DELAYS_MS[attempt];
            if (delay === undefined) return;
            timer = window.setTimeout(() => void run(attempt + 1), delay);
        };

        void run(0);
        return () => {
            cancelled = true;
            if (timer !== undefined) window.clearTimeout(timer);
        };
    }, [from, to, router]);
    return null;
}
