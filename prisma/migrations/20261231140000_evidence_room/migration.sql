-- Phase 17.1 (D81, D82): THE EVIDENCE ROOM. What an author recorded of a game they studied: eight tables, every name
-- starting "Evidence", workspace-scoped, with no `bookId` and no key to a book's row.
--
-- A SIGNIFICANT CHANGE, said plainly:
--   1. A SECOND LOCK. Beside `workspace_isolation`, every table carries a RESTRICTIVE policy `evidence_room`, which
--      passes only when the transaction setting `app.evidence_room` is `open` (set by `runInEvidenceRoom` alone,
--      `src/lib/game/evidence/room.ts`), OR the role is not app_user. An ordinary workspace transaction reads zero
--      rows here and can write none. Without the second term the tables' owner (a purge, a migration) would see no
--      rows either. It binds only code inside a workspace context: `runWithoutRls` and the plain client go past it, as
--      past every policy, and an import guard covers those.
--   2. ITS OWN KEY. Every word of a studied game is in a `sealed` column: one JSON document a row, sealed by the
--      application with a key made for that one study (`EvidenceKey.studyKey`, itself in the encrypted manifest).
--      Deleting a study deletes its key. Every other String column is a code, a hash or an id, and the CHECKs below
--      hold each to its shape.
--   3. LEFT OUT OF EVERY DUMP: `pg_dump --exclude-table-data='"Evidence"*'` (that spelling and no other).
--
-- Nothing is changed in any table that exists: this migration only adds. A rollback of the release leaves the tables
-- where they are, empty in the hosted service (every write there is refused STUDY_LOCAL_ONLY), and reads none of them.

-- CreateTable
CREATE TABLE "EvidenceStudy" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "sealed" TEXT NOT NULL,
    "folderId" TEXT NOT NULL,
    "basis" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'OPEN',
    "oneGameKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EvidenceStudy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvidenceDeclaration" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "studyId" TEXT NOT NULL,
    "lawfulCopy" BOOLEAN NOT NULL,
    "noDuty" BOOLEAN NOT NULL,
    "rightsHolder" TEXT,
    "protection" TEXT,
    "antiCheat" TEXT,
    "online" TEXT,
    "termsBarAnalysis" TEXT,
    "country" TEXT NOT NULL,
    "sealed" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvidenceDeclaration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvidenceUnit" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "studyId" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "sealed" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EvidenceUnit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvidenceItem" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "studyId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "sealed" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvidenceItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvidenceClaim" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "studyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "sealed" TEXT NOT NULL,
    "madeBy" TEXT NOT NULL,
    "decision" TEXT NOT NULL DEFAULT 'PENDING',
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EvidenceClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvidenceCitation" (
    "workspaceId" TEXT NOT NULL,
    "studyId" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvidenceCitation_pkey" PRIMARY KEY ("claimId","itemId")
);

-- CreateTable
CREATE TABLE "EvidenceRun" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "studyId" TEXT NOT NULL,
    "act" TEXT NOT NULL,
    "tool" TEXT NOT NULL,
    "toolVersion" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'QUEUED',
    "outcome" TEXT,
    "requestedById" TEXT,
    "startedAt" TIMESTAMP(3),
    "heartbeatAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "fileCount" INTEGER NOT NULL DEFAULT 0,
    "itemCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EvidenceRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvidenceKey" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "studyId" TEXT NOT NULL,
    "studyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvidenceKey_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceStudy_folderId_key" ON "EvidenceStudy"("folderId");

-- CreateIndex
CREATE INDEX "EvidenceStudy_workspaceId_createdAt_idx" ON "EvidenceStudy"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "EvidenceStudy_workspaceId_oneGameKey_idx" ON "EvidenceStudy"("workspaceId", "oneGameKey");

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceStudy_workspaceId_id_key" ON "EvidenceStudy"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "EvidenceDeclaration_workspaceId_studyId_createdAt_idx" ON "EvidenceDeclaration"("workspaceId", "studyId", "createdAt");

-- CreateIndex
CREATE INDEX "EvidenceUnit_workspaceId_studyId_position_idx" ON "EvidenceUnit"("workspaceId", "studyId", "position");

