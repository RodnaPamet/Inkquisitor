-- Phase 7.1 review (D43; owner decisions of 2026-12-05 on #97, #98 and #99).
--
--   BookWritableChoice      #97: the books an OWNER chose to keep writable while the workspace holds more books than
--                           its plan allows (read-only, never deleted, beyond them). Workspace-scoped, row-level security.
--   BillingAccount          #98: whether the subscription ends at its period's close, and the cancellation a workspace
--                           deletion asked for (PENDING until Stripe takes it, then DONE).
--   StripeCustomerCleanup   #98: a purged workspace's Stripe customer still to be deleted at Stripe. GLOBAL, no grant.
--   The job outcomes        #99: the stress test stops PLAN_EXCLUDES_STRESS_TEST when the plan no longer includes it;
--                           #97: the nightly continuity check, the draft reading and fact extraction stop BOOK_READ_ONLY.
--
-- Every new value is a TEXT code held by a CHECK, never an enum value (7.H item 10: no two-deploy enum change).

-- ─── #97: the chosen writable books ────────────────────────────────────

CREATE TABLE "BookWritableChoice" (
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "chosenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookWritableChoice_pkey" PRIMARY KEY ("workspaceId","bookId")
);

ALTER TABLE "BookWritableChoice" ADD CONSTRAINT "BookWritableChoice_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BookWritableChoice" ADD CONSTRAINT "BookWritableChoice_workspaceId_bookId_fkey" FOREIGN KEY ("workspaceId", "bookId") REFERENCES "Book"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- app_user reads, inserts and deletes its own workspace's choices (the OWNER's swap); a choice is never rewritten.
REVOKE UPDATE, TRUNCATE ON TABLE "BookWritableChoice" FROM app_user;

ALTER TABLE "BookWritableChoice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BookWritableChoice" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "BookWritableChoice";
CREATE POLICY workspace_isolation ON "BookWritableChoice"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "BookWritableChoice";
CREATE POLICY superuser_bypass ON "BookWritableChoice"
    USING (current_setting('role') != 'app_user');

-- ─── #98: cancellation on deletion, the customer's deletion at purge ───

ALTER TABLE "BillingAccount" ADD COLUMN "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BillingAccount" ADD COLUMN "deletionCancel" TEXT;
ALTER TABLE "BillingAccount" ADD COLUMN "deletionCancelAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "BillingAccount" ADD COLUMN "deletionCancelError" TEXT;
ALTER TABLE "BillingAccount" ADD CONSTRAINT "BillingAccount_deletion_cancel_known" CHECK ("deletionCancel" IS NULL OR "deletionCancel" IN ('PENDING', 'DONE'));
ALTER TABLE "BillingAccount" ADD CONSTRAINT "BillingAccount_deletion_cancel_counts" CHECK ("deletionCancelAttempts" >= 0);
ALTER TABLE "BillingAccount" ADD CONSTRAINT "BillingAccount_deletion_cancel_error_code" CHECK ("deletionCancelError" IS NULL OR "deletionCancelError" ~ '^[A-Za-z0-9_]{1,64}$');

CREATE TABLE "StripeCustomerCleanup" (
    "stripeCustomerId" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StripeCustomerCleanup_pkey" PRIMARY KEY ("stripeCustomerId")
);
CREATE INDEX "StripeCustomerCleanup_createdAt_idx" ON "StripeCustomerCleanup"("createdAt");
ALTER TABLE "StripeCustomerCleanup" ADD CONSTRAINT "StripeCustomerCleanup_customer_shape" CHECK ("stripeCustomerId" ~ '^cus_[A-Za-z0-9]{1,250}$');
ALTER TABLE "StripeCustomerCleanup" ADD CONSTRAINT "StripeCustomerCleanup_counts" CHECK ("attempts" >= 0);
ALTER TABLE "StripeCustomerCleanup" ADD CONSTRAINT "StripeCustomerCleanup_error_code" CHECK ("lastError" IS NULL OR "lastError" ~ '^[A-Za-z0-9_]{1,64}$');
REVOKE ALL ON TABLE "StripeCustomerCleanup" FROM app_user;

