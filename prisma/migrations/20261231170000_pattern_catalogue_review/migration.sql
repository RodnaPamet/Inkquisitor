-- Phase 8.2 (D54, D111): the owner's review of a catalogue reading.
--   PatternCatalogueReview  one verdict on one occurrence of a committed reading, keyed on the occurrence's content hash;
--                           exported as review.json and committed. Workspace-scoped (the operator's workspace), purged
--                           with it; the corrected gloss is encrypted (the manifest).

CREATE TABLE "PatternCatalogueReview" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "work" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "occurrenceKey" TEXT NOT NULL,
    "verdict" TEXT NOT NULL,
    "correctedMove" TEXT,
    "correctedArgs" JSONB,
    "correctedGloss" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PatternCatalogueReview_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PatternCatalogueReview_workspaceId_idx" ON "PatternCatalogueReview"("workspaceId");

CREATE UNIQUE INDEX "PatternCatalogueReview_workspaceId_work_contentHash_key" ON "PatternCatalogueReview"("workspaceId", "work", "contentHash");

ALTER TABLE "PatternCatalogueReview" ADD CONSTRAINT "PatternCatalogueReview_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The work is one of the catalogue's two; the hash a SHA-256; the key an occurrence key; the verdict one of three.
ALTER TABLE "PatternCatalogueReview" ADD CONSTRAINT "PatternCatalogueReview_work"
    CHECK ("work" IN ('commedia', 'odyssey'));
ALTER TABLE "PatternCatalogueReview" ADD CONSTRAINT "PatternCatalogueReview_content_hash"
    CHECK ("contentHash" ~ '^sha256:[0-9a-f]{64}$');
ALTER TABLE "PatternCatalogueReview" ADD CONSTRAINT "PatternCatalogueReview_occurrence_key"
    CHECK (length("occurrenceKey") BETWEEN 1 AND 200);
ALTER TABLE "PatternCatalogueReview" ADD CONSTRAINT "PatternCatalogueReview_verdict"
    CHECK ("verdict" IN ('ACCEPT', 'CORRECT', 'REJECT'));
-- A correction names its code and bindings; only a correction carries them, or a gloss.
ALTER TABLE "PatternCatalogueReview" ADD CONSTRAINT "PatternCatalogueReview_correction_shape"
    CHECK (
        ("verdict" = 'CORRECT' AND "correctedMove" IS NOT NULL AND "correctedArgs" IS NOT NULL AND length("correctedMove") <= 80)
        OR ("verdict" <> 'CORRECT' AND "correctedMove" IS NULL AND "correctedArgs" IS NULL AND "correctedGloss" IS NULL)
    );

ALTER TABLE "PatternCatalogueReview" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PatternCatalogueReview" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "PatternCatalogueReview";
CREATE POLICY workspace_isolation ON "PatternCatalogueReview"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "PatternCatalogueReview";
CREATE POLICY superuser_bypass ON "PatternCatalogueReview"
    USING (current_setting('role') != 'app_user');
