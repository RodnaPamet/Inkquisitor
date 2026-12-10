'use client';

/**
 * "Who else has this open" (Phase 7.3, D45): a heartbeat every `PRESENCE_HEARTBEAT_MS` while the tab is visible,
 * answering the other members recorded on the same subject within `PRESENCE_TTL_MS`. Ids and names only; a failed
 * heartbeat shows nobody (presence is a courtesy, never a lock — the version locks are unchanged). The timer lives in
 * the component's effect and is cleared with it.
 */
import { useEffect, useState } from 'react';
import { bibleFetch } from '@/lib/bible/api-client';
import { COLLAB_API, type PresenceView } from '@/lib/collaboration/api-client';
import { PRESENCE_HEARTBEAT_MS } from '@/lib/collaboration/vocabulary';

export function usePresence(workspaceSlug: string, bookId: string, subject: string | null): PresenceView {
    const [view, setView] = useState<PresenceView>({ others: [], more: false });
    useEffect(() => {
        if (!subject) return;
        let stopped = false;
        const beat = () => {
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
            bibleFetch<PresenceView>(COLLAB_API.presence(workspaceSlug, bookId), { method: 'POST', body: { subject } })
                .then((v) => {
                    if (!stopped) setView(v);
                })
                .catch(() => {
                    if (!stopped) setView({ others: [], more: false });
                });
        };
        beat();
        const timer = setInterval(beat, PRESENCE_HEARTBEAT_MS);
        return () => {
            stopped = true;
            clearInterval(timer);
        };
    }, [workspaceSlug, bookId, subject]);
    return view;
}
