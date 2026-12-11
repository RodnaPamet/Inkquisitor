'use client';

/**
 * The Billing page (Phase 7.1, D43): the workspace's plan and its state, this month's usage against it (generated
 * questions, deep sessions, AI spend against the workspace's ceiling, books), the three plans with Stripe's own prices,
 * and Upgrade / Manage billing, which send the OWNER to Stripe's Checkout or customer portal. Past the plan's book limit
 * (the 7.1 review, #97) it also offers the choice of which books stay writable (`WritableBooksSection`), and a subscription
 * that ends at its period's close (#98: a workspace deletion asked it, or the portal) is offered "Keep my subscription",
 * which asks Stripe to renew it — nothing renews it otherwise. The plan itself changes
 * only when Stripe's webhook confirms it, so nothing here changes it in place.
 */
import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { BibleApiError } from '@/lib/bible/api-client';
import { billingApi, formatCapUsd, formatMicroUsd } from '@/lib/billing/api-client';
import type { PaidPlan, Plan } from '@/lib/billing/plans';
import type { BillingPageView, PlanOffer } from '@/lib/billing/view';
import { WritableBooksSection } from './WritableBooksSection';

const KNOWN_ERRORS = ['BILLING_NOT_CONFIGURED', 'SUBSCRIPTION_ACTIVE', 'PLAN_NOT_OFFERED', 'NO_BILLING_ACCOUNT', 'STRIPE_UNAVAILABLE', 'NOT_ENDING'] as const;

