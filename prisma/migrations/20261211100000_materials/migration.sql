-- Phase 6.3 (D40): submission and launch materials by interview.
--
--   MaterialAnswer      one answer revision to one material question (a book's); encrypted, append-only
--   MaterialVersion     one version of a material's draft (DRAFT from a model call, EDIT by the author); encrypted, append-only
--   QueryLetterVariant  a query letter for one named agent (name and personal line encrypted); editable
--   AuthorBioAnswer     the workspace's author bio interview (personal data); encrypted, append-only
--   AuthorBioVersion    one version of the workspace's author bio; encrypted, append-only
--
-- `kind` and `origin` are strings held by CHECK (no enum: no enum migration). Every table has FORCE row-level
-- security, `workspace_isolation` (USING and WITH CHECK) and `superuser_bypass`.

-- CreateTable
CREATE TABLE "MaterialAnswer" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "questionKey" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MaterialAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MaterialVersion" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "origin" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "baseVersion" INTEGER,
    "promptVersion" TEXT,
    "costMicroUsd" BIGINT NOT NULL DEFAULT 0,
    "refusals" JSONB,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MaterialVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QueryLetterVariant" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "agentName" TEXT NOT NULL,
    "personalLine" TEXT NOT NULL,
    "basedOnVersion" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QueryLetterVariant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthorBioAnswer" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "questionKey" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthorBioAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthorBioVersion" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "origin" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "baseVersion" INTEGER,
    "promptVersion" TEXT,
    "costMicroUsd" BIGINT NOT NULL DEFAULT 0,
    "refusals" JSONB,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthorBioVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MaterialAnswer_createdById_idx" ON "MaterialAnswer"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "MaterialAnswer_workspaceId_id_key" ON "MaterialAnswer"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MaterialAnswer_workspaceId_bookId_kind_questionKey_revision_key" ON "MaterialAnswer"("workspaceId", "bookId", "kind", "questionKey", "revision");

-- CreateIndex
CREATE INDEX "MaterialVersion_createdById_idx" ON "MaterialVersion"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "MaterialVersion_workspaceId_id_key" ON "MaterialVersion"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MaterialVersion_workspaceId_bookId_kind_versionNumber_key" ON "MaterialVersion"("workspaceId", "bookId", "kind", "versionNumber");

-- CreateIndex
CREATE INDEX "QueryLetterVariant_workspaceId_bookId_createdAt_idx" ON "QueryLetterVariant"("workspaceId", "bookId", "createdAt");

-- CreateIndex
CREATE INDEX "QueryLetterVariant_createdById_idx" ON "QueryLetterVariant"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "QueryLetterVariant_workspaceId_id_key" ON "QueryLetterVariant"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "AuthorBioAnswer_createdById_idx" ON "AuthorBioAnswer"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "AuthorBioAnswer_workspaceId_id_key" ON "AuthorBioAnswer"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AuthorBioAnswer_workspaceId_questionKey_revision_key" ON "AuthorBioAnswer"("workspaceId", "questionKey", "revision");

-- CreateIndex
CREATE INDEX "AuthorBioVersion_createdById_idx" ON "AuthorBioVersion"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "AuthorBioVersion_workspaceId_id_key" ON "AuthorBioVersion"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AuthorBioVersion_workspaceId_versionNumber_key" ON "AuthorBioVersion"("workspaceId", "versionNumber");

-- AddForeignKey
ALTER TABLE "MaterialAnswer" ADD CONSTRAINT "MaterialAnswer_workspaceId_bookId_fkey" FOREIGN KEY ("workspaceId", "bookId") REFERENCES "Book"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaterialAnswer" ADD CONSTRAINT "MaterialAnswer_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaterialVersion" ADD CONSTRAINT "MaterialVersion_workspaceId_bookId_fkey" FOREIGN KEY ("workspaceId", "bookId") REFERENCES "Book"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaterialVersion" ADD CONSTRAINT "MaterialVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QueryLetterVariant" ADD CONSTRAINT "QueryLetterVariant_workspaceId_bookId_fkey" FOREIGN KEY ("workspaceId", "bookId") REFERENCES "Book"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QueryLetterVariant" ADD CONSTRAINT "QueryLetterVariant_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthorBioAnswer" ADD CONSTRAINT "AuthorBioAnswer_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthorBioAnswer" ADD CONSTRAINT "AuthorBioAnswer_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthorBioVersion" ADD CONSTRAINT "AuthorBioVersion_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthorBioVersion" ADD CONSTRAINT "AuthorBioVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ═══════════════════════════════════════════════════════════════════
-- What the columns may hold.

ALTER TABLE "MaterialAnswer" ADD CONSTRAINT "MaterialAnswer_kind_known"
    CHECK ("kind" IN ('LOGLINE', 'SYNOPSIS', 'QUERY_LETTER', 'BLURB', 'COMPARABLE_TITLES', 'SERIES_POTENTIAL', 'STORE_DESCRIPTION', 'KEYWORDS'));
ALTER TABLE "MaterialAnswer" ADD CONSTRAINT "MaterialAnswer_revision_positive" CHECK ("revision" >= 1);
ALTER TABLE "MaterialAnswer" ADD CONSTRAINT "MaterialAnswer_question_key_shape" CHECK ("questionKey" ~ '^[a-z][a-z_]{0,39}$');

ALTER TABLE "MaterialVersion" ADD CONSTRAINT "MaterialVersion_kind_known"
    CHECK ("kind" IN ('LOGLINE', 'SYNOPSIS', 'QUERY_LETTER', 'BLURB', 'COMPARABLE_TITLES', 'SERIES_POTENTIAL', 'STORE_DESCRIPTION', 'KEYWORDS'));
ALTER TABLE "MaterialVersion" ADD CONSTRAINT "MaterialVersion_origin_known" CHECK ("origin" IN ('DRAFT', 'EDIT'));
ALTER TABLE "MaterialVersion" ADD CONSTRAINT "MaterialVersion_number_positive" CHECK ("versionNumber" >= 1);
-- An EDIT names the version it was made from; a DRAFT names none and carries its prompt version.
ALTER TABLE "MaterialVersion" ADD CONSTRAINT "MaterialVersion_origin_columns"
    CHECK (("origin" = 'EDIT' AND "baseVersion" IS NOT NULL AND "baseVersion" < "versionNumber") OR ("origin" = 'DRAFT' AND "baseVersion" IS NULL AND "promptVersion" IS NOT NULL));
ALTER TABLE "MaterialVersion" ADD CONSTRAINT "MaterialVersion_money_not_negative" CHECK ("costMicroUsd" >= 0);

ALTER TABLE "QueryLetterVariant" ADD CONSTRAINT "QueryLetterVariant_numbers_positive" CHECK ("basedOnVersion" >= 1 AND "version" >= 1);

ALTER TABLE "AuthorBioAnswer" ADD CONSTRAINT "AuthorBioAnswer_revision_positive" CHECK ("revision" >= 1);
ALTER TABLE "AuthorBioAnswer" ADD CONSTRAINT "AuthorBioAnswer_question_key_shape" CHECK ("questionKey" ~ '^[a-z][a-z_]{0,39}$');

ALTER TABLE "AuthorBioVersion" ADD CONSTRAINT "AuthorBioVersion_origin_known" CHECK ("origin" IN ('DRAFT', 'EDIT'));
ALTER TABLE "AuthorBioVersion" ADD CONSTRAINT "AuthorBioVersion_number_positive" CHECK ("versionNumber" >= 1);
ALTER TABLE "AuthorBioVersion" ADD CONSTRAINT "AuthorBioVersion_origin_columns"
    CHECK (("origin" = 'EDIT' AND "baseVersion" IS NOT NULL AND "baseVersion" < "versionNumber") OR ("origin" = 'DRAFT' AND "baseVersion" IS NULL AND "promptVersion" IS NOT NULL));
ALTER TABLE "AuthorBioVersion" ADD CONSTRAINT "AuthorBioVersion_money_not_negative" CHECK ("costMicroUsd" >= 0);

-- ═══════════════════════════════════════════════════════════════════
-- Append-only answers and versions.
--
-- As SceneVersion (the 5.1 migration): app_user reads and inserts; the trigger refuses UPDATE and DELETE (P0001
-- MATERIAL_APPEND_ONLY) and TRUNCATE for every role, except the delete its book's cascade makes (a book's rows:
-- the book is already gone when the check reads it), the delete its workspace's cascade makes (the author bio's
-- rows: the workspace is already gone), and the clearing of `createdById` when that person is deleted. Keep the
-- function VOLATILE.

REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "MaterialAnswer" FROM app_user;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "MaterialVersion" FROM app_user;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "AuthorBioAnswer" FROM app_user;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "AuthorBioVersion" FROM app_user;

CREATE OR REPLACE FUNCTION material_append_only() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF TG_TABLE_NAME IN ('MaterialAnswer', 'MaterialVersion') THEN
            IF NOT EXISTS (SELECT 1 FROM "Book" WHERE "id" = OLD."bookId") THEN
                RETURN OLD;
            END IF;
        ELSIF NOT EXISTS (SELECT 1 FROM "Workspace" WHERE "id" = OLD."workspaceId") THEN
            RETURN OLD;
        END IF;
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD."createdById" IS NOT NULL
           AND NEW."createdById" IS NULL
           AND (to_jsonb(NEW) - 'createdById') = (to_jsonb(OLD) - 'createdById')
           AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = OLD."createdById") THEN
            RETURN NEW;
        END IF;
    END IF;
    RAISE EXCEPTION 'MATERIAL_APPEND_ONLY: % of % refused', TG_OP, TG_TABLE_NAME
        USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS material_answer_no_update_delete ON "MaterialAnswer";
CREATE TRIGGER material_answer_no_update_delete
    BEFORE UPDATE OR DELETE ON "MaterialAnswer"
    FOR EACH ROW EXECUTE FUNCTION material_append_only();
