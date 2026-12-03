-- Phase 5.H-a — the owner's addendum to D36 (2026-11-27).
--
--   A  THE AUDIT TRAIL GOES WITH THE PURGE   a purged workspace's audit rows are deleted too (full deletion is full).
--                                            The append-only trigger admits ONE delete: the purge's own, for rows of
--                                            a workspace whose row is already gone and which the transaction names in
--                                            `inkquisitor.workspace_purge`, by any role but app_user. An audit row is
--                                            refused for a workspace that no longer exists, so nothing can append to a
--                                            purged trail. What is kept is one PLATFORM record: `PurgedWorkspace`, a
--                                            workspace id and the date it was purged — no name, no text, no email —
--                                            global, append-only, and unreadable to app_user (no request path reads it).
--   D  RESTORABLE CHAPTERS AND PARTS         a deleted chapter or part is SOFT for 30 days, as a scene is: hidden from
--                                            every read with everything under it, restorable whole, then purged by the
--                                            daily manuscript purge (job `scene-purge`) with everything under it. The
--                                            database refuses an earlier hard delete. A row hidden BY a deletion above
--                                            it records which (`deletedWith`), so a restore brings back exactly what
--                                            that deletion took — never a scene deleted on its own.
--
-- (B — members stay signed in while a workspace is deleted — and C — word search reads scene cards — change no schema.)

-- ═══════════════════════════════════════════════════════════════════
-- D. Restorable chapters and parts
-- ═══════════════════════════════════════════════════════════════════

-- AlterTable
ALTER TABLE "ManuscriptPart" ADD COLUMN     "deletedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ManuscriptChapter" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "deletedWith" "ManuscriptDeletedWith";

-- AlterTable
ALTER TABLE "ManuscriptScene" ADD COLUMN     "deletedWith" "ManuscriptDeletedWith";

-- `deletedWith` names the deletion ABOVE a row that hid it: a chapter only ever by its PART's, a scene by its CHAPTER's
-- or its chapter's PART's. NULL on a deleted row is "deleted on its own" (its own Recently deleted entry and clock).
-- Only a deleted row names one.
ALTER TABLE "ManuscriptChapter" ADD CONSTRAINT "ManuscriptChapter_deleted_with_part_only" CHECK ("deletedWith" IS NULL OR ("deletedWith" = 'PART' AND "deletedAt" IS NOT NULL));
ALTER TABLE "ManuscriptScene" ADD CONSTRAINT "ManuscriptScene_deleted_with_only_when_deleted" CHECK ("deletedWith" IS NULL OR "deletedAt" IS NOT NULL);

-- A LIVE part's and chapter's place is unique under its parent; a deleted one keeps its old rank, which a live one may
-- take meanwhile (a restore goes back to its place when it is free, else to the end). Prisma cannot spell a partial
-- unique index (the schema carries the plain index): never add a `@@unique` for either.
-- DropIndex
DROP INDEX "ManuscriptPart_manuscriptId_rank_key";
CREATE UNIQUE INDEX "ManuscriptPart_manuscriptId_rank_live_key" ON "ManuscriptPart"("manuscriptId", "rank") WHERE "deletedAt" IS NULL;
-- CreateIndex
CREATE INDEX "ManuscriptPart_manuscriptId_rank_idx" ON "ManuscriptPart"("manuscriptId", "rank");

-- DropIndex
DROP INDEX "ManuscriptChapter_partId_rank_key";
CREATE UNIQUE INDEX "ManuscriptChapter_partId_rank_live_key" ON "ManuscriptChapter"("partId", "rank") WHERE "deletedAt" IS NULL;
-- CreateIndex
CREATE INDEX "ManuscriptChapter_partId_rank_idx" ON "ManuscriptChapter"("partId", "rank");

-- CreateIndex
CREATE INDEX "ManuscriptPart_workspaceId_bookId_deletedAt_idx" ON "ManuscriptPart"("workspaceId", "bookId", "deletedAt");
-- CreateIndex
CREATE INDEX "ManuscriptPart_deletedAt_idx" ON "ManuscriptPart"("deletedAt");
-- CreateIndex
CREATE INDEX "ManuscriptChapter_workspaceId_bookId_deletedAt_idx" ON "ManuscriptChapter"("workspaceId", "bookId", "deletedAt");
-- CreateIndex
CREATE INDEX "ManuscriptChapter_deletedAt_idx" ON "ManuscriptChapter"("deletedAt");

-- A part is deleted for good only by its purge (30 days after its deletion, the database's clock) or by the cascade of
-- its MANUSCRIPT (the book purged, the workspace purged), recognised by the manuscript row being gone already.
CREATE OR REPLACE FUNCTION manuscript_part_delete_only_when_purge_due() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM "Manuscript" WHERE "id" = OLD."manuscriptId") THEN
        RETURN OLD;
    END IF;
    IF OLD."deletedAt" IS NOT NULL AND OLD."deletedAt" <= (now() AT TIME ZONE 'UTC') - interval '30 days' THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION 'PART_DELETE_NOT_DUE: a part is deleted for good only 30 days after it was deleted'
        USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS manuscript_part_delete_only_when_purge_due ON "ManuscriptPart";
CREATE TRIGGER manuscript_part_delete_only_when_purge_due
    BEFORE DELETE ON "ManuscriptPart"
    FOR EACH ROW EXECUTE FUNCTION manuscript_part_delete_only_when_purge_due();

