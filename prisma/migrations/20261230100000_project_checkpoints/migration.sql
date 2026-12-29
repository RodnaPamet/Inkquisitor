-- Phase 13.3, the second part (D78, docs/game/phases/13-tool-broker.md): the copy of a project from before a batch as the
-- database says it, what was put into the engine, and the folder an author chose for the copies.
--
-- What is true about a copy is beside it on the disk. A row mirrors it, so nothing here asks for more than a shape.
--
-- AgentToolCall."checkpointId" gets its foreign key (13.2 left it out). A call that changed something has to name its
-- copy (CHECK of 13.2), so the key can never be set to null: both rows go with their run, and it is asked at the commit.

ALTER TABLE "AgentToolCall" ADD COLUMN     "checkpointBytes" BIGINT,
ADD COLUMN     "checkpointFiles" INTEGER;

ALTER TABLE "GameProjectLink" ADD COLUMN     "checkpointRoot" TEXT;

CREATE TABLE "ProjectCheckpoint" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "projectLinkId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "storeRoot" TEXT,
    "manifestSha256" TEXT,
    "manifest" TEXT,
    "vcsKind" TEXT NOT NULL DEFAULT 'NONE',
    "vcsBase" TEXT,
    "files" INTEGER NOT NULL DEFAULT 0,
    "bytes" BIGINT NOT NULL DEFAULT 0,
    "state" TEXT NOT NULL DEFAULT 'WRITING',
    "why" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verifiedAt" TIMESTAMP(3),
    "rolledBackAt" TIMESTAMP(3),
    "rollbackState" TEXT,
    "rollback" TEXT,
    "rollbackById" TEXT,
    "rollbackAt" TIMESTAMP(3),

    CONSTRAINT "ProjectCheckpoint_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EngineReceipt" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "projectLinkId" TEXT NOT NULL,
    "toolCallId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "documentId" TEXT,
    "enginePath" TEXT NOT NULL,
    "settingsSha256" TEXT,
    "measured" JSONB,
    "verdict" TEXT NOT NULL,
    "stateSha256" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rolledBackAt" TIMESTAMP(3),

    CONSTRAINT "EngineReceipt_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ProjectCheckpoint_workspaceId_bookId_projectLinkId_createdA_idx" ON "ProjectCheckpoint"("workspaceId", "bookId", "projectLinkId", "createdAt");

CREATE INDEX "ProjectCheckpoint_workspaceId_bookId_runId_createdAt_idx" ON "ProjectCheckpoint"("workspaceId", "bookId", "runId", "createdAt");

CREATE INDEX "ProjectCheckpoint_rollbackById_idx" ON "ProjectCheckpoint"("rollbackById");

CREATE UNIQUE INDEX "ProjectCheckpoint_workspaceId_id_key" ON "ProjectCheckpoint"("workspaceId", "id");

CREATE UNIQUE INDEX "ProjectCheckpoint_workspaceId_bookId_id_key" ON "ProjectCheckpoint"("workspaceId", "bookId", "id");

CREATE INDEX "EngineReceipt_workspaceId_bookId_projectLinkId_createdAt_idx" ON "EngineReceipt"("workspaceId", "bookId", "projectLinkId", "createdAt");

CREATE INDEX "EngineReceipt_workspaceId_bookId_toolCallId_idx" ON "EngineReceipt"("workspaceId", "bookId", "toolCallId");

CREATE INDEX "EngineReceipt_workspaceId_bookId_documentId_idx" ON "EngineReceipt"("workspaceId", "bookId", "documentId");

CREATE UNIQUE INDEX "EngineReceipt_workspaceId_id_key" ON "EngineReceipt"("workspaceId", "id");

CREATE INDEX "AgentToolCall_workspaceId_bookId_checkpointId_idx" ON "AgentToolCall"("workspaceId", "bookId", "checkpointId");

