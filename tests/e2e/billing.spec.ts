import { expect, test } from '@playwright/test';
import { signUp } from './helpers';

/**
 * Plans and billing end to end (Phase 7.1, D43), on the production build. The E2E servers carry no Stripe key, so
 * this is the SELF-HOSTED deployment: every workspace has the top plan, nothing is for sale, and the webhook does not
 * exist. The owner opens Plan and billing from Settings and reads the plan, this month's usage and the plans; the
 * meter the interview setup reads answers every member; checkout and the portal refuse with a code; and the server
 * never refuses work for a plan in self-hosted mode (a second book is made). SaaS mode, against a scripted Stripe, is
 * `tests/integration/billing.test.ts`.
 */
test('the owner reads the plan and the month’s usage on Plan and billing; self-hosted sells nothing', async ({ page }) => {
    test.setTimeout(90_000);
    const slug = await signUp(page);
    const api = page.request;

    // Self-hosted: the top plan, so a second book is not a plan question.
    for (const title of ['The Salt Roads', 'The Lamp Room']) expect((await api.post(`/api/w/${slug}/books`, { data: { title } })).status()).toBe(201);

    const main = page.getByRole('main');
    await page.goto(`/w/${slug}/settings`);
    await main.locator('#settings-billing').click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/settings/billing$`));
    await expect(main.getByRole('heading', { name: 'Your plan: Pro' })).toBeVisible();
    await expect(main.getByTestId('billing-self-hosted')).toContainText('self-hosted');
    await expect(main.getByTestId('billing-usage-questions')).toContainText('0 generated questions (no monthly limit)');
    await expect(main.getByTestId('billing-usage')).toContainText('2 books (no limit)');
    for (const plan of ['FREE', 'AUTHOR', 'PRO']) await expect(main.getByTestId(`billing-offer-${plan}`)).toBeVisible();
    await expect(main.locator('[id^="billing-upgrade-"]')).toHaveCount(0);
    await expect(main.locator('#billing-manage')).toHaveCount(0);

    // The meter the setup sheet reads; checkout and the portal answer with a code, and the webhook is not there.
    const meter = (await (await api.get(`/api/w/${slug}/usage`)).json()) as { mode: string; plan: string; questions: { allowance: number | null } };
    expect(meter).toMatchObject({ mode: 'SELFHOSTED', plan: 'PRO', questions: { allowance: null } });
    const checkout = await api.post(`/api/w/${slug}/billing/checkout`, { data: { plan: 'PRO' } });
    expect(checkout.status()).toBe(409);
    expect(((await checkout.json()) as { error: { details: { reason: string } } }).error.details.reason).toBe('BILLING_NOT_CONFIGURED');
    expect((await api.post(`/api/w/${slug}/billing/portal`)).status()).toBe(409);
    expect((await api.post('/api/stripe/webhook', { data: '{}', headers: { 'stripe-signature': 't=1,v1=00' } })).status()).toBe(404);
    // Stripe's servers are another site: the route skips the cross-origin check (its exemption, a symbol, holds in the
    // production bundle), so the answer is the webhook's own 404, never 403 CROSS_ORIGIN_REFUSED (fs review, tests-4)
    expect((await api.post('/api/stripe/webhook', { data: '{}', headers: { 'stripe-signature': 't=1,v1=00', 'sec-fetch-site': 'cross-site', origin: 'https://hooks.example' } })).status()).toBe(404);
});
