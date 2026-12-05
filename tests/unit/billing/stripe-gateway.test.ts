/**
 * THE STRIPE GATEWAY (Phase 7.1, D43 item 4) over the real SDK and a scripted fetch (`tests/helpers/fake-stripe.ts`):
 * what it sends Stripe (the workspace's id and nothing else), how it reads a subscription back (the plan from its
 * PRICE, the status, the period), a subscription Stripe no longer holds, an outage, and the webhook signature, made and
 * checked by the SDK's own functions.
 */
import { planForSubscription, statusOf, SubscriptionRefetchError } from '@/lib/stripe';
import { FakeStripe, signedEvent, subscriptionObject, TEST_PRICE_AUTHOR, TEST_PRICE_PRO } from '../../helpers/fake-stripe';

describe('the Stripe gateway', () => {
    it('makes a customer with the workspace id alone, and a checkout and a portal session on it', async () => {
        const fake = new FakeStripe();
        const gateway = fake.gateway();
        const customer = await gateway.createCustomer({ workspaceId: 'ws_1' });
        expect(customer).toMatch(/^cus_/);
        expect(decodeURIComponent(fake.requests[0].body)).toBe('metadata[workspaceId]=ws_1');
        const url = await gateway.createCheckoutSession({ customerId: customer, priceId: TEST_PRICE_PRO, plan: 'PRO', workspaceId: 'ws_1', successUrl: 'https://app.test/s', cancelUrl: 'https://app.test/c' });
        expect(url).toMatch(/^https:\/\/checkout\.stripe\.test\//);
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
        expect(live).toEqual({ id: 'sub_1', customerId: 'cus_1', status: 'ACTIVE', paidPlan: 'AUTHOR', currentPeriodEnd: new Date(1_900_000_000_000) });
    });

    it('a subscription Stripe no longer holds reads as null; an outage throws, so nothing is applied', async () => {
        const fake = new FakeStripe();
        expect(await fake.gateway().retrieveSubscription('sub_gone')).toBeNull();
        fake.failWith = 500;
        await expect(fake.gateway().retrieveSubscription('sub_1')).rejects.toBeInstanceOf(SubscriptionRefetchError);
    });

    it('only a paying state keeps the plan; every other state is FREE', () => {
        expect(['active', 'trialing', 'past_due', 'unpaid', 'canceled', 'incomplete', 'incomplete_expired', 'paused', 'something_new'].map(statusOf)).toEqual([
            'ACTIVE', 'TRIALING', 'PAST_DUE', 'PAST_DUE', 'CANCELED', 'INCOMPLETE', 'CANCELED', 'INCOMPLETE', 'INCOMPLETE',
        ]);
        expect(planForSubscription({ status: 'ACTIVE', paidPlan: 'PRO' })).toBe('PRO');
        expect(planForSubscription({ status: 'PAST_DUE', paidPlan: 'AUTHOR' })).toBe('AUTHOR');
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
