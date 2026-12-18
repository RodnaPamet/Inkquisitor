-- Issue #110 (owner decisions 2026-12-18): in-app notifications. IDS AND CODES ONLY: who a notification is for, its
-- kind, the rows it is about and who caused it; never a word of a comment, question or answer. Three kinds, TEXT under
-- a CHECK (never an enum value, 7.H item 10). Each person turns a kind off per workspace (`NotificationPreference`; no
-- row is on). Deleted 90 days after it was made by the daily `data-retention` job, as the owning role.

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "bookId" TEXT,
    "threadId" TEXT,
    "commentId" TEXT,
    "editorQuestionId" TEXT,
    "membershipId" TEXT,
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationPreference" (
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("workspaceId","userId","kind")
);

-- CreateIndex
CREATE INDEX "Notification_workspaceId_userId_createdAt_idx" ON "Notification"("workspaceId", "userId", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_workspaceId_bookId_threadId_idx" ON "Notification"("workspaceId", "bookId", "threadId");

-- CreateIndex
CREATE INDEX "Notification_userId_idx" ON "Notification"("userId");

-- CreateIndex
CREATE INDEX "Notification_actorId_idx" ON "Notification"("actorId");

-- CreateIndex
CREATE INDEX "Notification_commentId_idx" ON "Notification"("commentId");

-- CreateIndex
CREATE INDEX "Notification_editorQuestionId_idx" ON "Notification"("editorQuestionId");

-- CreateIndex
CREATE INDEX "Notification_workspaceId_membershipId_idx" ON "Notification"("workspaceId", "membershipId");

-- CreateIndex
CREATE INDEX "Notification_createdAt_idx" ON "Notification"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_workspaceId_userId_commentId_key" ON "Notification"("workspaceId", "userId", "commentId");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_workspaceId_userId_editorQuestionId_key" ON "Notification"("workspaceId", "userId", "editorQuestionId");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_workspaceId_userId_membershipId_key" ON "Notification"("workspaceId", "userId", "membershipId");

-- CreateIndex
CREATE INDEX "NotificationPreference_userId_idx" ON "NotificationPreference"("userId");

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_workspaceId_bookId_fkey" FOREIGN KEY ("workspaceId", "bookId") REFERENCES "Book"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_workspaceId_bookId_threadId_fkey" FOREIGN KEY ("workspaceId", "bookId", "threadId") REFERENCES "CommentThread"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "Comment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_editorQuestionId_fkey" FOREIGN KEY ("editorQuestionId") REFERENCES "EditorQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_workspaceId_membershipId_fkey" FOREIGN KEY ("workspaceId", "membershipId") REFERENCES "WorkspaceMembership"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Each kind carries exactly the rows it is about (`NOTIFICATION_KINDS`, src/lib/notifications/vocabulary.ts).
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_kind_shape" CHECK (
    ("kind" = 'COMMENT' AND "bookId" IS NOT NULL AND "threadId" IS NOT NULL AND "commentId" IS NOT NULL
        AND "editorQuestionId" IS NULL AND "membershipId" IS NULL)
    OR ("kind" = 'EDITOR_QUESTION_ANSWERED' AND "bookId" IS NOT NULL AND "editorQuestionId" IS NOT NULL
        AND "threadId" IS NULL AND "commentId" IS NULL AND "membershipId" IS NULL)
    OR ("kind" = 'INVITE_ACCEPTED' AND "membershipId" IS NOT NULL
        AND "bookId" IS NULL AND "threadId" IS NULL AND "commentId" IS NULL AND "editorQuestionId" IS NULL)
);
-- Nobody is notified of their own act.
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_not_own_act" CHECK ("actorId" IS NULL OR "actorId" <> "userId");
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_kind_known" CHECK (
    "kind" IN ('COMMENT', 'EDITOR_QUESTION_ANSWERED', 'INVITE_ACCEPTED')
);

-- ─── Grants ────────────────────────────────────────────────────────────

-- A notification is written once and only marked read: app_user may set `readAt` and nothing else, and deletes none
-- (its subject's cascade and the retention, as the owning role, do). A preference is upserted, never deleted.
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "Notification" FROM app_user;
GRANT UPDATE ("readAt") ON TABLE "Notification" TO app_user;
REVOKE DELETE, TRUNCATE ON TABLE "NotificationPreference" FROM app_user;

-- ─── Row-level security: the workspace, then the book (issue #111) ─────

ALTER TABLE "Notification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Notification" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "Notification";
CREATE POLICY workspace_isolation ON "Notification"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "Notification";
CREATE POLICY superuser_bypass ON "Notification"
    USING (current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "Notification" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');

ALTER TABLE "NotificationPreference" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "NotificationPreference" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "NotificationPreference";
CREATE POLICY workspace_isolation ON "NotificationPreference"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "NotificationPreference";
CREATE POLICY superuser_bypass ON "NotificationPreference"
    USING (current_setting('role') != 'app_user');
