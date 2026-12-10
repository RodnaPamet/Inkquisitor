'use client';

/**
 * A gated control's note (Phase 7.1, D43 item 3: the UI never hides a gated control; it shows the plan that unlocks
 * it): "Needs the Pro plan · See plans". The server refuses the action whatever the page shows (the entitlement is
 * asked in the usecase); this only says so before the author tries. The link goes to the Billing page, which only the
 * OWNER can open, so a member who cannot is shown the plan without it.
 */
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { APP_ROUTES } from '@/lib/app-routes';
import type { Plan } from '@/lib/billing/plans';

export function PlanGate({ plan, workspaceSlug, canManageBilling, id }: { plan: Plan; workspaceSlug: string; canManageBilling: boolean; id?: string }) {
    const t = useTranslations('billing');
    return (
        <span className="inline-flex items-center gap-1 text-xs text-content-muted" data-testid="plan-gate" data-plan={plan} id={id}>
            <span>{t('gate', { plan: t(`planName.${plan}`) })}</span>
            {canManageBilling ? (
                <>
                    <span aria-hidden="true">·</span>
                    <Link href={APP_ROUTES.billing(workspaceSlug)} className="text-content-brand hover:underline">
                        {t('seePlans')}
                    </Link>
                </>
            ) : null}
        </span>
    );
}