-- CreateIndex
CREATE INDEX "EvidenceItem_workspaceId_studyId_createdAt_idx" ON "EvidenceItem"("workspaceId", "studyId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceItem_workspaceId_studyId_id_key" ON "EvidenceItem"("workspaceId", "studyId", "id");

-- CreateIndex
CREATE INDEX "EvidenceClaim_workspaceId_studyId_createdAt_idx" ON "EvidenceClaim"("workspaceId", "studyId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceClaim_workspaceId_studyId_id_key" ON "EvidenceClaim"("workspaceId", "studyId", "id");

-- CreateIndex
CREATE INDEX "EvidenceCitation_workspaceId_studyId_claimId_idx" ON "EvidenceCitation"("workspaceId", "studyId", "claimId");

-- CreateIndex
CREATE INDEX "EvidenceCitation_workspaceId_studyId_itemId_idx" ON "EvidenceCitation"("workspaceId", "studyId", "itemId");

-- CreateIndex
CREATE INDEX "EvidenceRun_workspaceId_studyId_createdAt_idx" ON "EvidenceRun"("workspaceId", "studyId", "createdAt");

-- CreateIndex
CREATE INDEX "EvidenceRun_requestedById_idx" ON "EvidenceRun"("requestedById");

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceKey_workspaceId_studyId_key" ON "EvidenceKey"("workspaceId", "studyId");

-- AddForeignKey
ALTER TABLE "EvidenceStudy" ADD CONSTRAINT "EvidenceStudy_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceDeclaration" ADD CONSTRAINT "EvidenceDeclaration_workspaceId_studyId_fkey" FOREIGN KEY ("workspaceId", "studyId") REFERENCES "EvidenceStudy"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceUnit" ADD CONSTRAINT "EvidenceUnit_workspaceId_studyId_fkey" FOREIGN KEY ("workspaceId", "studyId") REFERENCES "EvidenceStudy"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceItem" ADD CONSTRAINT "EvidenceItem_workspaceId_studyId_fkey" FOREIGN KEY ("workspaceId", "studyId") REFERENCES "EvidenceStudy"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceClaim" ADD CONSTRAINT "EvidenceClaim_workspaceId_studyId_fkey" FOREIGN KEY ("workspaceId", "studyId") REFERENCES "EvidenceStudy"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceCitation" ADD CONSTRAINT "EvidenceCitation_workspaceId_studyId_claimId_fkey" FOREIGN KEY ("workspaceId", "studyId", "claimId") REFERENCES "EvidenceClaim"("workspaceId", "studyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceCitation" ADD CONSTRAINT "EvidenceCitation_workspaceId_studyId_itemId_fkey" FOREIGN KEY ("workspaceId", "studyId", "itemId") REFERENCES "EvidenceItem"("workspaceId", "studyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceRun" ADD CONSTRAINT "EvidenceRun_workspaceId_studyId_fkey" FOREIGN KEY ("workspaceId", "studyId") REFERENCES "EvidenceStudy"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceRun" ADD CONSTRAINT "EvidenceRun_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceKey" ADD CONSTRAINT "EvidenceKey_workspaceId_studyId_fkey" FOREIGN KEY ("workspaceId", "studyId") REFERENCES "EvidenceStudy"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ═══════════════════════════════════════════════════════════════════
-- What the columns may hold. The lists are `src/lib/game/evidence/vocabulary.ts`, `rights.ts` and
-- `src/lib/game/dissection/evidence.ts`; `tests/unit/game/evidence-vocabulary.test.ts` holds them equal.

-- A sealed column holds what `seal.ts` made and nothing else: never a plain word.
ALTER TABLE "EvidenceStudy" ADD CONSTRAINT "EvidenceStudy_sealed_shape" CHECK ("sealed" LIKE 'ev1:%');
ALTER TABLE "EvidenceDeclaration" ADD CONSTRAINT "EvidenceDeclaration_sealed_shape" CHECK ("sealed" LIKE 'ev1:%');
ALTER TABLE "EvidenceUnit" ADD CONSTRAINT "EvidenceUnit_sealed_shape" CHECK ("sealed" LIKE 'ev1:%');
ALTER TABLE "EvidenceItem" ADD CONSTRAINT "EvidenceItem_sealed_shape" CHECK ("sealed" LIKE 'ev1:%');
ALTER TABLE "EvidenceClaim" ADD CONSTRAINT "EvidenceClaim_sealed_shape" CHECK ("sealed" LIKE 'ev1:%');

ALTER TABLE "EvidenceStudy" ADD CONSTRAINT "EvidenceStudy_basis_known" CHECK ("basis" IN ('OWN_WORK', 'WRITTEN_PERMISSION', 'OPEN_SOURCE', 'PUBLIC_DOMAIN', 'OBSERVE_ONLY'));
ALTER TABLE "EvidenceStudy" ADD CONSTRAINT "EvidenceStudy_mode_known" CHECK ("mode" IN ('PLAY', 'FILES'));
ALTER TABLE "EvidenceStudy" ADD CONSTRAINT "EvidenceStudy_state_known" CHECK ("state" IN ('OPEN', 'STALE', 'CLOSED'));
ALTER TABLE "EvidenceStudy" ADD CONSTRAINT "EvidenceStudy_shapes" CHECK ("folderId" ~ '^[0-9a-f]{32}$' AND "oneGameKey" ~ '^[0-9a-f]{64}$');

-- A declaration exists only where both answers were yes: a "no" is refused and audited, never stored.
ALTER TABLE "EvidenceDeclaration" ADD CONSTRAINT "EvidenceDeclaration_answers_yes" CHECK ("lawfulCopy" AND "noDuty");
ALTER TABLE "EvidenceDeclaration" ADD CONSTRAINT "EvidenceDeclaration_holder_known" CHECK ("rightsHolder" IS NULL OR "rightsHolder" IN ('ME', 'MY_COMPANY', 'SOMEONE_ELSE'));
ALTER TABLE "EvidenceDeclaration" ADD CONSTRAINT "EvidenceDeclaration_target_known" CHECK (("protection" IS NULL OR "protection" IN ('YES', 'NO', 'UNKNOWN'))
    AND ("antiCheat" IS NULL OR "antiCheat" IN ('YES', 'NO', 'UNKNOWN')) AND ("online" IS NULL OR "online" IN ('YES', 'NO', 'UNKNOWN')));
ALTER TABLE "EvidenceDeclaration" ADD CONSTRAINT "EvidenceDeclaration_terms_known" CHECK ("termsBarAnalysis" IS NULL OR "termsBarAnalysis" IN ('YES', 'NO', 'NOT_STATED'));
ALTER TABLE "EvidenceDeclaration" ADD CONSTRAINT "EvidenceDeclaration_country_known" CHECK ("country" IN ('BULGARIA', 'OTHER_EU', 'US', 'OTHER'));

ALTER TABLE "EvidenceUnit" ADD CONSTRAINT "EvidenceUnit_state_known" CHECK ("state" IN ('READ', 'CUT'));
ALTER TABLE "EvidenceUnit" ADD CONSTRAINT "EvidenceUnit_position" CHECK ("position" >= 0);

ALTER TABLE "EvidenceItem" ADD CONSTRAINT "EvidenceItem_kind_known" CHECK ("kind" IN ('PLAY_NOTE', 'SCREENSHOT', 'VIDEO_SPAN', 'MANUAL_PAGE', 'WEB_PAGE', 'REA_EVIDENCE', 'TELEMETRY', 'EXPERIMENT'));

ALTER TABLE "EvidenceClaim" ADD CONSTRAINT "EvidenceClaim_code_shape" CHECK ("code" ~ '^game:[A-Z][A-Z0-9_]{0,63}$');
ALTER TABLE "EvidenceClaim" ADD CONSTRAINT "EvidenceClaim_status_known" CHECK ("status" IN ('OBSERVED', 'WORKED_OUT', 'INTENT_UNKNOWN'));
ALTER TABLE "EvidenceClaim" ADD CONSTRAINT "EvidenceClaim_made_by_known" CHECK ("madeBy" IN ('AUTHOR', 'MODEL', 'TOOL'));
ALTER TABLE "EvidenceClaim" ADD CONSTRAINT "EvidenceClaim_decision" CHECK ("decision" IN ('PENDING', 'KEPT', 'REJECTED') AND ("decision" = 'PENDING') = ("decidedAt" IS NULL));

ALTER TABLE "EvidenceRun" ADD CONSTRAINT "EvidenceRun_act_known" CHECK ("act" IN ('PLAY_NOTES', 'SCREEN_CAPTURE', 'PLAIN_FILES', 'MOD_KIT_DATA', 'CONTAINER_DATA', 'METADATA_NAMES', 'DECOMPILED_CODE', 'SAVE_FILES', 'PROTECTED_CONTENT'));
ALTER TABLE "EvidenceRun" ADD CONSTRAINT "EvidenceRun_state_known" CHECK ("state" IN ('QUEUED', 'RUNNING', 'STOPPED', 'FAILED', 'DONE'));
ALTER TABLE "EvidenceRun" ADD CONSTRAINT "EvidenceRun_shapes" CHECK ("tool" ~ '^[a-z][a-z0-9_-]{0,31}$' AND "toolVersion" ~ '^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$'
    AND ("outcome" IS NULL OR "outcome" ~ '^[A-Z][A-Z0-9_]{0,63}$') AND "fileCount" >= 0 AND "itemCount" >= 0);
-- A run that is over says how it ended, and one that is not says nothing yet.
ALTER TABLE "EvidenceRun" ADD CONSTRAINT "EvidenceRun_outcome_when_over" CHECK (("state" IN ('QUEUED', 'RUNNING')) = ("outcome" IS NULL));

-- ═══════════════════════════════════════════════════════════════════
-- What never changes. Keep the functions VOLATILE.

-- A declaration is appended and never edited: the newest counts, and the older ones say what was declared then. Only
-- its study's cascade deletes one (app_user holds no DELETE; a referential action runs as the table's owner).
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "EvidenceDeclaration" FROM app_user;
-- A piece of evidence, a citation and a key are written once.
REVOKE UPDATE, TRUNCATE ON TABLE "EvidenceItem" FROM app_user;
REVOKE UPDATE, TRUNCATE ON TABLE "EvidenceCitation" FROM app_user;
REVOKE UPDATE, TRUNCATE ON TABLE "EvidenceKey" FROM app_user;

CREATE OR REPLACE FUNCTION evidence_declaration_append_only() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    RAISE EXCEPTION 'EVIDENCE_DECLARATION_APPEND_ONLY' USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS evidence_declaration_append_only ON "EvidenceDeclaration";
CREATE TRIGGER evidence_declaration_append_only
    BEFORE UPDATE ON "EvidenceDeclaration"
    FOR EACH ROW EXECUTE FUNCTION evidence_declaration_append_only();
DROP TRIGGER IF EXISTS evidence_declaration_no_truncate ON "EvidenceDeclaration";
CREATE TRIGGER evidence_declaration_no_truncate
    BEFORE TRUNCATE ON "EvidenceDeclaration"
    FOR EACH STATEMENT EXECUTE FUNCTION evidence_declaration_append_only();

-- On what ground a study stands, in which way, and where its folder is: another ground is another study.
CREATE OR REPLACE FUNCTION evidence_study_fixed() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF NEW."basis" IS DISTINCT FROM OLD."basis" OR NEW."mode" IS DISTINCT FROM OLD."mode" OR NEW."folderId" IS DISTINCT FROM OLD."folderId"
        OR NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId" THEN
        RAISE EXCEPTION 'EVIDENCE_STUDY_FIXED' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS evidence_study_fixed ON "EvidenceStudy";
CREATE TRIGGER evidence_study_fixed
    BEFORE UPDATE ON "EvidenceStudy"
    FOR EACH ROW EXECUTE FUNCTION evidence_study_fixed();

-- ═══════════════════════════════════════════════════════════════════
-- Row-level security: the workspace's, and the room's.

ALTER TABLE "EvidenceStudy" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EvidenceStudy" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "EvidenceStudy";
CREATE POLICY workspace_isolation ON "EvidenceStudy"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "EvidenceStudy";
CREATE POLICY superuser_bypass ON "EvidenceStudy" USING (current_setting('role') != 'app_user');
DROP POLICY IF EXISTS evidence_room ON "EvidenceStudy";
CREATE POLICY evidence_room ON "EvidenceStudy" AS RESTRICTIVE
    USING (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user')
    WITH CHECK (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user');

ALTER TABLE "EvidenceDeclaration" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EvidenceDeclaration" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "EvidenceDeclaration";
CREATE POLICY workspace_isolation ON "EvidenceDeclaration"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "EvidenceDeclaration";
CREATE POLICY superuser_bypass ON "EvidenceDeclaration" USING (current_setting('role') != 'app_user');
DROP POLICY IF EXISTS evidence_room ON "EvidenceDeclaration";
CREATE POLICY evidence_room ON "EvidenceDeclaration" AS RESTRICTIVE
    USING (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user')
    WITH CHECK (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user');

ALTER TABLE "EvidenceUnit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EvidenceUnit" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "EvidenceUnit";
CREATE POLICY workspace_isolation ON "EvidenceUnit"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "EvidenceUnit";
CREATE POLICY superuser_bypass ON "EvidenceUnit" USING (current_setting('role') != 'app_user');
DROP POLICY IF EXISTS evidence_room ON "EvidenceUnit";
CREATE POLICY evidence_room ON "EvidenceUnit" AS RESTRICTIVE
    USING (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user')
    WITH CHECK (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user');

ALTER TABLE "EvidenceItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EvidenceItem" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "EvidenceItem";
CREATE POLICY workspace_isolation ON "EvidenceItem"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "EvidenceItem";
CREATE POLICY superuser_bypass ON "EvidenceItem" USING (current_setting('role') != 'app_user');
DROP POLICY IF EXISTS evidence_room ON "EvidenceItem";
CREATE POLICY evidence_room ON "EvidenceItem" AS RESTRICTIVE
    USING (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user')
    WITH CHECK (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user');

ALTER TABLE "EvidenceClaim" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EvidenceClaim" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "EvidenceClaim";
CREATE POLICY workspace_isolation ON "EvidenceClaim"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "EvidenceClaim";
CREATE POLICY superuser_bypass ON "EvidenceClaim" USING (current_setting('role') != 'app_user');
DROP POLICY IF EXISTS evidence_room ON "EvidenceClaim";
CREATE POLICY evidence_room ON "EvidenceClaim" AS RESTRICTIVE
    USING (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user')
    WITH CHECK (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user');

ALTER TABLE "EvidenceCitation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EvidenceCitation" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "EvidenceCitation";
CREATE POLICY workspace_isolation ON "EvidenceCitation"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "EvidenceCitation";
CREATE POLICY superuser_bypass ON "EvidenceCitation" USING (current_setting('role') != 'app_user');
DROP POLICY IF EXISTS evidence_room ON "EvidenceCitation";
CREATE POLICY evidence_room ON "EvidenceCitation" AS RESTRICTIVE
    USING (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user')
    WITH CHECK (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user');

ALTER TABLE "EvidenceRun" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EvidenceRun" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "EvidenceRun";
CREATE POLICY workspace_isolation ON "EvidenceRun"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "EvidenceRun";
CREATE POLICY superuser_bypass ON "EvidenceRun" USING (current_setting('role') != 'app_user');
DROP POLICY IF EXISTS evidence_room ON "EvidenceRun";
CREATE POLICY evidence_room ON "EvidenceRun" AS RESTRICTIVE
    USING (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user')
    WITH CHECK (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user');

ALTER TABLE "EvidenceKey" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EvidenceKey" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "EvidenceKey";
CREATE POLICY workspace_isolation ON "EvidenceKey"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "EvidenceKey";
CREATE POLICY superuser_bypass ON "EvidenceKey" USING (current_setting('role') != 'app_user');
DROP POLICY IF EXISTS evidence_room ON "EvidenceKey";
CREATE POLICY evidence_room ON "EvidenceKey" AS RESTRICTIVE
    USING (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user')
    WITH CHECK (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user');
