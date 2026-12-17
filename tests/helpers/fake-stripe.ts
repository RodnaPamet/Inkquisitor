/**
 * A fake Stripe API for tests (Phase 7.1): a scripted `fetch` handed to the real Stripe SDK through
 * `Stripe.createFetchHttpClient`, so the gateway's real request building and response parsing run and no test reaches
 * Stripe. Responses follow Stripe's documented object shapes (a subscription, a price, a customer, a checkout and
 * portal session, the `resource_missing` error). Webhook bodies are signed with the SDK's own
 * `webhooks.generateTestHeaderString`.
 */
import { randomBytes } from 'node:crypto';
import Stripe from 'stripe';

import { createStripeGateway, type StripeGateway } from '@/lib/stripe';

/** Test values: shaped like Stripe's, never real. */
export const TEST_STRIPE_KEY = 'sk_test_inkquisitortestkey0001'; // pragma: allowlist secret
export const TEST_WEBHOOK_SECRET = 'whsec_inkquisitortestsecret0001'; // pragma: allowlist secret
export const TEST_PRICE_AUTHOR = 'price_testauthor0001';
export const TEST_PRICE_PRO = 'price_testpro0001';

export const TEST_BILLING_ENV = {
    STRIPE_SECRET_KEY: TEST_STRIPE_KEY,
    STRIPE_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
    STRIPE_PRICE_AUTHOR: TEST_PRICE_AUTHOR,
    STRIPE_PRICE_PRO: TEST_PRICE_PRO,
    NODE_ENV: 'test',
} as const;

export interface RecordedRequest {
    readonly method: string;
    readonly path: string;
    readonly body: string;
}

type Responder = (req: RecordedRequest) => { status: number; body: unknown } | null;

/** A Stripe subscription object as the API returns it (2025+ shape: the period on the item). */
export function subscriptionObject(input: { id: string; customer: string; status: string; price: string; periodEnd?: number; metadata?: Record<string, string>; created?: number }): Record<string, unknown> {
    return {
        id: input.id,
        object: 'subscription',
        created: input.created ?? 1_800_000_000,
        customer: input.customer,
        status: input.status,
        metadata: input.metadata ?? {},
        cancel_at_period_end: false,
        items: { object: 'list', data: [{ id: `si_${input.id.slice(4)}`, object: 'subscription_item', price: { id: input.price, object: 'price' }, current_period_end: input.periodEnd ?? 1_900_000_000 }] },
    };
}

export class FakeStripe {
    readonly requests: RecordedRequest[] = [];
    private readonly responders: Responder[] = [];
    /** Subscriptions the fake holds, by id (`GET /v1/subscriptions/:id`). */
    readonly subscriptions = new Map<string, Record<string, unknown>>();
    /** A status to answer every request with instead (an outage). */
    failWith: number | null = null;
    /** Customers deleted (`DELETE /v1/customers/:id`); a deleted one answers `resource_missing` after. */
    readonly deletedCustomers = new Set<string>();
    /**
     * Checkout sessions the fake opened (`POST /v1/checkout/sessions`), by id: `open` for 24 hours, as Stripe's default.
     * A test completes one (`status: 'complete'`) or moves its expiry; `GET …/:id` and `POST …/:id/expire` read them.
     */
    readonly checkoutSessions = new Map<string, Record<string, unknown>>();
    /** Subscriptions ended at once (`DELETE /v1/subscriptions/:id`). */
    readonly cancelledSubscriptions: string[] = [];
    private customers = 0;
    private sessions = 0;

    on(responder: Responder): this {
        this.responders.push(responder);
        return this;
    }

