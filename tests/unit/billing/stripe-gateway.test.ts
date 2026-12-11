/**
 * THE STRIPE GATEWAY (Phase 7.1, D43 item 4) over the real SDK and a scripted fetch (`tests/helpers/fake-stripe.ts`):
 * what it sends Stripe (the workspace's id and nothing else), how it reads a subscription back (the plan from its
 * PRICE, the status, the period), a subscription Stripe no longer holds, an outage, and the webhook signature, made and
 * checked by the SDK's own functions.
 */
import { planForSubscription, statusOf, StripeCallError, SubscriptionRefetchError } from '@/lib/stripe';
import { FakeStripe, signedEvent, subscriptionObject, TEST_PRICE_AUTHOR, TEST_PRICE_PRO } from '../../helpers/fake-stripe';

describe('the Stripe gateway', () => {
    it('makes a customer with the workspace id alone, and a checkout and a portal session on it', async () => {
        const fake = new FakeStripe();
        const gateway = fake.gateway();
        const customer = await gateway.createCustomer({ workspaceId: 'ws_1' });
        expect(customer).toMatch(/^cus_/);
        expect(decodeURIComponent(fake.requests[0].body)).toBe('metadata[workspaceId]=ws_1');
        const session = await gateway.createCheckoutSession({ customerId: customer, priceId: TEST_PRICE_PRO, plan: 'PRO', workspaceId: 'ws_1', successUrl: 'https://app.test/s', cancelUrl: 'https://app.test/c' });
        expect(session.url).toMatch(/^https:\/\/checkout\.stripe\.test\//);
        expect(session).toMatchObject({ id: expect.stringMatching(/^cs_/), status: 'open' });
        expect(session.expiresAt.getTime()).toBeGreaterThan(Date.now());
        const body = decodeURIComponent(fake.requests[1].body);
        expect(body).toContain(`line_items[0][price]=${TEST_PRICE_PRO}`);
        expect(body).toContain('mode=subscription');
        expect(body).toContain('client_reference_id=ws_1');
        expect(body).not.toMatch(/email|name=/);
        expect(await gateway.createPortalSession({ customerId: customer, returnUrl: 'https://app.test/r' })).toMatch(/^https:\/\/billing\.stripe\.test\//);
    });

    it('reads the plan from the subscription’s price, not its metadata, with its status and period', async () => {
        const fake = new FakeStripe();
        // A plan switched in the portal changes the price; the metadata still names the plan first bought.
        fake.subscriptions.set('sub_1', subscriptionObject({ id: 'sub_1', customer: 'cus_1', status: 'active', price: TEST_PRICE_AUTHOR, metadata: { plan: 'PRO' }, periodEnd: 1_900_000_000 }));
        const live = await fake.gateway().retrieveSubscription('sub_1');
        expect(live).toEqual({ id: 'sub_1', customerId: 'cus_1', status: 'ACTIVE', paidPlan: 'AUTHOR', currentPeriodEnd: new Date(1_900_000_000_000), cancelAtPeriodEnd: false, createdAt: new Date(1_800_000_000_000) });
    });

    it('a subscription Stripe no longer holds reads as null; an outage throws, so nothing is applied', async () => {
        const fake = new FakeStripe();
        expect(await fake.gateway().retrieveSubscription('sub_gone')).toBeNull();
        fake.failWith = 500;
        await expect(fake.gateway().retrieveSubscription('sub_1')).rejects.toBeInstanceOf(SubscriptionRefetchError);
    });

    it('#98: ends a subscription at its period’s close and renews it; a gone one is null, an outage throws with a code only', async () => {
        const fake = new FakeStripe();
        fake.subscriptions.set('sub_1', subscriptionObject({ id: 'sub_1', customer: 'cus_1', status: 'active', price: TEST_PRICE_AUTHOR }));
        const gateway = fake.gateway();
        expect(await gateway.setCancelAtPeriodEnd('sub_1', true)).toMatchObject({ id: 'sub_1', cancelAtPeriodEnd: true, status: 'ACTIVE' });
        expect(fake.requests.at(-1)).toMatchObject({ method: 'POST', path: '/v1/subscriptions/sub_1', body: 'cancel_at_period_end=true' });
        expect(await gateway.setCancelAtPeriodEnd('sub_1', false)).toMatchObject({ cancelAtPeriodEnd: false });
        expect(await gateway.setCancelAtPeriodEnd('sub_gone', true)).toBeNull();
        fake.failWith = 500;
        const err = await gateway.setCancelAtPeriodEnd('sub_1', true).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(StripeCallError);
        expect((err as StripeCallError).stripeCode).toMatch(/^[A-Za-z0-9_]{1,64}$/);
        expect(JSON.stringify((err as StripeCallError).details)).not.toContain('unavailable');
    });

    it('#98: deletes a customer; one Stripe no longer holds is GONE; an outage throws', async () => {
        const fake = new FakeStripe();
        const gateway = fake.gateway();
        expect(await gateway.deleteCustomer('cus_1')).toBe('DELETED');
        expect(fake.requests.at(-1)).toMatchObject({ method: 'DELETE', path: '/v1/customers/cus_1' });
        expect(await gateway.deleteCustomer('cus_1')).toBe('GONE');
        fake.failWith = 503;
        await expect(gateway.deleteCustomer('cus_2')).rejects.toBeInstanceOf(StripeCallError);
    });

    it('only a paying state keeps the plan; every other state is FREE', () => {
        expect(['active', 'trialing', 'past_due', 'unpaid', 'canceled', 'incomplete', 'incomplete_expired', 'paused', 'something_new'].map(statusOf)).toEqual([
            'ACTIVE', 'TRIALING', 'PAST_DUE', 'UNPAID', 'CANCELED', 'INCOMPLETE', 'CANCELED', 'INCOMPLETE', 'INCOMPLETE',
        ]);
        expect(planForSubscription({ status: 'ACTIVE', paidPlan: 'PRO' })).toBe('PRO');
        expect(planForSubscription({ status: 'PAST_DUE', paidPlan: 'AUTHOR' })).toBe('AUTHOR');
        // D48: Stripe has stopped retrying — the workspace is on Free until the invoice is paid.
        expect(planForSubscription({ status: 'UNPAID', paidPlan: 'AUTHOR' })).toBe('FREE');
        expect(planForSubscription({ status: 'CANCELED', paidPlan: 'PRO' })).toBe('FREE');
        expect(planForSubscription({ status: 'INCOMPLETE', paidPlan: 'PRO' })).toBe('FREE');
        expect(planForSubscription({ status: 'ACTIVE', paidPlan: null })).toBe('FREE');
    });

    it('verifies a webhook signature, and refuses a body changed after signing or another secret', () => {
        const gateway = new FakeStripe().gateway();
        const { payload, signature } = signedEvent({ id: 'evt_1', type: 'customer.subscription.updated', object: { id: 'sub_1' } });
        expect(gateway.constructEvent(payload, signature).id).toBe('evt_1');
        expect(() => gateway.constructEvent(payload.replace('sub_1', 'sub_2'), signature)).toThrow();
        const other = signedEvent({ id: 'evt_1', type: 'customer.subscription.updated', object: { id: 'sub_1' }, secret: 'whsec_someoneelsesecret00' }); // pragma: allowlist secret
        expect(() => gateway.constructEvent(other.payload, other.signature)).toThrow();
    });
});

describe('one open Checkout session, one subscription (the 7.1 review, owner decision 2026-12-05)', () => {
    it('reads a session back, expires an open one (and refuses one no longer open), and says when Stripe no longer holds it', async () => {
        const fake = new FakeStripe();
        const gateway = fake.gateway();
        const made = await gateway.createCheckoutSession({ customerId: 'cus_1', priceId: TEST_PRICE_PRO, plan: 'PRO', workspaceId: 'ws_1', successUrl: 'https://app.test/s', cancelUrl: 'https://app.test/c' });
        expect(await gateway.retrieveCheckoutSession(made.id)).toEqual({ id: made.id, url: made.url, status: 'open', expiresAt: made.expiresAt });
        expect(await gateway.expireCheckoutSession(made.id)).toMatchObject({ id: made.id, status: 'expired', url: null });
        await expect(gateway.expireCheckoutSession(made.id)).rejects.toMatchObject({ stripeCode: 'checkout_session_not_open' });
        expect(await gateway.retrieveCheckoutSession('cs_gone')).toBeNull();
    });

    it('ends a subscription at once, reporting when it was created; a subscription Stripe no longer holds is null', async () => {
        const fake = new FakeStripe();
        fake.subscriptions.set('sub_2', subscriptionObject({ id: 'sub_2', customer: 'cus_1', status: 'active', price: TEST_PRICE_PRO, created: 1_800_000_500 }));
        const gateway = fake.gateway();
        expect((await gateway.retrieveSubscription('sub_2'))!.createdAt).toEqual(new Date(1_800_000_500 * 1000));
        expect(await gateway.cancelSubscription('sub_2')).toMatchObject({ id: 'sub_2', status: 'CANCELED' });
        expect(fake.cancelledSubscriptions).toEqual(['sub_2']);
        expect(fake.requests.at(-1)).toMatchObject({ method: 'DELETE', path: '/v1/subscriptions/sub_2' });
        expect(await gateway.cancelSubscription('sub_none')).toBeNull();
    });
});
