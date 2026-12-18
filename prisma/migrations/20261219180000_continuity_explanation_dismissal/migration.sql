-- Reasoning roadmap I4.H (owner decision 2026-12-18): the author may dismiss an explanation on the Continuity page
-- ("Why these facts were checked together"). The explanation's own rows are replaced by every run whose deep call is
-- answered, so a dismissal lives in a table of its own: the subject's order key and a KEYED HASH of what was explained
-- (its witness pairs and reason codes, HMAC under the workspace's subkey). It holds while a later night explains the
-- same pairs, and stops holding when they change. Ids and a hash only, never a word (CHECKs below).

-- CreateTable
CREATE TABLE "ContinuityExplanationDismissal" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "subjectKey" TEXT NOT NULL,
    "contentKey" TEXT NOT NULL,
    "dismissedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContinuityExplanationDismissal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContinuityExplanationDismissal_workspaceId_bookId_createdAt_idx" ON "ContinuityExplanationDismissal"("workspaceId", "bookId", "createdAt");

-- CreateIndex
CREATE INDEX "ContinuityExplanationDismissal_dismissedById_idx" ON "ContinuityExplanationDismissal"("dismissedById");

-- CreateIndex
CREATE UNIQUE INDEX "ContinuityExplanationDismissal_workspaceId_bookId_subjectKe_key" ON "ContinuityExplanationDismissal"("workspaceId", "bookId", "subjectKey", "contentKey");

-- AddForeignKey
ALTER TABLE "ContinuityExplanationDismissal" ADD CONSTRAINT "ContinuityExplanationDismissal_workspaceId_bookId_fkey" FOREIGN KEY ("workspaceId", "bookId") REFERENCES "Book"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContinuityExplanationDismissal" ADD CONSTRAINT "ContinuityExplanationDismissal_dismissedById_fkey" FOREIGN KEY ("dismissedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Ids and a hash only: a subject is its order key (`KIND:elementId`), the content a SHA-256 HMAC in hex.
ALTER TABLE "ContinuityExplanationDismissal" ADD CONSTRAINT "ContinuityExplanationDismissal_subject_key_shape" CHECK ("subjectKey" ~ '^[A-Z][A-Z_]*:[A-Za-z0-9_-]{1,64}$');
ALTER TABLE "ContinuityExplanationDismissal" ADD CONSTRAINT "ContinuityExplanationDismissal_content_key_shape" CHECK ("contentKey" ~ '^[0-9a-f]{64}$');

-- Row-level security: the workspace, then the book (issue #111).
ALTER TABLE "ContinuityExplanationDismissal" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ContinuityExplanationDismissal" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "ContinuityExplanationDismissal";
CREATE POLICY workspace_isolation ON "ContinuityExplanationDismissal"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "ContinuityExplanationDismissal";
CREATE POLICY superuser_bypass ON "ContinuityExplanationDismissal"
    USING (current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ContinuityExplanationDismissal" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');

-- A dismissal is written, read, dropped past the bound or cleared; nothing ever changes one.
REVOKE UPDATE, TRUNCATE ON TABLE "ContinuityExplanationDismissal" FROM app_user;
