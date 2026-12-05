-- Phase 7.1 (D43): plans, billing and metering.
--
--   BillingAccount  a workspace's plan, Stripe customer and subscription, and its STORED monthly AI ceiling (the
--                   ledger reads it). Workspace-scoped; app_user may only SELECT it — every write is the billing
--                   usecases', as the owning role (runWithoutRls, reason `billing`).
--   StripeEvent     a Stripe event already applied (its id and type): GLOBAL, app_user holds no grant.
--   UsageMonth      a workspace's metered month (questions generated, deep sessions): counters that never decrease.
--
-- Plan, status and every code are strings held by CHECK (no enum: nothing here ever needs the two-deploy enum rule,
-- 7.H item 10). Money is BIGINT micro-dollars.

-- CreateTable
CREATE TABLE "BillingAccount" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "stripeCustomerId" TEXT,
    "stripeSubscriptionId" TEXT,
    "plan" TEXT NOT NULL DEFAULT 'FREE',
    "status" TEXT NOT NULL DEFAULT 'NONE',
    "aiCeilingMicroUsd" BIGINT,
    "currentPeriodEnd" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BillingAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StripeEvent" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StripeEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UsageMonth" (
    "workspaceId" TEXT NOT NULL,
    "periodStart" DATE NOT NULL,
    "questionsGenerated" INTEGER NOT NULL DEFAULT 0,
    "deepSessions" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UsageMonth_pkey" PRIMARY KEY ("workspaceId","periodStart")
);

-- CreateIndex
CREATE UNIQUE INDEX "BillingAccount_workspaceId_key" ON "BillingAccount"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "BillingAccount_stripeCustomerId_key" ON "BillingAccount"("stripeCustomerId");

-- CreateIndex
CREATE INDEX "StripeEvent_processedAt_idx" ON "StripeEvent"("processedAt");

-- AddForeignKey
ALTER TABLE "BillingAccount" ADD CONSTRAINT "BillingAccount_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UsageMonth" ADD CONSTRAINT "UsageMonth_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ═══════════════════════════════════════════════════════════════════
-- What the columns may hold.

ALTER TABLE "BillingAccount" ADD CONSTRAINT "BillingAccount_plan_known" CHECK ("plan" IN ('FREE', 'AUTHOR', 'PRO'));
ALTER TABLE "BillingAccount" ADD CONSTRAINT "BillingAccount_status_known"
    CHECK ("status" IN ('NONE', 'ACTIVE', 'TRIALING', 'PAST_DUE', 'CANCELED', 'INCOMPLETE'));
ALTER TABLE "BillingAccount" ADD CONSTRAINT "BillingAccount_ceiling_not_negative" CHECK ("aiCeilingMicroUsd" IS NULL OR "aiCeilingMicroUsd" >= 0);
ALTER TABLE "BillingAccount" ADD CONSTRAINT "BillingAccount_customer_shape" CHECK ("stripeCustomerId" IS NULL OR "stripeCustomerId" ~ '^cus_[A-Za-z0-9]{1,250}$');
ALTER TABLE "BillingAccount" ADD CONSTRAINT "BillingAccount_subscription_shape" CHECK ("stripeSubscriptionId" IS NULL OR "stripeSubscriptionId" ~ '^sub_[A-Za-z0-9]{1,250}$');
-- A subscription belongs to a customer.
ALTER TABLE "BillingAccount" ADD CONSTRAINT "BillingAccount_subscription_has_customer" CHECK ("stripeSubscriptionId" IS NULL OR "stripeCustomerId" IS NOT NULL);
ALTER TABLE "StripeEvent" ADD CONSTRAINT "StripeEvent_id_shape" CHECK ("id" ~ '^evt_[A-Za-z0-9]{1,250}$');
ALTER TABLE "StripeEvent" ADD CONSTRAINT "StripeEvent_type_shape" CHECK ("type" ~ '^[a-z_]+(\.[a-z_]+){1,4}$');
ALTER TABLE "UsageMonth" ADD CONSTRAINT "UsageMonth_counters_not_negative" CHECK ("questionsGenerated" >= 0 AND "deepSessions" >= 0);
ALTER TABLE "UsageMonth" ADD CONSTRAINT "UsageMonth_period_is_month_start" CHECK (EXTRACT(DAY FROM "periodStart") = 1);

-- ═══════════════════════════════════════════════════════════════════
-- Who may write what.
--
-- BillingAccount: app_user reads (the ledger's ceiling, the entitlements, the Billing page) and writes nothing; the
-- billing usecases write it as the owning role. StripeEvent: GLOBAL, no grant. UsageMonth: app_user reads, inserts
-- and increments; nothing deletes a month but its workspace's cascade.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE "BillingAccount" FROM app_user;
REVOKE ALL ON TABLE "StripeEvent" FROM app_user;
REVOKE DELETE, TRUNCATE ON TABLE "UsageMonth" FROM app_user;

-- A metered month only grows: its counters never decrease and its keys never move, for every role (an UPDATE that
-- would lower a figure is P0001 USAGE_MONTH_MONOTONE). Keep the function VOLATILE.
CREATE OR REPLACE FUNCTION usage_month_monotone() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId"
       OR NEW."periodStart" IS DISTINCT FROM OLD."periodStart"
       OR NEW."questionsGenerated" < OLD."questionsGenerated"
       OR NEW."deepSessions" < OLD."deepSessions" THEN
        RAISE EXCEPTION 'USAGE_MONTH_MONOTONE: a metered month only grows'
            USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS usage_month_monotone ON "UsageMonth";
CREATE TRIGGER usage_month_monotone
    BEFORE UPDATE ON "UsageMonth"
    FOR EACH ROW EXECUTE FUNCTION usage_month_monotone();

-- ═══════════════════════════════════════════════════════════════════
-- Row-level security.

ALTER TABLE "BillingAccount" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BillingAccount" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "BillingAccount";
CREATE POLICY workspace_isolation ON "BillingAccount"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "BillingAccount";
CREATE POLICY superuser_bypass ON "BillingAccount"
    USING (current_setting('role') != 'app_user');

ALTER TABLE "UsageMonth" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "UsageMonth" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "UsageMonth";
CREATE POLICY workspace_isolation ON "UsageMonth"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "UsageMonth";
CREATE POLICY superuser_bypass ON "UsageMonth"
    USING (current_setting('role') != 'app_user');