ALTER TABLE "AgentToolCall" ADD CONSTRAINT "AgentToolCall_workspaceId_bookId_checkpointId_fkey" FOREIGN KEY ("workspaceId", "bookId", "checkpointId") REFERENCES "ProjectCheckpoint"("workspaceId", "bookId", "id") ON DELETE NO ACTION ON UPDATE CASCADE DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE "ProjectCheckpoint" ADD CONSTRAINT "ProjectCheckpoint_workspaceId_bookId_projectLinkId_fkey" FOREIGN KEY ("workspaceId", "bookId", "projectLinkId") REFERENCES "GameProjectLink"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProjectCheckpoint" ADD CONSTRAINT "ProjectCheckpoint_workspaceId_bookId_runId_fkey" FOREIGN KEY ("workspaceId", "bookId", "runId") REFERENCES "AgentRun"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProjectCheckpoint" ADD CONSTRAINT "ProjectCheckpoint_rollbackById_fkey" FOREIGN KEY ("rollbackById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "EngineReceipt" ADD CONSTRAINT "EngineReceipt_workspaceId_bookId_projectLinkId_fkey" FOREIGN KEY ("workspaceId", "bookId", "projectLinkId") REFERENCES "GameProjectLink"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EngineReceipt" ADD CONSTRAINT "EngineReceipt_workspaceId_bookId_toolCallId_fkey" FOREIGN KEY ("workspaceId", "bookId", "toolCallId") REFERENCES "AgentToolCall"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EngineReceipt" ADD CONSTRAINT "EngineReceipt_workspaceId_bookId_documentId_fkey" FOREIGN KEY ("workspaceId", "bookId", "documentId") REFERENCES "GameDocument"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---- Shapes ------------------------------------------------------

ALTER TABLE "AgentToolCall" ADD CONSTRAINT "AgentToolCall_checkpoint_size" CHECK (("checkpointFiles" IS NULL) = ("checkpointBytes" IS NULL) AND ("checkpointFiles" IS NULL OR ("checkpointFiles" >= 0 AND "checkpointBytes" >= 0)));

ALTER TABLE "ProjectCheckpoint" ADD CONSTRAINT "ProjectCheckpoint_kind_known" CHECK ("kind" IN ('BATCH', 'UNDO'));
ALTER TABLE "ProjectCheckpoint" ADD CONSTRAINT "ProjectCheckpoint_vcs_known" CHECK ("vcsKind" IN ('NONE', 'GIT', 'PERFORCE', 'OTHER'));
ALTER TABLE "ProjectCheckpoint" ADD CONSTRAINT "ProjectCheckpoint_state_known" CHECK ("state" IN ('WRITING', 'READY', 'INCOMPLETE', 'ROLLED_BACK', 'PRUNED'));
ALTER TABLE "ProjectCheckpoint" ADD CONSTRAINT "ProjectCheckpoint_ready_is_verified" CHECK ("state" NOT IN ('READY', 'ROLLED_BACK') OR ("verifiedAt" IS NOT NULL AND "manifestSha256" IS NOT NULL));
ALTER TABLE "ProjectCheckpoint" ADD CONSTRAINT "ProjectCheckpoint_rolled_back_when" CHECK ("state" <> 'ROLLED_BACK' OR "rolledBackAt" IS NOT NULL);
ALTER TABLE "ProjectCheckpoint" ADD CONSTRAINT "ProjectCheckpoint_incomplete_says_why" CHECK (("state" = 'INCOMPLETE') = ("why" IS NOT NULL));
-- What is pruned keeps no path of the project.
ALTER TABLE "ProjectCheckpoint" ADD CONSTRAINT "ProjectCheckpoint_pruned_is_empty" CHECK ("state" <> 'PRUNED' OR ("manifest" IS NULL AND "rollback" IS NULL AND "rollbackState" IS NULL));
ALTER TABLE "ProjectCheckpoint" ADD CONSTRAINT "ProjectCheckpoint_rollback_known" CHECK ("rollbackState" IN ('ASKED', 'SHOWN', 'APPROVED', 'RUNNING', 'UNFINISHED', 'REFUSED', 'DONE'));
ALTER TABLE "ProjectCheckpoint" ADD CONSTRAINT "ProjectCheckpoint_rollback_when" CHECK (("rollbackState" IS NULL) = ("rollbackAt" IS NULL));
ALTER TABLE "ProjectCheckpoint" ADD CONSTRAINT "ProjectCheckpoint_shapes" CHECK ("id" ~ '^[A-Za-z0-9_-]{8,64}$' AND "files" >= 0 AND "bytes" >= 0
    AND ("manifestSha256" IS NULL OR "manifestSha256" ~ '^[0-9a-f]{64}$') AND ("vcsBase" IS NULL OR "vcsBase" ~ '^[A-Za-z0-9_./@-]{1,200}$')
    AND ("why" IS NULL OR "why" ~ '^[A-Z][A-Z0-9_]{1,63}$'));

ALTER TABLE "EngineReceipt" ADD CONSTRAINT "EngineReceipt_subject_id" CHECK ("subject" IN ('SPEC', 'LAYOUT') AND "documentId" IS NOT NULL);
ALTER TABLE "EngineReceipt" ADD CONSTRAINT "EngineReceipt_verdict_known" CHECK ("verdict" IN ('MATCHED', 'MISMATCHED', 'NOT_ASSESSED'));
ALTER TABLE "EngineReceipt" ADD CONSTRAINT "EngineReceipt_shapes" CHECK ("stateSha256" ~ '^[0-9a-f]{64}$' AND ("settingsSha256" IS NULL OR "settingsSha256" ~ '^[0-9a-f]{64}$')
    AND ("measured" IS NULL OR jsonb_typeof("measured") = 'object'));

-- One rollback at a time on a project, and none is begun while one is cut off.
CREATE UNIQUE INDEX "ProjectCheckpoint_one_rollback_a_project" ON "ProjectCheckpoint"("projectLinkId") WHERE "rollbackState" IN ('APPROVED', 'RUNNING', 'UNFINISHED');

-- ---- What may change ----------------------------------------------

REVOKE DELETE, TRUNCATE ON TABLE "ProjectCheckpoint" FROM app_user;
REVOKE DELETE, TRUNCATE ON TABLE "EngineReceipt" FROM app_user;

-- The size the author said yes to is part of the plan.
CREATE OR REPLACE FUNCTION agent_tool_call_plan_fixed() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF NEW."runId" IS DISTINCT FROM OLD."runId" OR NEW."bookId" IS DISTINCT FROM OLD."bookId" OR NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId"
       OR NEW."position" IS DISTINCT FROM OLD."position" OR NEW."commandId" IS DISTINCT FROM OLD."commandId" OR NEW."commandVersion" IS DISTINCT FROM OLD."commandVersion"
       OR NEW."effects" IS DISTINCT FROM OLD."effects" OR NEW."argsSha256" IS DISTINCT FROM OLD."argsSha256" OR NEW."stateSha256" IS DISTINCT FROM OLD."stateSha256"
       OR NEW."checkpointFiles" IS DISTINCT FROM OLD."checkpointFiles" OR NEW."checkpointBytes" IS DISTINCT FROM OLD."checkpointBytes" THEN
        RAISE EXCEPTION 'AGENT_TOOL_CALL_PLAN_FIXED' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END;
$$;

-- A copy is of one project, of one run and of one kind, and one that is given up or pruned never comes back.
CREATE OR REPLACE FUNCTION project_checkpoint_fixed() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF NEW."id" IS DISTINCT FROM OLD."id" OR NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId" OR NEW."bookId" IS DISTINCT FROM OLD."bookId"
       OR NEW."projectLinkId" IS DISTINCT FROM OLD."projectLinkId" OR NEW."runId" IS DISTINCT FROM OLD."runId" OR NEW."kind" IS DISTINCT FROM OLD."kind"
       OR (OLD."state" IN ('INCOMPLETE', 'PRUNED') AND NEW."state" IS DISTINCT FROM OLD."state") THEN
        RAISE EXCEPTION 'PROJECT_CHECKPOINT_FIXED' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS project_checkpoint_fixed ON "ProjectCheckpoint";
CREATE TRIGGER project_checkpoint_fixed
    BEFORE UPDATE ON "ProjectCheckpoint"
    FOR EACH ROW EXECUTE FUNCTION project_checkpoint_fixed();

-- A receipt is written once. It may be marked rolled back, once; it goes only with its book or its call.
CREATE OR REPLACE FUNCTION engine_receipt_append_only() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND OLD."rolledBackAt" IS NULL AND NEW."rolledBackAt" IS NOT NULL
       AND (to_jsonb(NEW) - 'rolledBackAt') = (to_jsonb(OLD) - 'rolledBackAt') THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'DELETE' AND (NOT EXISTS (SELECT 1 FROM "Book" WHERE "id" = OLD."bookId") OR NOT EXISTS (SELECT 1 FROM "AgentToolCall" WHERE "id" = OLD."toolCallId")) THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION 'ENGINE_RECEIPT_APPEND_ONLY: % of % refused', TG_OP, TG_TABLE_NAME
        USING ERRCODE = 'P0001';
END;
$$;
DROP TRIGGER IF EXISTS engine_receipt_no_update_delete ON "EngineReceipt";
CREATE TRIGGER engine_receipt_no_update_delete
    BEFORE UPDATE OR DELETE ON "EngineReceipt"
    FOR EACH ROW EXECUTE FUNCTION engine_receipt_append_only();
DROP TRIGGER IF EXISTS engine_receipt_no_truncate ON "EngineReceipt";
CREATE TRIGGER engine_receipt_no_truncate
    BEFORE TRUNCATE ON "EngineReceipt"
    FOR EACH STATEMENT EXECUTE FUNCTION engine_receipt_append_only();

-- ---- Row-level security --------------------------------------------

ALTER TABLE "ProjectCheckpoint" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProjectCheckpoint" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "ProjectCheckpoint";
CREATE POLICY workspace_isolation ON "ProjectCheckpoint"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "ProjectCheckpoint";
CREATE POLICY superuser_bypass ON "ProjectCheckpoint"
    USING (current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ProjectCheckpoint" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');

ALTER TABLE "EngineReceipt" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EngineReceipt" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "EngineReceipt";
CREATE POLICY workspace_isolation ON "EngineReceipt"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "EngineReceipt";
CREATE POLICY superuser_bypass ON "EngineReceipt"
    USING (current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "EngineReceipt" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
