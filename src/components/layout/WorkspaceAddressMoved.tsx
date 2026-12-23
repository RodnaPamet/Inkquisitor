'use client';

/**
 * A workspace page reached at the workspace's ALIAS (collab-1, audit A-118: the name-derived slug it had before it was
 * given a neutral one; src/lib/workspace/slug-alias.ts) moves itself to the same place at the workspace's own slug.
 *
 * It first has the session's membership claims read again (`refreshSessionWorkspaces`): a cookie minted before the
 * rename claims only the old slug, and the proxy's gate would refuse the new address it is about to open. Then it
 * replaces the address, so the alias leaves the history and every later request names the neutral slug. Renders
 * nothing.
 */
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { refreshSessionWorkspaces } from '@/lib/auth/session-refresh';
import { movedWorkspaceAddress } from '@/lib/workspace/slug-alias';

export function WorkspaceAddressMoved({ from, to }: { from: string; to: string }) {
    const router = useRouter();
    useEffect(() => {
        let cancelled = false;
        void (async () => {
            await refreshSessionWorkspaces();
            if (cancelled) return;
            const next = movedWorkspaceAddress(window.location, from, to);
            if (next) router.replace(next);
        })();
        return () => {
            cancelled = true;
        };
    }, [from, to, router]);
    return null;
}