DROP TRIGGER IF EXISTS material_answer_no_truncate ON "MaterialAnswer";
CREATE TRIGGER material_answer_no_truncate
    BEFORE TRUNCATE ON "MaterialAnswer"
    FOR EACH STATEMENT EXECUTE FUNCTION material_append_only();

DROP TRIGGER IF EXISTS material_version_no_update_delete ON "MaterialVersion";
CREATE TRIGGER material_version_no_update_delete
    BEFORE UPDATE OR DELETE ON "MaterialVersion"
    FOR EACH ROW EXECUTE FUNCTION material_append_only();
DROP TRIGGER IF EXISTS material_version_no_truncate ON "MaterialVersion";
CREATE TRIGGER material_version_no_truncate
    BEFORE TRUNCATE ON "MaterialVersion"
    FOR EACH STATEMENT EXECUTE FUNCTION material_append_only();

DROP TRIGGER IF EXISTS author_bio_answer_no_update_delete ON "AuthorBioAnswer";
CREATE TRIGGER author_bio_answer_no_update_delete
    BEFORE UPDATE OR DELETE ON "AuthorBioAnswer"
    FOR EACH ROW EXECUTE FUNCTION material_append_only();
DROP TRIGGER IF EXISTS author_bio_answer_no_truncate ON "AuthorBioAnswer";
CREATE TRIGGER author_bio_answer_no_truncate
    BEFORE TRUNCATE ON "AuthorBioAnswer"
    FOR EACH STATEMENT EXECUTE FUNCTION material_append_only();

DROP TRIGGER IF EXISTS author_bio_version_no_update_delete ON "AuthorBioVersion";
CREATE TRIGGER author_bio_version_no_update_delete
    BEFORE UPDATE OR DELETE ON "AuthorBioVersion"
    FOR EACH ROW EXECUTE FUNCTION material_append_only();
DROP TRIGGER IF EXISTS author_bio_version_no_truncate ON "AuthorBioVersion";
CREATE TRIGGER author_bio_version_no_truncate
    BEFORE TRUNCATE ON "AuthorBioVersion"
    FOR EACH STATEMENT EXECUTE FUNCTION material_append_only();

-- ═══════════════════════════════════════════════════════════════════
-- Row-level security.

ALTER TABLE "MaterialAnswer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MaterialAnswer" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "MaterialAnswer";
CREATE POLICY workspace_isolation ON "MaterialAnswer"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "MaterialAnswer";
CREATE POLICY superuser_bypass ON "MaterialAnswer"
    USING (current_setting('role') != 'app_user');

ALTER TABLE "MaterialVersion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MaterialVersion" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "MaterialVersion";
CREATE POLICY workspace_isolation ON "MaterialVersion"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "MaterialVersion";
CREATE POLICY superuser_bypass ON "MaterialVersion"
    USING (current_setting('role') != 'app_user');

ALTER TABLE "QueryLetterVariant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "QueryLetterVariant" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "QueryLetterVariant";
CREATE POLICY workspace_isolation ON "QueryLetterVariant"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "QueryLetterVariant";
CREATE POLICY superuser_bypass ON "QueryLetterVariant"
    USING (current_setting('role') != 'app_user');

ALTER TABLE "AuthorBioAnswer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AuthorBioAnswer" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "AuthorBioAnswer";
CREATE POLICY workspace_isolation ON "AuthorBioAnswer"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "AuthorBioAnswer";
CREATE POLICY superuser_bypass ON "AuthorBioAnswer"
    USING (current_setting('role') != 'app_user');

ALTER TABLE "AuthorBioVersion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AuthorBioVersion" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "AuthorBioVersion";
CREATE POLICY workspace_isolation ON "AuthorBioVersion"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "AuthorBioVersion";
CREATE POLICY superuser_bypass ON "AuthorBioVersion"
    USING (current_setting('role') != 'app_user');
