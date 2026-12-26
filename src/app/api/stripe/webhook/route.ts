/**
 * POST /api/stripe/webhook — Stripe's webhook (Phase 7.1, D43 item 4). PUBLIC (no session): authenticated by the
 * signature Stripe computes over the RAW body with the endpoint's secret, so the body is read as bytes (bounded,
 * `STRIPE_WEBHOOK_MAX_BYTES`) and handed over unparsed. Not rate-limited: Stripe retries what it is refused, and a
 * refused event is a plan left unapplied. Idempotent by event id. A 404 in self-hosted mode.
 *
 *   200 { received: true }   applied, unchanged, a replay, or an event this product does not act on
 *   400 INVALID_SIGNATURE    missing or bad signature: nothing read from the body
 *   503 STRIPE_UNAVAILABLE   the live subscription could not be read: nothing written; Stripe retries
 *
 * Adapted from inflect-compliance's `src/app/api/stripe/webhook/route.ts` (see docs/carve-manifest.md).
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { CROSS_ORIGIN_ALLOWED } from '@/lib/security/same-origin';
import { readBoundedBytes } from '@/lib/http/bounded-body';
import { handleStripeWebhook, STRIPE_WEBHOOK_MAX_BYTES } from '@/app-layer/usecases/stripe-webhook';

export const POST = withApiErrorHandling(
    async (req) => {
        // The bytes as they arrived: the signature is over them, and a decode (a BOM dropped, a byte replaced) is not them.
        const payload = Buffer.from(await readBoundedBytes(req, STRIPE_WEBHOOK_MAX_BYTES));
        await handleStripeWebhook(payload, req.headers.get('stripe-signature'));
        return NextResponse.json({ received: true });
    },
    // Stripe's servers are another site by definition; the signature, not the origin, is what authenticates it.
    { rateLimit: false, crossOrigin: CROSS_ORIGIN_ALLOWED },
);
