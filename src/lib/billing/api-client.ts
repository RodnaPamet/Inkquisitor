/**
 * The browser's side of the billing API (Phase 7.1, D43): the URL table over the bible's `bibleFetch` (a refusal throws
 * `BibleApiError` with its `details.reason`). Client-safe.
 */
import { bibleFetch } from '@/lib/bible/api-client';
import type { PaidPlan } from './plans';
import type { BillingPageView, UsageMeter, WritableBooksView } from './view';

const enc = encodeURIComponent;

export const BILLING_API = {
    billing: (slug: string) => `/api/w/${enc(slug)}/billing`,
    checkout: (slug: string) => `/api/w/${enc(slug)}/billing/checkout`,
    portal: (slug: string) => `/api/w/${enc(slug)}/billing/portal`,
    writableBooks: (slug: string) => `/api/w/${enc(slug)}/billing/writable-books`,
    keepSubscription: (slug: string) => `/api/w/${enc(slug)}/billing/keep-subscription`,
    usage: (slug: string) => `/api/w/${enc(slug)}/usage`,
} as const;

export const billingApi = {
    page: (slug: string) => bibleFetch<BillingPageView>(BILLING_API.billing(slug)),
    usage: (slug: string) => bibleFetch<UsageMeter>(BILLING_API.usage(slug)),
    checkout: (slug: string, plan: PaidPlan) => bibleFetch<{ url: string }>(BILLING_API.checkout(slug), { method: 'POST', body: { plan } }),
    portal: (slug: string) => bibleFetch<{ url: string }>(BILLING_API.portal(slug), { method: 'POST' }),
    keepSubscription: (slug: string) => bibleFetch<{ cancelAtPeriodEnd: boolean }>(BILLING_API.keepSubscription(slug), { method: 'POST' }),
    setWritableBooks: (slug: string, bookIds: string[]) => bibleFetch<{ writableBooks: WritableBooksView | null }>(BILLING_API.writableBooks(slug), { method: 'PUT', body: { bookIds } }),
};

/** Micro-dollars as dollars for display ("$0.42"; under a cent "< $0.01"; nothing "$0.00"). */
export function formatMicroUsd(micro: number): string {
    if (micro > 0 && micro < 10_000) return '< $0.01';
    return `$${(micro / 1_000_000).toFixed(2)}`;
}

/** Whole dollars for a plan's cap ("$25"). */
export function formatCapUsd(micro: number): string {
    return `$${Math.round(micro / 1_000_000)}`;
}
