-- Phase 7.2 (decision D44): onboarding, email verification, password reset and lifecycle email.
--
--   PasswordResetToken   a reset link's SHA-256, single-use, one hour. GLOBAL, no app_user grant.
--   EmailPreference      a person's choice per lifecycle email category. GLOBAL, no app_user grant.
--   OnboardingState      a member's onboarding in a workspace. Workspace-scoped, row-level security.
--   LifecycleEmail       the lifecycle emails sent about a workspace. Workspace-scoped, row-level security.
--   Book.sample          the sample book's label.
--
-- Every new code is TEXT held by a CHECK, never an enum value (7.H item 10: no two-deploy enum change).
-- Additive only: a container of the previous build reads every existing table as before.

-- ─── Account tables (global) ───────────────────────────────────────────

CREATE TABLE "PasswordResetToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key" ON "PasswordResetToken"("tokenHash");
CREATE INDEX "PasswordResetToken_userId_idx" ON "PasswordResetToken"("userId");
CREATE INDEX "PasswordResetToken_expiresAt_idx" ON "PasswordResetToken"("expiresAt");
ALTER TABLE "PasswordResetToken" ADD CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- A SHA-256 in hex, never a raw token.
ALTER TABLE "PasswordResetToken" ADD CONSTRAINT "PasswordResetToken_hash_shape" CHECK ("tokenHash" ~ '^[0-9a-f]{64}$');
REVOKE ALL ON TABLE "PasswordResetToken" FROM app_user;

CREATE TABLE "EmailPreference" (
    "userId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "subscribed" BOOLEAN NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailPreference_pkey" PRIMARY KEY ("userId","category")
);
ALTER TABLE "EmailPreference" ADD CONSTRAINT "EmailPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailPreference" ADD CONSTRAINT "EmailPreference_category_known" CHECK ("category" IN ('SESSION_REMINDER', 'WEEKLY_PROGRESS'));
REVOKE ALL ON TABLE "EmailPreference" FROM app_user;

-- ─── The sample book's label ───────────────────────────────────────────

ALTER TABLE "Book" ADD COLUMN "sample" BOOLEAN NOT NULL DEFAULT false;

-- ─── Onboarding state ──────────────────────────────────────────────────

CREATE TABLE "OnboardingState" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "bookId" TEXT,
    "premiseElementId" TEXT,
    "skippedAt" TIMESTAMP(3),
    "tourSeen" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "tourDismissedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnboardingState_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OnboardingState_workspaceId_userId_key" ON "OnboardingState"("workspaceId", "userId");
CREATE INDEX "OnboardingState_userId_idx" ON "OnboardingState"("userId");
CREATE INDEX "OnboardingState_workspaceId_bookId_idx" ON "OnboardingState"("workspaceId", "bookId");
ALTER TABLE "OnboardingState" ADD CONSTRAINT "OnboardingState_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OnboardingState" ADD CONSTRAINT "OnboardingState_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- A purged book clears only its own column (the workspace stays).
ALTER TABLE "OnboardingState" ADD CONSTRAINT "OnboardingState_workspaceId_bookId_fkey" FOREIGN KEY ("workspaceId", "bookId") REFERENCES "Book"("workspaceId", "id") ON DELETE SET NULL ("bookId") ON UPDATE CASCADE;
ALTER TABLE "OnboardingState" ADD CONSTRAINT "OnboardingState_tour_known" CHECK ("tourSeen" <@ ARRAY['BIBLE', 'CANVAS', 'GRILL_NEXT']::TEXT[]);

-- A member's state is never deleted by a request (only by the member's or the workspace's cascade).
REVOKE DELETE, TRUNCATE ON TABLE "OnboardingState" FROM app_user;

ALTER TABLE "OnboardingState" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OnboardingState" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "OnboardingState";
CREATE POLICY workspace_isolation ON "OnboardingState"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "OnboardingState";
CREATE POLICY superuser_bypass ON "OnboardingState"
    USING (current_setting('role') != 'app_user');

-- ─── Lifecycle emails ──────────────────────────────────────────────────

CREATE TABLE "LifecycleEmail" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMP(3),

    CONSTRAINT "LifecycleEmail_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LifecycleEmail_workspaceId_userId_category_periodKey_key" ON "LifecycleEmail"("workspaceId", "userId", "category", "periodKey");
CREATE INDEX "LifecycleEmail_userId_idx" ON "LifecycleEmail"("userId");
CREATE INDEX "LifecycleEmail_workspaceId_status_createdAt_idx" ON "LifecycleEmail"("workspaceId", "status", "createdAt");
CREATE INDEX "LifecycleEmail_workspaceId_userId_category_createdAt_idx" ON "LifecycleEmail"("workspaceId", "userId", "category", "createdAt");
ALTER TABLE "LifecycleEmail" ADD CONSTRAINT "LifecycleEmail_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LifecycleEmail" ADD CONSTRAINT "LifecycleEmail_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LifecycleEmail" ADD CONSTRAINT "LifecycleEmail_category_known" CHECK ("category" IN ('SESSION_REMINDER', 'WEEKLY_PROGRESS'));
ALTER TABLE "LifecycleEmail" ADD CONSTRAINT "LifecycleEmail_status_known" CHECK ("status" IN ('QUEUED', 'SENT', 'SKIPPED', 'FAILED'));
ALTER TABLE "LifecycleEmail" ADD CONSTRAINT "LifecycleEmail_reason_known" CHECK ("reason" IS NULL OR "reason" IN (
    'UNSUBSCRIBED', 'EMAIL_UNVERIFIED', 'NOT_A_MEMBER', 'NO_ACTIVITY', 'ACTIVE_AGAIN', 'NOT_DELIVERED', 'SEND_FAILED', 'EMAILS_OFF'));
ALTER TABLE "LifecycleEmail" ADD CONSTRAINT "LifecycleEmail_reason_pairs_status" CHECK (("status" IN ('SKIPPED', 'FAILED')) = ("reason" IS NOT NULL));
-- A period's shape: an idle stretch's date or an ISO week. Never free text.
ALTER TABLE "LifecycleEmail" ADD CONSTRAINT "LifecycleEmail_period_shape" CHECK ("periodKey" ~ '^(idle:[0-9]{4}-[0-9]{2}-[0-9]{2}|week:[0-9]{4}-W[0-9]{2})$');

-- The ledger is never deleted by a request.
REVOKE DELETE, TRUNCATE ON TABLE "LifecycleEmail" FROM app_user;

ALTER TABLE "LifecycleEmail" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LifecycleEmail" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "LifecycleEmail";
CREATE POLICY workspace_isolation ON "LifecycleEmail"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "LifecycleEmail";
CREATE POLICY superuser_bypass ON "LifecycleEmail"
    USING (current_setting('role') != 'app_user');