    readonly fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
        const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
        const req: RecordedRequest = { method: (init?.method ?? 'GET').toUpperCase(), path: url.pathname, body: typeof init?.body === 'string' ? init.body : '' };
        this.requests.push(req);
        const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'request-id': 'req_test' } });
        if (this.failWith !== null) return json(this.failWith, { error: { type: 'api_error', message: 'unavailable' } });
        for (const r of this.responders) {
            const answer = r(req);
            if (answer) return json(answer.status, answer.body);
        }
        if (req.method === 'POST' && req.path === '/v1/customers') {
            this.customers += 1;
            return json(200, { id: `cus_test${randomBytes(6).toString('hex')}${this.customers}`, object: 'customer' });
        }
        if (req.method === 'POST' && req.path === '/v1/checkout/sessions') {
            this.sessions += 1;
            const id = `cs_test_${randomBytes(4).toString('hex')}${this.sessions}`;
            const plan = new URLSearchParams(req.body).get('metadata[plan]');
            const session = { id, object: 'checkout.session', status: 'open', url: `https://checkout.stripe.test/c/pay/${id}`, expires_at: Math.floor(Date.now() / 1000) + 24 * 3600, metadata: { plan } };
            this.checkoutSessions.set(id, session);
            return json(200, session);
        }
        const checkout = /^\/v1\/checkout\/sessions\/([^/]+)(\/expire)?$/.exec(req.path);
        if (checkout) {
            const held = this.checkoutSessions.get(checkout[1]);
            if (!held) return json(404, { error: { type: 'invalid_request_error', code: 'resource_missing', message: 'No such checkout.session', param: 'session' } });
            if (req.method === 'GET' && !checkout[2]) return json(200, held);
            if (req.method === 'POST' && checkout[2]) {
                if (held.status !== 'open') return json(400, { error: { type: 'invalid_request_error', code: 'checkout_session_not_open', message: 'Only open sessions can be expired.' } });
                const expired = { ...held, status: 'expired', url: null };
                this.checkoutSessions.set(checkout[1], expired);
                return json(200, expired);
            }
        }
        if (req.method === 'POST' && req.path === '/v1/billing_portal/sessions') return json(200, { id: 'bps_test_1', object: 'billing_portal.session', url: 'https://billing.stripe.test/p/session/bps_test_1' });
        const sub = /^\/v1\/subscriptions\/([^/]+)$/.exec(req.path);
        if (req.method === 'GET' && sub) {
            const held = this.subscriptions.get(sub[1]);
            return held ? json(200, held) : json(404, { error: { type: 'invalid_request_error', code: 'resource_missing', message: 'No such subscription', param: 'id' } });
        }
        if (req.method === 'DELETE' && sub) {
            const held = this.subscriptions.get(sub[1]);
            if (!held) return json(404, { error: { type: 'invalid_request_error', code: 'resource_missing', message: 'No such subscription', param: 'id' } });
            const ended = { ...held, status: 'canceled' };
            this.subscriptions.set(sub[1], ended);
            this.cancelledSubscriptions.push(sub[1]);
            return json(200, ended);
        }
        if (req.method === 'POST' && sub) {
            const held = this.subscriptions.get(sub[1]);
            if (!held) return json(404, { error: { type: 'invalid_request_error', code: 'resource_missing', message: 'No such subscription', param: 'id' } });
            const form = new URLSearchParams(req.body);
            const cancel = form.get('cancel_at_period_end');
            const updated = cancel === null ? held : { ...held, cancel_at_period_end: cancel === 'true' };
            this.subscriptions.set(sub[1], updated);
            return json(200, updated);
        }
        const customer = /^\/v1\/customers\/([^/]+)$/.exec(req.path);
        if (req.method === 'DELETE' && customer) {
            if (this.deletedCustomers.has(customer[1])) return json(404, { error: { type: 'invalid_request_error', code: 'resource_missing', message: 'No such customer', param: 'id' } });
            this.deletedCustomers.add(customer[1]);
            return json(200, { id: customer[1], object: 'customer', deleted: true });
        }
        const price = /^\/v1\/prices\/([^/]+)$/.exec(req.path);
        if (req.method === 'GET' && price) return json(200, { id: price[1], object: 'price', unit_amount: price[1] === TEST_PRICE_PRO ? 1900 : 900, currency: 'usd', recurring: { interval: 'month' } });
        return json(404, { error: { type: 'invalid_request_error', message: `no fake for ${req.method} ${req.path}` } });
    };

    /** A real Stripe client over this fake. No retries, so a scripted failure is seen once. */
    client(): Stripe {
        return new Stripe(TEST_STRIPE_KEY, { httpClient: Stripe.createFetchHttpClient(this.fetch as typeof fetch), maxNetworkRetries: 0 });
    }

    gateway(env: Record<string, string | undefined> = TEST_BILLING_ENV): StripeGateway {
        return createStripeGateway(this.client(), env);
    }
}

/** An event envelope as Stripe sends it, and the signature header for it. */
export function signedEvent(input: { id: string; type: string; object: Record<string, unknown>; secret?: string; timestamp?: number; created?: number }): { payload: string; signature: string } {
    const payload = JSON.stringify({
        id: input.id,
        object: 'event',
        api_version: '2026-01-01',
        // Stripe's own clock: now unless a test names another (the webhook refuses an event older than 60 days, #123).
        created: input.created ?? Math.floor(Date.now() / 1000),
        livemode: false,
        pending_webhooks: 1,
        request: { id: null, idempotency_key: null },
        type: input.type,
        data: { object: input.object },
    });
    const signature = new Stripe(TEST_STRIPE_KEY).webhooks.generateTestHeaderString({ payload, secret: input.secret ?? TEST_WEBHOOK_SECRET, ...(input.timestamp ? { timestamp: input.timestamp } : {}) });
    return { payload, signature };
}
