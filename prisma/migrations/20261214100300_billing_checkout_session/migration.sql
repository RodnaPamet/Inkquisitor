-- Phase 7.1 review (D43; owner decision of 2026-12-05 on the review's checkout question): one open Checkout session per
-- workspace. Checkout takes the billing account's lock and, while the session it stored is still open (not completed,
-- not expired), returns that session's URL instead of creating another. The session's id, when Stripe expires it, and
-- the plan it was opened for are stored on the account; the webhook clears them when the session completes.
--
-- Additive: three nullable columns and their CHECKs (TEXT codes, never an enum value: 7.H item 10). A container of the
-- previous build does not select them. app_user still only reads the table (its table-level SELECT covers them).

ALTER TABLE "BillingAccount" ADD COLUMN "checkoutSessionId" TEXT;
ALTER TABLE "BillingAccount" ADD COLUMN "checkoutSessionExpiresAt" TIMESTAMP(3);
ALTER TABLE "BillingAccount" ADD COLUMN "checkoutSessionPlan" TEXT;

ALTER TABLE "BillingAccount" ADD CONSTRAINT "BillingAccount_checkout_session_shape" CHECK ("checkoutSessionId" IS NULL OR "checkoutSessionId" ~ '^cs_[A-Za-z0-9_]{1,250}$');
ALTER TABLE "BillingAccount" ADD CONSTRAINT "BillingAccount_checkout_session_plan_known" CHECK ("checkoutSessionPlan" IS NULL OR "checkoutSessionPlan" IN ('AUTHOR', 'PRO'));
-- The three are written together: a session, when it expires and its plan, or none of them.
ALTER TABLE "BillingAccount" ADD CONSTRAINT "BillingAccount_checkout_session_whole" CHECK (
    ("checkoutSessionId" IS NULL AND "checkoutSessionExpiresAt" IS NULL AND "checkoutSessionPlan" IS NULL)
    OR ("checkoutSessionId" IS NOT NULL AND "checkoutSessionExpiresAt" IS NOT NULL AND "checkoutSessionPlan" IS NOT NULL)
);
