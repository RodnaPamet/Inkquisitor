'use client';

/**
 * A plan refusal in words (Phase 8.3c): a plan refusal of the workspace's plan first (`billing.refusal`, which never
 * names a plan to a collaborator), then the plan API's own code (`patterns.plans.refusals.<reason>`), never the
 * server's sentence. A 404 is "no longer there"; anything unknown, or no answer at all, is the default.
 */
import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { usePlanRefusalText } from '@/components/billing/plan-refusal-message';
import { BibleApiError, reasonOf } from '@/lib/bible/api-client';

export function usePlanErrorText(): (err: unknown) => string {
    const t = useTranslations('patterns.plans.refusals');
    const plan = usePlanRefusalText();
    return useCallback(
        (err: unknown) => {
            const p = plan(err);
            if (p) return p;
            const reason = reasonOf(err);
            if (reason && t.has(reason)) return t(reason);
            if (err instanceof BibleApiError && err.status === 404) return t('NOT_FOUND');
            return t('default');
        },
        [t, plan],
    );
}

/** Whether a refusal is the version lock's (the page reloads and asks again, never retries). */
export const isVersionConflict = (err: unknown): boolean => reasonOf(err) === 'VERSION_CONFLICT';
