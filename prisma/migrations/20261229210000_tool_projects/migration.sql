-- Phase 13.2 (D77): the tools of this computer, the engine folder a game is linked to, and the documents exported for it.
-- The run tables follow in 20261229210100. States are TEXT under a CHECK. The executable, the folder's path and a
-- document's body are encrypted by the application; a hash, a code and an id are not.

-- CreateTable
CREATE TABLE "ToolConnection" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "tool" TEXT NOT NULL,
    "toolVersion" TEXT NOT NULL,
    "executable" TEXT NOT NULL,
    "adapterVersion" TEXT,
    "toolListSha256" TEXT,
    "state" TEXT NOT NULL DEFAULT 'FOUND',
    "lastSeenAt" TIMESTAMP(3),
    "lastErrorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ToolConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GameProjectLink" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "connectionId" TEXT,
    "tool" TEXT NOT NULL,
    "rootPath" TEXT NOT NULL,
    "rootKey" TEXT NOT NULL,
    "projectFileId" TEXT,
    "engineVersion" TEXT,
    "state" TEXT NOT NULL DEFAULT 'LINKED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GameProjectLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GameDocument" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "levelElementId" TEXT,
    "number" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "formatVersion" INTEGER NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GameDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ToolConnection_workspaceId_tool_createdAt_idx" ON "ToolConnection"("workspaceId", "tool", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ToolConnection_workspaceId_id_key" ON "ToolConnection"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "GameProjectLink_workspaceId_bookId_createdAt_idx" ON "GameProjectLink"("workspaceId", "bookId", "createdAt");

-- CreateIndex
CREATE INDEX "GameProjectLink_workspaceId_connectionId_idx" ON "GameProjectLink"("workspaceId", "connectionId");

-- CreateIndex
CREATE UNIQUE INDEX "GameProjectLink_workspaceId_id_key" ON "GameProjectLink"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "GameProjectLink_workspaceId_bookId_id_key" ON "GameProjectLink"("workspaceId", "bookId", "id");