-- ─── #99 and #97: the jobs' named outcomes ─────────────────────────────

ALTER TABLE "StressTest" DROP CONSTRAINT "StressTest_outcome_known";
ALTER TABLE "StressTest" ADD CONSTRAINT "StressTest_outcome_known"
    CHECK ("outcome" IS NULL OR "outcome" IN ('OK', 'NONE_FOUND', 'NOT_ASSESSED', 'CEILING', 'KILL_SWITCH', 'AI_UNAVAILABLE', 'NOT_EVALUATED', 'MODEL_RATE_LIMITED', 'ESTIMATE_CHANGED', 'CALL_OVER_BUDGET', 'ABORTED', 'CLAIM_EXPIRED', 'CALL_FAILED', 'GUARD_REFUSED', 'BOOK_DELETED', 'NO_ACTOR', 'ENQUEUE_FAILED', 'INTERNAL',
        'PLAN_EXCLUDES_STRESS_TEST'));

ALTER TABLE "ContinuityRun" DROP CONSTRAINT "ContinuityRun_outcome_known";
ALTER TABLE "ContinuityRun" ADD CONSTRAINT "ContinuityRun_outcome_known" CHECK ("outcome" IS NULL OR "outcome" IN (
    'OK', 'PAGED', 'NO_FACTS', 'NOTHING_NEW', 'BOOK_DELETED', 'NO_ACTOR', 'CEILING', 'NIGHTLY_CAP', 'KILL_SWITCH', 'AI_UNAVAILABLE',
    'NOT_EVALUATED', 'MODEL_RATE_LIMITED', 'CALL_FAILED', 'GUARD_REFUSED', 'CALL_OVER_BUDGET', 'ABORTED', 'CLAIM_EXPIRED', 'INTERNAL',
    'PLAN_EXCLUDES_DEEP', 'BOOK_READ_ONLY'));

ALTER TABLE "DraftReadRun" DROP CONSTRAINT "DraftReadRun_outcome_known";
ALTER TABLE "DraftReadRun" ADD CONSTRAINT "DraftReadRun_outcome_known" CHECK ("outcome" IS NULL OR "outcome" IN (
    'OK', 'PAGED', 'NOTHING_TO_READ', 'BOOK_DELETED', 'NO_ACTOR', 'CEILING', 'NIGHTLY_CAP', 'KILL_SWITCH', 'AI_UNAVAILABLE',
    'NOT_EVALUATED', 'MODEL_RATE_LIMITED', 'CALL_FAILED', 'ABORTED', 'CLAIM_EXPIRED', 'INTERNAL', 'BOOK_READ_ONLY'));

ALTER TABLE "BibleFactExtraction" DROP CONSTRAINT "BibleFactExtraction_outcome_known";
ALTER TABLE "BibleFactExtraction" ADD CONSTRAINT "BibleFactExtraction_outcome_known" CHECK ("outcome" IS NULL OR "outcome" IN (
    'OK', 'NO_CHANGE', 'SUPERSEDED', 'SUBJECT_GONE', 'BOOK_DELETED', 'AUTHOR_NOT_PERMITTED', 'CEILING', 'KILL_SWITCH', 'AI_UNAVAILABLE',
    'NOT_EVALUATED', 'MODEL_RATE_LIMITED', 'GUARD_REFUSED', 'REPEATS_PROMPT', 'CALL_FAILED', 'ABORTED', 'CLAIM_EXPIRED', 'ATTEMPTS_SPENT',
    'CALL_OVER_BUDGET', 'INTERNAL', 'DAILY_SHARE', 'MONTHLY_SHARE', 'BOOK_READ_ONLY'));

-- #97: "the most recently updated books stay writable" reads each book's newest bible version and most recently
-- saved scene; one index probe each.
CREATE INDEX "BibleEntryVersion_workspaceId_bookId_createdAt_idx" ON "BibleEntryVersion"("workspaceId", "bookId", "createdAt");
CREATE INDEX "ManuscriptScene_workspaceId_bookId_updatedAt_idx" ON "ManuscriptScene"("workspaceId", "bookId", "updatedAt");