-- A chapter likewise: its purge, or the cascade of its PART (a part purged, or the manuscript's cascade through it).
CREATE OR REPLACE FUNCTION manuscript_chapter_delete_only_when_purge_due() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM "ManuscriptPart" WHERE "id" = OLD."partId") THEN
        RETURN OLD;
    END IF;
    IF OLD."deletedAt" IS NOT NULL AND OLD."deletedAt" <= (now() AT TIME ZONE 'UTC') - interval '30 days' THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION 'CHAPTER_DELETE_NOT_DUE: a chapter is deleted for good only 30 days after it was deleted'
        USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS manuscript_chapter_delete_only_when_purge_due ON "ManuscriptChapter";
CREATE TRIGGER manuscript_chapter_delete_only_when_purge_due
    BEFORE DELETE ON "ManuscriptChapter"
    FOR EACH ROW EXECUTE FUNCTION manuscript_chapter_delete_only_when_purge_due();

-- For app_user a newly set `deletedAt` is the DATABASE's clock, as a scene's (the window is never an app server's
-- clock or a caller's choice). One transaction's deletion of a chapter and the scenes it hides therefore share one
-- instant. The superuser (tests backdating a deletion) is left alone.
CREATE OR REPLACE FUNCTION manuscript_container_deleted_at_is_now() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF current_setting('role') <> 'app_user' OR NEW."deletedAt" IS NULL THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE' THEN
        IF NEW."deletedAt" IS NOT DISTINCT FROM OLD."deletedAt" THEN
            RETURN NEW;
        END IF;
    END IF;
    NEW."deletedAt" := (now() AT TIME ZONE 'UTC');
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS manuscript_part_deleted_at_is_now ON "ManuscriptPart";
CREATE TRIGGER manuscript_part_deleted_at_is_now
    BEFORE INSERT OR UPDATE OF "deletedAt" ON "ManuscriptPart"
    FOR EACH ROW EXECUTE FUNCTION manuscript_container_deleted_at_is_now();

DROP TRIGGER IF EXISTS manuscript_chapter_deleted_at_is_now ON "ManuscriptChapter";
CREATE TRIGGER manuscript_chapter_deleted_at_is_now
    BEFORE INSERT OR UPDATE OF "deletedAt" ON "ManuscriptChapter"
    FOR EACH ROW EXECUTE FUNCTION manuscript_container_deleted_at_is_now();

-- ═══════════════════════════════════════════════════════════════════
-- A. The audit trail goes with the purge
-- ═══════════════════════════════════════════════════════════════════
--
-- The trail stays append-only for every role (0.3): UPDATE and TRUNCATE are refused always, and DELETE is refused
-- except for the workspace purge's own statement — a role other than app_user (app_user holds no DELETE grant anyway),
-- in a transaction that names the workspace in `inkquisitor.workspace_purge` (transaction-local, set by
-- `WorkspaceDeletionRepository.deleteAuditTrail`), for a row whose workspace row is already gone (the purge deletes the
-- workspace first, in the same transaction). So no row of a standing workspace is ever deleted, by anyone.

CREATE OR REPLACE FUNCTION audit_log_append_only() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF current_setting('role') <> 'app_user'
           AND current_setting('inkquisitor.workspace_purge', true) = OLD."workspaceId"
           AND NOT EXISTS (SELECT 1 FROM "Workspace" WHERE "id" = OLD."workspaceId") THEN
            RETURN OLD;
        END IF;
    END IF;
    RAISE EXCEPTION 'AuditLog is append-only: % refused', TG_OP
        USING ERRCODE = 'P0001';
END;
$$;

-- Nothing appends to the trail of a workspace that no longer exists: a purged workspace's trail stays gone, whoever
-- writes (a sign-in event, a job still running at the purge). Under app_user the workspace row is visible only to its
-- own context, which is the only context allowed to append to its trail anyway. AFTER the row, so row-level security's
-- WITH CHECK answers first for another workspace's row (as for every other table), and this only for a gone workspace.
CREATE OR REPLACE FUNCTION audit_log_workspace_exists() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM "Workspace" WHERE "id" = NEW."workspaceId") THEN
        RAISE EXCEPTION 'AUDIT_WORKSPACE_GONE: no audit row for a workspace that does not exist'
            USING ERRCODE = 'P0001';
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS audit_log_workspace_exists ON "AuditLog";
CREATE TRIGGER audit_log_workspace_exists
    AFTER INSERT ON "AuditLog"
    FOR EACH ROW EXECUTE FUNCTION audit_log_workspace_exists();

-- The platform's record that a workspace was purged: its id and the date, and nothing else (GLOBAL_MODELS). Written
-- only by the purge, as the owning role, in the purge's transaction; app_user holds no grant, so no request reads it.
-- CreateTable
CREATE TABLE "PurgedWorkspace" (
    "purgedWorkspaceId" TEXT NOT NULL,
    "purgedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurgedWorkspace_pkey" PRIMARY KEY ("purgedWorkspaceId")
);

ALTER TABLE "PurgedWorkspace" ADD CONSTRAINT "PurgedWorkspace_id_only" CHECK ("purgedWorkspaceId" ~ '^[A-Za-z0-9_-]{1,64}$');

REVOKE ALL ON TABLE "PurgedWorkspace" FROM app_user;

CREATE OR REPLACE FUNCTION purged_workspace_append_only() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'PurgedWorkspace is append-only: % refused', TG_OP
        USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS purged_workspace_no_update_delete ON "PurgedWorkspace";
CREATE TRIGGER purged_workspace_no_update_delete
    BEFORE UPDATE OR DELETE ON "PurgedWorkspace"
    FOR EACH ROW EXECUTE FUNCTION purged_workspace_append_only();

DROP TRIGGER IF EXISTS purged_workspace_no_truncate ON "PurgedWorkspace";
CREATE TRIGGER purged_workspace_no_truncate
    BEFORE TRUNCATE ON "PurgedWorkspace"
    FOR EACH STATEMENT EXECUTE FUNCTION purged_workspace_append_only();