-- CreateIndex
CREATE INDEX "GameDocument_workspaceId_bookId_kind_createdAt_idx" ON "GameDocument"("workspaceId", "bookId", "kind", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "GameDocument_workspaceId_id_key" ON "GameDocument"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "GameDocument_workspaceId_bookId_id_key" ON "GameDocument"("workspaceId", "bookId", "id");

-- AddForeignKey
ALTER TABLE "ToolConnection" ADD CONSTRAINT "ToolConnection_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameProjectLink" ADD CONSTRAINT "GameProjectLink_workspaceId_bookId_fkey" FOREIGN KEY ("workspaceId", "bookId") REFERENCES "Book"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameProjectLink" ADD CONSTRAINT "GameProjectLink_workspaceId_connectionId_fkey" FOREIGN KEY ("workspaceId", "connectionId") REFERENCES "ToolConnection"("workspaceId", "id") ON DELETE SET NULL ("connectionId") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameDocument" ADD CONSTRAINT "GameDocument_workspaceId_bookId_fkey" FOREIGN KEY ("workspaceId", "bookId") REFERENCES "Book"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ═══════════════════════════════════════════════════════════════════
-- What the columns may hold.

ALTER TABLE "ToolConnection" ADD CONSTRAINT "ToolConnection_tool_known" CHECK ("tool" IN ('BLENDER', 'MAYA', 'UNITY', 'UNREAL'));
ALTER TABLE "ToolConnection" ADD CONSTRAINT "ToolConnection_state_known" CHECK ("state" IN ('FOUND', 'READY', 'NEEDS_REVIEW', 'UNSUPPORTED', 'OFF'));
ALTER TABLE "ToolConnection" ADD CONSTRAINT "ToolConnection_ready_has_tool_list" CHECK ("state" <> 'READY' OR "toolListSha256" IS NOT NULL);
ALTER TABLE "ToolConnection" ADD CONSTRAINT "ToolConnection_hash_shape" CHECK ("toolListSha256" IS NULL OR "toolListSha256" ~ '^[0-9a-f]{64}$');
ALTER TABLE "ToolConnection" ADD CONSTRAINT "ToolConnection_error_shape" CHECK ("lastErrorCode" IS NULL OR "lastErrorCode" ~ '^[A-Z][A-Z0-9_]{1,63}$');
ALTER TABLE "ToolConnection" ADD CONSTRAINT "ToolConnection_versions_short" CHECK (length("toolVersion") BETWEEN 1 AND 100 AND length("adapterVersion") <= 100);

ALTER TABLE "GameProjectLink" ADD CONSTRAINT "GameProjectLink_tool_known" CHECK ("tool" IN ('BLENDER', 'MAYA', 'UNITY', 'UNREAL'));
ALTER TABLE "GameProjectLink" ADD CONSTRAINT "GameProjectLink_state_known" CHECK ("state" IN ('LINKED', 'MISSING', 'MOVED', 'UNLINKED'));
ALTER TABLE "GameProjectLink" ADD CONSTRAINT "GameProjectLink_root_key_shape" CHECK ("rootKey" ~ '^[0-9a-f]{64}$');
ALTER TABLE "GameProjectLink" ADD CONSTRAINT "GameProjectLink_file_id_shape" CHECK ("projectFileId" IS NULL OR "projectFileId" ~ '^[A-Za-z0-9_-]{8,64}$');
ALTER TABLE "GameProjectLink" ADD CONSTRAINT "GameProjectLink_engine_version_short" CHECK (length("engineVersion") BETWEEN 1 AND 100);

ALTER TABLE "GameDocument" ADD CONSTRAINT "GameDocument_kind_known" CHECK ("kind" IN ('SPEC', 'LAYOUT'));
-- A level only for a layout, and a layout always of a level.
ALTER TABLE "GameDocument" ADD CONSTRAINT "GameDocument_level_of_layout" CHECK (("kind" = 'LAYOUT') = ("levelElementId" IS NOT NULL));
ALTER TABLE "GameDocument" ADD CONSTRAINT "GameDocument_numbers_positive" CHECK ("number" >= 1 AND "formatVersion" >= 1);
ALTER TABLE "GameDocument" ADD CONSTRAINT "GameDocument_hash_shape" CHECK ("sha256" ~ '^[0-9a-f]{64}$');

-- One folder is one book's, while the link is live. (Partial: Prisma cannot spell it, so never add a @@unique for it.)
CREATE UNIQUE INDEX "GameProjectLink_one_live_folder" ON "GameProjectLink"("workspaceId", "rootKey") WHERE "state" <> 'UNLINKED';
-- A document's number within its kind, and its level: a SPEC has no level, and two of one number are still one too many.
CREATE UNIQUE INDEX "GameDocument_number_key" ON "GameDocument"("workspaceId", "bookId", "kind", "levelElementId", "number") NULLS NOT DISTINCT;

-- ═══════════════════════════════════════════════════════════════════
-- A document is never changed, and goes only with its book (whose row is already gone when the trigger looks). Keep the
-- function VOLATILE.

REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "GameDocument" FROM app_user;

CREATE OR REPLACE FUNCTION game_document_append_only() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM "Book" WHERE "id" = OLD."bookId") THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION 'GAME_DOCUMENT_APPEND_ONLY: % of % refused', TG_OP, TG_TABLE_NAME
        USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS game_document_no_update_delete ON "GameDocument";
CREATE TRIGGER game_document_no_update_delete
    BEFORE UPDATE OR DELETE ON "GameDocument"
    FOR EACH ROW EXECUTE FUNCTION game_document_append_only();
DROP TRIGGER IF EXISTS game_document_no_truncate ON "GameDocument";
CREATE TRIGGER game_document_no_truncate
    BEFORE TRUNCATE ON "GameDocument"
    FOR EACH STATEMENT EXECUTE FUNCTION game_document_append_only();

-- A link is unlinked, never deleted: its runs are the record of what was done in that folder.
REVOKE DELETE, TRUNCATE ON TABLE "GameProjectLink" FROM app_user;
REVOKE TRUNCATE ON TABLE "ToolConnection" FROM app_user;

-- ═══════════════════════════════════════════════════════════════════
-- Row-level security: the workspace, then the book (issue #111). A connection is the workspace's and names no book.

ALTER TABLE "ToolConnection" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ToolConnection" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "ToolConnection";
CREATE POLICY workspace_isolation ON "ToolConnection"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "ToolConnection";
CREATE POLICY superuser_bypass ON "ToolConnection"
    USING (current_setting('role') != 'app_user');

ALTER TABLE "GameProjectLink" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "GameProjectLink" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "GameProjectLink";
CREATE POLICY workspace_isolation ON "GameProjectLink"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "GameProjectLink";
CREATE POLICY superuser_bypass ON "GameProjectLink"
    USING (current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "GameProjectLink" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');

ALTER TABLE "GameDocument" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "GameDocument" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "GameDocument";
CREATE POLICY workspace_isolation ON "GameDocument"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "GameDocument";
CREATE POLICY superuser_bypass ON "GameDocument"
    USING (current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "GameDocument" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