export function BillingPanel({ workspaceSlug, initial, checkout }: { workspaceSlug: string; initial: BillingPageView; checkout: 'success' | 'cancelled' | null }) {
    const t = useTranslations('billing');
    const format = useFormatter();
    const view = initial;
    const [busy, setBusy] = useState<PaidPlan | 'portal' | 'keep' | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [ending, setEnding] = useState(view.cancelAtPeriodEnd);
    const [kept, setKept] = useState(false);
    const planName = (p: Plan) => t(`planName.${p}`);

    const go = async (what: PaidPlan | 'portal') => {
        setBusy(what);
        setError(null);
        try {
            const { url } = what === 'portal' ? await billingApi.portal(workspaceSlug) : await billingApi.checkout(workspaceSlug, what);
            window.location.assign(url);
        } catch (err) {
            const reason = err instanceof BibleApiError ? err.reason : null;
            setError((KNOWN_ERRORS as readonly string[]).includes(reason ?? '') ? t(`errors.${reason}`) : t('errors.generic'));
            setBusy(null);
        }
    };

    const keep = async () => {
        setBusy('keep');
        setError(null);
        try {
            const res = await billingApi.keepSubscription(workspaceSlug);
            setEnding(res.cancelAtPeriodEnd);
            setKept(!res.cancelAtPeriodEnd);
        } catch (err) {
            const reason = err instanceof BibleApiError ? err.reason : null;
            setError((KNOWN_ERRORS as readonly string[]).includes(reason ?? '') ? t(`errors.${reason}`) : t('errors.generic'));
        } finally {
            setBusy(null);
        }
    };

    const priceText = (offer: PlanOffer): string => {
        if (offer.plan === 'FREE') return t('offers.free');
        if (!offer.price || offer.price.unitAmount === null) return t('offers.priceUnknown');
        const price = format.number(offer.price.unitAmount / 100, { style: 'currency', currency: offer.price.currency.toUpperCase() });
        return offer.price.interval ? t('offers.price', { price, interval: offer.price.interval }) : t('offers.priceOnce', { price });
    };

    const u = view.usage;
    const booksAllowance = view.offers.find((o) => o.plan === view.plan)?.books ?? null;
    return (
        <div className="space-y-section" data-testid="billing-panel" data-plan={view.plan} data-mode={view.mode}>
            {checkout === 'success' ? (
                <p role="status" className="text-sm text-content-default" data-testid="billing-checkout-success">
                    {t('checkoutSuccess')}
                </p>
            ) : checkout === 'cancelled' ? (
                <p role="status" className="text-sm text-content-muted">
                    {t('checkoutCancelled')}
                </p>
            ) : null}

            <Card className="space-y-default p-4">
                <h2 className="text-base font-semibold text-content-emphasis" id="billing-plan">
                    {t('yourPlan', { plan: planName(view.plan) })}
                </h2>
                {view.mode === 'SELFHOSTED' ? (
                    <p className="text-sm text-content-muted" data-testid="billing-self-hosted">
                        {t('selfHosted')}
                    </p>
                ) : (
                    <p className="text-sm text-content-muted">
                        {t(`status.${(['NONE', 'ACTIVE', 'TRIALING', 'PAST_DUE', 'UNPAID', 'CANCELED', 'INCOMPLETE'] as const).find((s) => s === view.status) ?? 'NONE'}`)}
                        {view.currentPeriodEnd ? ` ${t('periodEnds', { date: format.dateTime(new Date(view.currentPeriodEnd), { dateStyle: 'medium' }) })}` : ''}
                    </p>
                )}
                {ending ? (
                    <div className="space-y-tight" data-testid="billing-ending">
                        <p className="text-sm text-content-default">
                            {view.currentPeriodEnd ? t('ending.body', { date: format.dateTime(new Date(view.currentPeriodEnd), { dateStyle: 'medium' }) }) : t('ending.bodyNoDate')}
                        </p>
                        <Button onClick={() => void keep()} loading={busy === 'keep'} disabled={busy !== null} id="billing-keep-subscription">
                            {t('ending.keep')}
                        </Button>
                        <p className="text-xs text-content-muted">{t('ending.help')}</p>
                    </div>
                ) : null}
                {kept ? (
                    <p role="status" className="text-sm text-content-default" data-testid="billing-kept">
                        {t('ending.kept')}
                    </p>
                ) : null}
                {view.canManage ? (
                    <div className="space-y-tight">
                        <Button variant="secondary" onClick={() => void go('portal')} loading={busy === 'portal'} disabled={busy !== null} id="billing-manage">
                            {t('manage')}
                        </Button>
                        <p className="text-xs text-content-muted">{t('manageHelp')}</p>
                    </div>
                ) : null}
            </Card>

            <Card className="space-y-tight p-4" data-testid="billing-usage">
                <h2 className="text-base font-semibold text-content-emphasis">{t('usage.title', { period: u.period })}</h2>
                <p className="text-sm text-content-default" data-testid="billing-usage-questions">
                    {u.questions.allowance === null ? t('usage.questionsUnlimited', { used: u.questions.used }) : t('usage.questions', { used: u.questions.used, allowance: u.questions.allowance })}
                </p>
                {u.questions.allowance !== null ? (
                    <progress className="h-2 w-full" max={u.questions.allowance} value={Math.min(u.questions.used, u.questions.allowance)} aria-label={t('usage.questionsLabel')} />
                ) : null}
                <p className="text-sm text-content-default" data-testid="billing-usage-ai">
                    {t('usage.ai', { spent: formatMicroUsd(u.ai.spentMicroUsd), cap: formatMicroUsd(u.ai.ceilingMicroUsd) })}
                </p>
                <progress className="h-2 w-full" max={Math.max(1, u.ai.ceilingMicroUsd)} value={Math.min(u.ai.spentMicroUsd, u.ai.ceilingMicroUsd)} aria-label={t('usage.aiLabel')} />
                {u.ai.reservedMicroUsd > 0 ? <p className="text-xs text-content-muted">{t('usage.aiReserved', { reserved: formatMicroUsd(u.ai.reservedMicroUsd) })}</p> : null}
                <p className="text-sm text-content-default">{t('usage.deep', { count: u.deepSessions })}</p>
                <p className="text-sm text-content-default">
                    {booksAllowance === null ? t('usage.booksUnlimited', { count: view.books }) : t('usage.books', { count: view.books, allowance: booksAllowance })}
                </p>
            </Card>

            {view.writableBooks ? <WritableBooksSection workspaceSlug={workspaceSlug} plan={view.plan} initial={view.writableBooks} /> : null}

            <section className="space-y-default" aria-labelledby="billing-offers">
                <h2 className="text-base font-semibold text-content-emphasis" id="billing-offers">
                    {t('offers.title')}
                </h2>
                <div className="grid gap-4 md:grid-cols-3">
                    {view.offers.map((offer) => {
                        const current = offer.plan === view.plan;
                        const buyable = offer.plan !== 'FREE' && (view.checkoutPlans as readonly string[]).includes(offer.plan);
                        return (
                            <Card key={offer.plan} className="space-y-tight p-4" data-testid={`billing-offer-${offer.plan}`}>
                                <h3 className="text-sm font-semibold text-content-emphasis">{planName(offer.plan)}</h3>
                                <p className="text-sm text-content-default">{priceText(offer)}</p>
                                <ul className="list-disc space-y-tight pl-4 text-sm text-content-muted">
                                    <li>{offer.books === null ? t('offers.booksUnlimited') : t('offers.books', { count: offer.books })}</li>
                                    <li>{offer.questionsPerMonth === null ? t('offers.questionsUnlimited') : t('offers.questions', { count: offer.questionsPerMonth })}</li>
                                    <li>{t('offers.cap', { cap: formatCapUsd(offer.aiCapMicroUsd) })}</li>
                                    {offer.features.length === 0 ? <li>{t('offers.everyExport')}</li> : offer.features.map((f) => <li key={f}>{t(`feature.${f}`)}</li>)}
                                </ul>
                                {current ? (
                                    <p className="text-xs font-medium text-content-default">{t('offers.current')}</p>
                                ) : buyable ? (
                                    <Button onClick={() => void go(offer.plan as PaidPlan)} loading={busy === offer.plan} disabled={busy !== null} id={`billing-upgrade-${offer.plan}`}>
                                        {t('offers.upgrade', { plan: planName(offer.plan) })}
                                    </Button>
                                ) : null}
                            </Card>
                        );
                    })}
                </div>
            </section>
            {error ? (
                <p role="alert" className="text-sm text-content-error" data-testid="billing-error">
                    {error}
                </p>
            ) : null}
        </div>
    );
}
