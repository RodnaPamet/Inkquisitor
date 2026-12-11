-- Phase 7.H-a (launch hardening: abuse and billing edge cases; D48).
--
--   BillingAccount.status   + UNPAID: Stripe has given up retrying a failed renewal (its subscription status `unpaid`).
--                           The workspace drops to FREE (owner decision 2026-12-11) and KEEPS its subscription id, so a
--                           later payment that makes the subscription active again is applied. PAST_DUE (still
--                           retrying) keeps the paid plan. Until 7.H-a `unpaid` was stored as PAST_DUE and kept the plan.
--   GapHunt.unrankedReason  + MODEL_REFUSED: the model declined to rank the book's gaps (2.1's MODEL_REFUSED); the
--                           product's own order is shown, and the page says the model declined rather than "the call
--                           failed".
--
-- Both are TEXT codes held by a CHECK, never an enum value (7.H item 10): a container still running the previous image
-- reads the new value as a string and words it as its generic sentence.

ALTER TABLE "BillingAccount" DROP CONSTRAINT "BillingAccount_status_known";
ALTER TABLE "BillingAccount" ADD CONSTRAINT "BillingAccount_status_known"
    CHECK ("status" IN ('NONE', 'ACTIVE', 'TRIALING', 'PAST_DUE', 'UNPAID', 'CANCELED', 'INCOMPLETE'));

ALTER TABLE "GapHunt" DROP CONSTRAINT "GapHunt_unranked_reason_known";
ALTER TABLE "GapHunt" ADD CONSTRAINT "GapHunt_unranked_reason_known"
    CHECK ("unrankedReason" IS NULL OR "unrankedReason" IN ('KILL_SWITCH', 'AI_UNAVAILABLE', 'WORKSPACE_CEILING', 'NOT_EVALUATED', 'CALL_OVER_BUDGET', 'MODEL_RATE_LIMITED', 'CALL_FAILED', 'MODEL_REFUSED', 'GUARD_REFUSED', 'NO_VALID_PICK'));
