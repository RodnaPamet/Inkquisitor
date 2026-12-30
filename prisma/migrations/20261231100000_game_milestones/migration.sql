-- Phase 12.9 (D74, D77): a game's milestones. "Mark a milestone" records the design as it stands: the whole bible, read
-- into a recorded GAME version (`ExportSnapshot`), under a title of the author's (encrypted by the application).
--
-- HELD HERE AS WELL AS IN THE USECASE: a milestone never changes (only the account's deletion clears who marked it), and
-- the version it names is not deleted from under it (NO ACTION: checked at the end of the statement, so the book's own
-- cascade, which takes both, passes).

-- CreateTable
CREATE TABLE "GameMilestone" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "specSha256" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GameMilestone_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GameMilestone_workspaceId_bookId_createdAt_idx" ON "GameMilestone"("workspaceId", "bookId", "createdAt");

-- CreateIndex
CREATE INDEX "GameMilestone_workspaceId_snapshotId_idx" ON "GameMilestone"("workspaceId", "snapshotId");

-- CreateIndex
CREATE INDEX "GameMilestone_createdById_idx" ON "GameMilestone"("createdById");

-- AddForeignKey
ALTER TABLE "GameMilestone" ADD CONSTRAINT "GameMilestone_workspaceId_bookId_fkey" FOREIGN KEY ("workspaceId", "bookId") REFERENCES "Book"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameMilestone" ADD CONSTRAINT "GameMilestone_workspaceId_snapshotId_fkey" FOREIGN KEY ("workspaceId", "snapshotId") REFERENCES "ExportSnapshot"("workspaceId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameMilestone" ADD CONSTRAINT "GameMilestone_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- An export asked "from a milestone" says so in a column of its own, never in `options`: the release before this one
-- reads `options` strictly and refuses a member it does not know, and a rollback must still read every row. A constant
-- default, so no row is rewritten.
ALTER TABLE "Export" ADD COLUMN "fromMilestone" BOOLEAN NOT NULL DEFAULT false;

-- ═══════════════════════════════════════════════════════════════════
-- What the columns may hold. (`GAME_STAGES`, src/lib/game/readiness/vocabulary.ts.)

ALTER TABLE "GameMilestone" ADD CONSTRAINT "GameMilestone_stage_known" CHECK ("stage" IN ('CONCEPT', 'SYSTEMS', 'CONTENT', 'PRODUCTION', 'VERTICAL_SLICE'));
ALTER TABLE "GameMilestone" ADD CONSTRAINT "GameMilestone_spec_sha256_shape" CHECK ("specSha256" ~ '^[0-9a-f]{64}$');

-- ═══════════════════════════════════════════════════════════════════
-- Append-only. A row is deleted (the OWNER's deletion, its book's or its workspace's cascade) and never changed: only the
-- account's deletion clears who marked it. Keep the function VOLATILE.

REVOKE UPDATE, TRUNCATE ON TABLE "GameMilestone" FROM app_user;

CREATE OR REPLACE FUNCTION game_milestone_append_only() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF NEW."id" IS DISTINCT FROM OLD."id" OR NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId" OR NEW."bookId" IS DISTINCT FROM OLD."bookId"
       OR NEW."stage" IS DISTINCT FROM OLD."stage" OR NEW."title" IS DISTINCT FROM OLD."title" OR NEW."snapshotId" IS DISTINCT FROM OLD."snapshotId"
       OR NEW."specSha256" IS DISTINCT FROM OLD."specSha256" OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
       OR (NEW."createdById" IS DISTINCT FROM OLD."createdById" AND NEW."createdById" IS NOT NULL) THEN
        RAISE EXCEPTION 'GAME_MILESTONE_APPEND_ONLY: a milestone does not change' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS game_milestone_append_only ON "GameMilestone";
CREATE TRIGGER game_milestone_append_only
    BEFORE UPDATE ON "GameMilestone"
    FOR EACH ROW EXECUTE FUNCTION game_milestone_append_only();

-- A milestone names a recorded GAME version of its own project. AFTER, so that row-level security refuses another
-- workspace's row first. (That the project is a game is the usecase's to ask, as it is for a game's other tables.)
CREATE OR REPLACE FUNCTION game_milestone_names_its_version() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM "ExportSnapshot" WHERE "id" = NEW."snapshotId" AND "workspaceId" = NEW."workspaceId" AND "bookId" = NEW."bookId" AND "kind"::text = 'GAME') THEN
        RAISE EXCEPTION 'GAME_MILESTONE_VERSION: a milestone names a recorded version of its own game' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS game_milestone_names_its_version ON "GameMilestone";
CREATE TRIGGER game_milestone_names_its_version
    AFTER INSERT ON "GameMilestone"
    FOR EACH ROW EXECUTE FUNCTION game_milestone_names_its_version();

-- ═══════════════════════════════════════════════════════════════════
-- Row-level security.

ALTER TABLE "GameMilestone" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "GameMilestone" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "GameMilestone";
CREATE POLICY workspace_isolation ON "GameMilestone"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "GameMilestone";
CREATE POLICY superuser_bypass ON "GameMilestone" USING (current_setting('role') != 'app_user');
DROP POLICY IF EXISTS book_scope ON "GameMilestone";
CREATE POLICY book_scope ON "GameMilestone" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
