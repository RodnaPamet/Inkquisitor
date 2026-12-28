import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { BillingPanel } from '@/components/billing/BillingPanel';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { getBillingPage } from '@/app-layer/usecases/billing';
import { APP_ROUTES } from '@/lib/app-routes';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const metadata: Metadata = { title: 'Plan and billing — Inkquisitor' };
export const dynamic = 'force-dynamic';

/**
 * Plan and billing (Phase 7.1, D43): the plan, this month's usage against it, the plans on offer with Stripe's prices,
 * and Upgrade / Manage billing. The OWNER's (`workspace.billing`); a 404 for anyone else, as the route answers 403.
 * Stripe sends the OWNER back here with `?checkout=success` or `?checkout=cancelled`.
 */
export default async function BillingPage({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
    const t = await getTranslations('billing');
    const { workspaceSlug } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    if (!ctx.permissions.workspace.billing) notFound();
    const view = await getBillingPage(ctx);
    const raw = (await searchParams).checkout;
    const checkout = raw === 'success' || raw === 'cancelled' ? raw : null;
    return (
        <ClientMessages namespaces={['billing', 'game.project']}>
            <div className="space-y-section" data-testid="billing-page">
                <PageHeader back={{ href: APP_ROUTES.settings(ctx.workspaceSlug), label: t('backToSettings') }} title={t('pageTitle')} description={t('pageDescription')} />
                <BillingPanel workspaceSlug={ctx.workspaceSlug} initial={view} checkout={checkout} />
            </div>
        </ClientMessages>
    );
}
