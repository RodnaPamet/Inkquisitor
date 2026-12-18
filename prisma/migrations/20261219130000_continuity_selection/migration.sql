-- Reasoning roadmap I4 (owner decisions 2026-12-18): the explanation on the Continuity page. Why the nightly deep
-- check's call for an OVERSIZED subject held the facts it did — the typed selector's choice — kept in two tables of
-- IDS AND COUNTS ONLY (never a word of a fact; the run's metrics stay counts). One row a subject whose call the model
-- answered, and one a witness pair the selector placed; the run's finish deletes every earlier run's rows, so only the
-- book's latest run that made a deep call is explained. Read-only: nothing here is decided or dismissed.

-- The run's book travels in its selection rows' key (a same-book composite key).
CREATE UNIQUE INDEX "ContinuityRun_workspaceId_bookId_id_key" ON "ContinuityRun"("workspaceId", "bookId", "id");

-- CreateTable
CREATE TABLE "ContinuitySelectionSubject" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "subjectKey" TEXT NOT NULL,
    "newFacts" INTEGER NOT NULL,
    "factsSent" INTEGER NOT NULL,
    "factsOmitted" INTEGER NOT NULL,
    "pairsShown" INTEGER NOT NULL,
    "pairsOmitted" INTEGER NOT NULL,
    "reasons" TEXT[],
    "pairsCut" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContinuitySelectionSubject_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContinuitySelectionPair" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "subjectKey" TEXT NOT NULL,
    "newFactId" TEXT NOT NULL,
    "oldFactId" TEXT NOT NULL,
    "shown" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContinuitySelectionPair_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContinuitySelectionSubject_workspaceId_bookId_subjectKey_idx" ON "ContinuitySelectionSubject"("workspaceId", "bookId", "subjectKey");

-- CreateIndex
CREATE INDEX "ContinuitySelectionPair_workspaceId_bookId_runId_subjectKey_idx" ON "ContinuitySelectionPair"("workspaceId", "bookId", "runId", "subjectKey");

-- AddForeignKey
ALTER TABLE "ContinuitySelectionSubject" ADD CONSTRAINT "ContinuitySelectionSubject_workspaceId_bookId_runId_fkey" FOREIGN KEY ("workspaceId", "bookId", "runId") REFERENCES "ContinuityRun"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContinuitySelectionPair" ADD CONSTRAINT "ContinuitySelectionPair_workspaceId_bookId_runId_fkey" FOREIGN KEY ("workspaceId", "bookId", "runId") REFERENCES "ContinuityRun"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Ids, codes and counts only: a subject is its order key (`KIND:elementId`), a fact its id.
ALTER TABLE "ContinuitySelectionSubject" ADD CONSTRAINT "ContinuitySelectionSubject_subject_key_shape" CHECK ("subjectKey" ~ '^[A-Z][A-Z_]*:[A-Za-z0-9_-]{1,64}$');
ALTER TABLE "ContinuitySelectionSubject" ADD CONSTRAINT "ContinuitySelectionSubject_counts" CHECK (
    "newFacts" >= 0 AND "factsSent" >= 0 AND "factsOmitted" >= 0 AND "pairsShown" >= 0 AND "pairsOmitted" >= 0
);
ALTER TABLE "ContinuitySelectionSubject" ADD CONSTRAINT "ContinuitySelectionSubject_reasons_known" CHECK (
    "reasons" IS NOT NULL AND "reasons" <@ ARRAY['NEW_FACTS_CUT', 'NO_WITNESS']::text[]
);
ALTER TABLE "ContinuitySelectionPair" ADD CONSTRAINT "ContinuitySelectionPair_subject_key_shape" CHECK ("subjectKey" ~ '^[A-Z][A-Z_]*:[A-Za-z0-9_-]{1,64}$');
ALTER TABLE "ContinuitySelectionPair" ADD CONSTRAINT "ContinuitySelectionPair_fact_ids_shape" CHECK (
    "newFactId" ~ '^[A-Za-z0-9_-]{1,64}$' AND "oldFactId" ~ '^[A-Za-z0-9_-]{1,64}$' AND "newFactId" <> "oldFactId"
);

-- Row-level security: the workspace, then the book (issue #111).
ALTER TABLE "ContinuitySelectionSubject" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ContinuitySelectionSubject" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "ContinuitySelectionSubject";
CREATE POLICY workspace_isolation ON "ContinuitySelectionSubject"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "ContinuitySelectionSubject";
CREATE POLICY superuser_bypass ON "ContinuitySelectionSubject"
    USING (current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ContinuitySelectionSubject" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');

ALTER TABLE "ContinuitySelectionPair" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ContinuitySelectionPair" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "ContinuitySelectionPair";
CREATE POLICY workspace_isolation ON "ContinuitySelectionPair"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "ContinuitySelectionPair";
CREATE POLICY superuser_bypass ON "ContinuitySelectionPair"
    USING (current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ContinuitySelectionPair" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');

-- The run's finish writes a run's rows and deletes the earlier runs'; nothing ever changes a row.
REVOKE UPDATE, TRUNCATE ON TABLE "ContinuitySelectionSubject" FROM app_user;
REVOKE UPDATE, TRUNCATE ON TABLE "ContinuitySelectionPair" FROM app_user;
