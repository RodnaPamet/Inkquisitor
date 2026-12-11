'use client';

/**
 * The OWNER's payment banner (D48, owner decision 2026-12-11; 7.H-a). Shown on every workspace page while the
 * subscription's renewal failed: PAST_DUE (Stripe is retrying; the plan stays) or UNPAID (Stripe stopped retrying; the
 * workspace is on Free and books past its limit are read-only). Its one action opens Stripe's customer portal, where
 * the card is updated. The server decides who sees it (`getPaymentNotice`: `workspace.billing` only), so no other
 * member and no collaborator is ever shown it or a plan's name (D46).
 */
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { billingApi } from '@/lib/billing/api-client';
import type { PaymentNotice } from '@/lib/billing/view';

export function PaymentNoticeBanner({ workspaceSlug, notice }: { workspaceSlug: string; notice: PaymentNotice }) {
    const t = useTranslations('billing.paymentNotice');
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);

    const open = async () => {
        setBusy(true);
        setFailed(false);
        try {
            const { url } = await billingApi.portal(workspaceSlug);
            window.location.assign(url);
        } catch {
            setFailed(true);
            setBusy(false);
        }
    };

    return (
        <div role="status" id="payment-notice" data-notice={notice} className="mb-default flex flex-col gap-compact rounded-md border border-border-emphasis bg-bg-subtle p-default sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-tight">
                <p className="text-sm text-content-default">{t(notice)}</p>
                {failed && <p className="text-sm text-content-muted">{t('failed')}</p>}
            </div>
            <Button variant="primary" onClick={() => void open()} loading={busy} disabled={busy} id="payment-notice-action">
                {t('action')}
            </Button>
        </div>
    );
}
