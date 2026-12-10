'use client';

/**
 * A plan refusal in words (Phase 7.1, D43 item 3): 403 PLAN_LIMIT_EXCEEDED, PLAN_FEATURE_REQUIRED or (#97)
 * BOOK_READ_ONLY_ON_PLAN, read from the
 * error's `details` (`planRefusalOf`) and worded from the catalogue (`billing.refusal`), naming the plan that unlocks it
 * — never the server's sentence. Null for any other refusal, so each feature's own wording runs after it. A
 * COLLABORATOR (7.3, D46, the owner's answer of 2026-12-10) is never shown a plan's name: every plan refusal reads
 * `refusal.collaborator`, "ask its owner", since only the owner can change the plan.
 */
import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { BibleApiError } from '@/lib/bible/api-client';
import { planRefusalOf } from '@/lib/billing/plan-refusal';
import { useViewerIsCollaborator } from '@/lib/workspace/viewer-scope';

export function usePlanRefusalMessage(): (details: unknown) => string | null {
    const t = useTranslations('billing');
    const collaborator = useViewerIsCollaborator();
    return useCallback(
        (details: unknown) => {
            // The sample book's refusal (D44) carries no plan: no plan makes it writable.
            if (typeof details === 'object' && details !== null && (details as { reason?: unknown }).reason === 'SAMPLE_BOOK_READ_ONLY') return t('refusal.sampleReadOnly');
            const r = planRefusalOf(details);
            if (!r) return null;
            if (collaborator) return t('refusal.collaborator');
            const plan = t(`planName.${r.plan}`);
            const unlockedBy = t(`planName.${r.unlockedBy}`);
            if (r.reason === 'BOOK_READ_ONLY_ON_PLAN') return t('refusal.readOnly', { plan, unlockedBy, allows: r.allows, current: r.current });
            if (r.reason === 'PLAN_LIMIT_EXCEEDED') return t(`refusal.limit.${r.limit}`, { plan, unlockedBy, allows: r.allows, current: r.current });
            return t(`refusal.feature.${r.feature}`, { plan, unlockedBy });
        },
        [t, collaborator],
    );
}

/** The same, read off a thrown API error: a plan refusal in words, or null for anything else. */
export function usePlanRefusalText(): (err: unknown) => string | null {
    const message = usePlanRefusalMessage();
    return useCallback((err: unknown) => (err instanceof BibleApiError ? message(err.details) : null), [message]);
}
