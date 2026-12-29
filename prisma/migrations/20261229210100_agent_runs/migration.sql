-- Phase 13.2 (D77): one run on one linked project, its calls, and the author's decisions on them. What the author asked,
-- the arguments, the plans and the answers are encrypted by the application.
--
-- THE ORDER A CALL GOES THROUGH is held here as well as in the usecases: a change is INTENDED, and committed, before the
-- tool is asked for it; it is EXECUTED only with a read-back's verdict; it needs a checkpoint when it can lose work; and
-- an approval is used once, before it lapses.

-- CreateTable
CREATE TABLE "AgentRun" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "projectLinkId" TEXT NOT NULL,
    "specDocumentId" TEXT,
    "goal" TEXT,
    "catalogueVersion" INTEGER NOT NULL,
    "loopVersion" TEXT,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "stopReason" TEXT,
    "maxMicroUsd" BIGINT NOT NULL DEFAULT 0,
    "costMicroUsd" BIGINT NOT NULL DEFAULT 0,
    "maxCalls" INTEGER NOT NULL,
    "maxMinutes" INTEGER NOT NULL,
    "failuresInRow" INTEGER NOT NULL DEFAULT 0,
    "requestedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "heartbeatAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "AgentRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentStep" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "aiCallId" TEXT,
    "request" TEXT NOT NULL,
    "answer" TEXT,
    "stopReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentToolCall" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "stepId" TEXT,
    "position" INTEGER NOT NULL,
    "commandId" TEXT NOT NULL,
    "commandVersion" INTEGER NOT NULL,
    "effects" TEXT[],
    "args" TEXT NOT NULL,
    "argsSha256" TEXT NOT NULL,
    "dryRun" TEXT,
    "stateSha256" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PROPOSED',
    "errorCode" TEXT,
    "verdict" TEXT,
    "result" TEXT,
    "checkpointId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "intendedAt" TIMESTAMP(3),
    "settledAt" TIMESTAMP(3),

    CONSTRAINT "AgentToolCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ToolApproval" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "toolCallId" TEXT,
    "scope" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "commandSha256" TEXT,
    "stateSha256" TEXT,
    "effects" TEXT[],
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "usedAt" TIMESTAMP(3),

    CONSTRAINT "ToolApproval_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AgentRun_workspaceId_bookId_createdAt_idx" ON "AgentRun"("workspaceId", "bookId", "createdAt");

-- CreateIndex
CREATE INDEX "AgentRun_workspaceId_bookId_projectLinkId_createdAt_idx" ON "AgentRun"("workspaceId", "bookId", "projectLinkId", "createdAt");

-- CreateIndex
CREATE INDEX "AgentRun_workspaceId_bookId_specDocumentId_idx" ON "AgentRun"("workspaceId", "bookId", "specDocumentId");

-- CreateIndex
CREATE INDEX "AgentRun_requestedById_idx" ON "AgentRun"("requestedById");

-- CreateIndex
CREATE UNIQUE INDEX "AgentRun_workspaceId_id_key" ON "AgentRun"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AgentRun_workspaceId_bookId_id_key" ON "AgentRun"("workspaceId", "bookId", "id");

-- CreateIndex
CREATE INDEX "AgentStep_workspaceId_bookId_runId_idx" ON "AgentStep"("workspaceId", "bookId", "runId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentStep_workspaceId_id_key" ON "AgentStep"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AgentStep_workspaceId_bookId_id_key" ON "AgentStep"("workspaceId", "bookId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AgentStep_runId_position_key" ON "AgentStep"("runId", "position");

-- CreateIndex
CREATE INDEX "AgentToolCall_workspaceId_bookId_runId_idx" ON "AgentToolCall"("workspaceId", "bookId", "runId");

-- CreateIndex
CREATE INDEX "AgentToolCall_workspaceId_bookId_stepId_idx" ON "AgentToolCall"("workspaceId", "bookId", "stepId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentToolCall_workspaceId_id_key" ON "AgentToolCall"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AgentToolCall_workspaceId_bookId_id_key" ON "AgentToolCall"("workspaceId", "bookId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AgentToolCall_runId_position_key" ON "AgentToolCall"("runId", "position");

-- CreateIndex
CREATE INDEX "ToolApproval_workspaceId_bookId_runId_idx" ON "ToolApproval"("workspaceId", "bookId", "runId");

-- CreateIndex
CREATE INDEX "ToolApproval_workspaceId_bookId_toolCallId_idx" ON "ToolApproval"("workspaceId", "bookId", "toolCallId");

-- CreateIndex
CREATE INDEX "ToolApproval_decidedById_idx" ON "ToolApproval"("decidedById");

-- CreateIndex
CREATE UNIQUE INDEX "ToolApproval_workspaceId_id_key" ON "ToolApproval"("workspaceId", "id");

-- AddForeignKey
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_workspaceId_bookId_fkey" FOREIGN KEY ("workspaceId", "bookId") REFERENCES "Book"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_workspaceId_bookId_projectLinkId_fkey" FOREIGN KEY ("workspaceId", "bookId", "projectLinkId") REFERENCES "GameProjectLink"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_workspaceId_bookId_specDocumentId_fkey" FOREIGN KEY ("workspaceId", "bookId", "specDocumentId") REFERENCES "GameDocument"("workspaceId", "bookId", "id") ON DELETE SET NULL ("specDocumentId") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentStep" ADD CONSTRAINT "AgentStep_workspaceId_bookId_runId_fkey" FOREIGN KEY ("workspaceId", "bookId", "runId") REFERENCES "AgentRun"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentToolCall" ADD CONSTRAINT "AgentToolCall_workspaceId_bookId_runId_fkey" FOREIGN KEY ("workspaceId", "bookId", "runId") REFERENCES "AgentRun"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentToolCall" ADD CONSTRAINT "AgentToolCall_workspaceId_bookId_stepId_fkey" FOREIGN KEY ("workspaceId", "bookId", "stepId") REFERENCES "AgentStep"("workspaceId", "bookId", "id") ON DELETE SET NULL ("stepId") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ToolApproval" ADD CONSTRAINT "ToolApproval_workspaceId_bookId_runId_fkey" FOREIGN KEY ("workspaceId", "bookId", "runId") REFERENCES "AgentRun"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ToolApproval" ADD CONSTRAINT "ToolApproval_workspaceId_bookId_toolCallId_fkey" FOREIGN KEY ("workspaceId", "bookId", "toolCallId") REFERENCES "AgentToolCall"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ToolApproval" ADD CONSTRAINT "ToolApproval_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ═══════════════════════════════════════════════════════════════════
-- What the columns may hold.

ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_status_known" CHECK ("status" IN ('QUEUED', 'RUNNING', 'WAITING_APPROVAL', 'WAITING_TOOL', 'STOPPED', 'DONE', 'FAILED'));
-- A reason exactly when it stopped or failed. A code: `RUN_STOP_REASONS`, which later subphases add to.
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_stop_reason" CHECK (("status" IN ('STOPPED', 'FAILED')) = ("stopReason" IS NOT NULL) AND ("stopReason" IS NULL OR "stopReason" ~ '^[A-Z][A-Z0-9_]{1,63}$'));
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_finished" CHECK (("status" IN ('STOPPED', 'DONE', 'FAILED')) = ("finishedAt" IS NOT NULL));
-- A claim names the worker that may go on.
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_running_is_claimed" CHECK ("status" NOT IN ('RUNNING', 'WAITING_TOOL') OR "startedAt" IS NOT NULL);
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_numbers" CHECK ("maxMicroUsd" >= 0 AND "costMicroUsd" >= 0 AND "maxCalls" >= 1 AND "maxMinutes" >= 1 AND "failuresInRow" >= 0 AND "catalogueVersion" >= 1);

ALTER TABLE "AgentStep" ADD CONSTRAINT "AgentStep_position_positive" CHECK ("position" >= 1);
ALTER TABLE "AgentStep" ADD CONSTRAINT "AgentStep_codes" CHECK (("stopReason" IS NULL OR "stopReason" ~ '^[A-Za-z][A-Za-z0-9_]{1,63}$') AND ("aiCallId" IS NULL OR "aiCallId" ~ '^[A-Za-z0-9_-]{1,64}$'));

ALTER TABLE "AgentToolCall" ADD CONSTRAINT "AgentToolCall_status_known" CHECK ("status" IN ('PROPOSED', 'APPROVED', 'REFUSED', 'INTENDED', 'EXECUTED', 'PARTIAL', 'FAILED', 'UNKNOWN'));
-- IS NOT NULL first: a CHECK that comes to NULL passes, and every rule below reads this column.
ALTER TABLE "AgentToolCall" ADD CONSTRAINT "AgentToolCall_effects_known" CHECK ("effects" IS NOT NULL AND cardinality("effects") >= 1 AND "effects" <@ ARRAY['READ', 'WRITE_SCENE', 'WRITE_FILE', 'BUILD', 'NETWORK', 'DESTROY', 'EXEC_CODE', 'PUBLISH']::text[]);
ALTER TABLE "AgentToolCall" ADD CONSTRAINT "AgentToolCall_verdict_known" CHECK ("verdict" IS NULL OR "verdict" IN ('MATCHED', 'MISMATCHED', 'NOT_ASSESSED'));
ALTER TABLE "AgentToolCall" ADD CONSTRAINT "AgentToolCall_shapes" CHECK ("position" >= 1 AND "commandVersion" >= 1 AND "commandId" ~ '^[a-z][A-Za-z0-9_]*([.][A-Za-z0-9_]+)*$' AND length("commandId") <= 100
    AND "argsSha256" ~ '^[0-9a-f]{64}$' AND ("stateSha256" IS NULL OR "stateSha256" ~ '^[0-9a-f]{64}$')
    AND ("errorCode" IS NULL OR "errorCode" ~ '^[A-Z][A-Z0-9_]{1,63}$') AND ("checkpointId" IS NULL OR "checkpointId" ~ '^[A-Za-z0-9_-]{8,64}$'));
-- For a call that is not exactly READ. Intended, and committed, before the tool is asked: `intendedAt` from INTENDED on,
-- and never before.
ALTER TABLE "AgentToolCall" ADD CONSTRAINT "AgentToolCall_change_was_intended" CHECK ("effects" = ARRAY['READ']::text[]
    OR ("status" IN ('INTENDED', 'EXECUTED', 'PARTIAL', 'FAILED', 'UNKNOWN')) = ("intendedAt" IS NOT NULL));
-- Done is what was read back. A tool that says "done" is not enough.
ALTER TABLE "AgentToolCall" ADD CONSTRAINT "AgentToolCall_change_has_verdict" CHECK ("effects" = ARRAY['READ']::text[] OR "status" <> 'EXECUTED' OR "verdict" IS NOT NULL);
-- A change to a scene or a file, and anything that takes away, stands on a checkpoint.
ALTER TABLE "AgentToolCall" ADD CONSTRAINT "AgentToolCall_change_has_checkpoint" CHECK (NOT ("effects" && ARRAY['WRITE_SCENE', 'WRITE_FILE', 'DESTROY']::text[])
    OR "status" IN ('PROPOSED', 'APPROVED', 'REFUSED') OR "checkpointId" IS NOT NULL);
-- A plan of a change names the state it was made against. It may be missing only where the plan itself was refused.
ALTER TABLE "AgentToolCall" ADD CONSTRAINT "AgentToolCall_change_has_state" CHECK ("effects" = ARRAY['READ']::text[] OR "status" = 'REFUSED' OR ("stateSha256" IS NOT NULL AND "dryRun" IS NOT NULL));
-- Settled when it is known what became of it. An UNKNOWN call is settled only when the author, or a read-back, says so.
ALTER TABLE "AgentToolCall" ADD CONSTRAINT "AgentToolCall_settled" CHECK ("status" = 'UNKNOWN' OR ("status" IN ('REFUSED', 'EXECUTED', 'PARTIAL', 'FAILED')) = ("settledAt" IS NOT NULL));

ALTER TABLE "ToolApproval" ADD CONSTRAINT "ToolApproval_scope_known" CHECK ("scope" IN ('CALL', 'RUN'));
ALTER TABLE "ToolApproval" ADD CONSTRAINT "ToolApproval_decision_known" CHECK ("decision" IN ('APPROVED', 'REFUSED'));
ALTER TABLE "ToolApproval" ADD CONSTRAINT "ToolApproval_effects_known" CHECK ("effects" IS NOT NULL AND cardinality("effects") >= 1 AND "effects" <@ ARRAY['READ', 'WRITE_SCENE', 'WRITE_FILE', 'BUILD', 'NETWORK', 'DESTROY', 'EXEC_CODE', 'PUBLISH']::text[]);
ALTER TABLE "ToolApproval" ADD CONSTRAINT "ToolApproval_hash_shapes" CHECK (("commandSha256" IS NULL OR "commandSha256" ~ '^[0-9a-f]{64}$') AND ("stateSha256" IS NULL OR "stateSha256" ~ '^[0-9a-f]{64}$'));
-- CALL names its call, what was shown and when it lapses. RUN allows BUILD and nothing else, holds no hash, is never
-- "used", and ends with its run. `decidedById` is cleared with the account, so nothing here asks for it.
ALTER TABLE "ToolApproval" ADD CONSTRAINT "ToolApproval_scope_columns" CHECK (
    ("scope" = 'CALL' AND "toolCallId" IS NOT NULL AND "commandSha256" IS NOT NULL AND "stateSha256" IS NOT NULL AND ("decision" = 'REFUSED' OR "expiresAt" IS NOT NULL))
    OR ("scope" = 'RUN' AND "decision" = 'APPROVED' AND "toolCallId" IS NULL AND "commandSha256" IS NULL AND "stateSha256" IS NULL AND "expiresAt" IS NULL AND "usedAt" IS NULL AND "effects" = ARRAY['BUILD']::text[]));
ALTER TABLE "ToolApproval" ADD CONSTRAINT "ToolApproval_used_in_time" CHECK ("usedAt" IS NULL OR ("decision" = 'APPROVED' AND "usedAt" >= "decidedAt" AND "usedAt" < "expiresAt"));

-- One live run a project. (Partial, as those below: never add a @@unique for them.)
CREATE UNIQUE INDEX "AgentRun_one_live_a_project" ON "AgentRun"("projectLinkId") WHERE "status" IN ('QUEUED', 'RUNNING', 'WAITING_APPROVAL', 'WAITING_TOOL');
-- The calls nobody has accounted for: asked of a project before every change, and there is one at most a run.
CREATE INDEX "AgentToolCall_unsettled" ON "AgentToolCall"("runId") WHERE "status" = 'INTENDED' OR ("status" = 'UNKNOWN' AND "settledAt" IS NULL);
-- One decision a call, ever: a plan offered again is another call.
CREATE UNIQUE INDEX "ToolApproval_one_a_call" ON "ToolApproval"("toolCallId") WHERE "toolCallId" IS NOT NULL;
-- And BUILD is allowed for a run once.
CREATE UNIQUE INDEX "ToolApproval_one_a_run" ON "ToolApproval"("runId") WHERE "scope" = 'RUN';

-- ═══════════════════════════════════════════════════════════════════
-- What never changes. Keep the functions VOLATILE.

REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "AgentStep" FROM app_user;
REVOKE DELETE, TRUNCATE ON TABLE "AgentRun" FROM app_user;
REVOKE DELETE, TRUNCATE ON TABLE "AgentToolCall" FROM app_user;
REVOKE DELETE, TRUNCATE ON TABLE "ToolApproval" FROM app_user;

-- A step is written once, and goes only with its run (whose row is already gone when the trigger looks).
CREATE OR REPLACE FUNCTION agent_step_append_only() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM "AgentRun" WHERE "id" = OLD."runId") THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION 'AGENT_STEP_APPEND_ONLY: % of % refused', TG_OP, TG_TABLE_NAME
        USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS agent_step_no_update_delete ON "AgentStep";
CREATE TRIGGER agent_step_no_update_delete
    BEFORE UPDATE OR DELETE ON "AgentStep"
    FOR EACH ROW EXECUTE FUNCTION agent_step_append_only();
DROP TRIGGER IF EXISTS agent_step_no_truncate ON "AgentStep";
CREATE TRIGGER agent_step_no_truncate
    BEFORE TRUNCATE ON "AgentStep"
    FOR EACH STATEMENT EXECUTE FUNCTION agent_step_append_only();

-- What a call was planned to do is fixed: an approval is an approval of exactly that. (The arguments and the plan are
-- encrypted, and a key may be replaced, so their columns are left out: `argsSha256` holds the arguments.)
CREATE OR REPLACE FUNCTION agent_tool_call_plan_fixed() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF NEW."runId" IS DISTINCT FROM OLD."runId" OR NEW."bookId" IS DISTINCT FROM OLD."bookId" OR NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId"
       OR NEW."position" IS DISTINCT FROM OLD."position" OR NEW."commandId" IS DISTINCT FROM OLD."commandId" OR NEW."commandVersion" IS DISTINCT FROM OLD."commandVersion"
       OR NEW."effects" IS DISTINCT FROM OLD."effects" OR NEW."argsSha256" IS DISTINCT FROM OLD."argsSha256" OR NEW."stateSha256" IS DISTINCT FROM OLD."stateSha256" THEN
        RAISE EXCEPTION 'AGENT_TOOL_CALL_PLAN_FIXED' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS agent_tool_call_plan_fixed ON "AgentToolCall";
CREATE TRIGGER agent_tool_call_plan_fixed
    BEFORE UPDATE ON "AgentToolCall"
    FOR EACH ROW EXECUTE FUNCTION agent_tool_call_plan_fixed();

-- An approval changes once: its use, from nothing, before it lapses by the DATABASE's clock. Its decider is cleared when
-- that account is deleted. Nothing else, from any role.
CREATE OR REPLACE FUNCTION tool_approval_used_once() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF OLD."usedAt" IS NULL AND NEW."usedAt" IS NOT NULL
       AND (to_jsonb(NEW) - 'usedAt') = (to_jsonb(OLD) - 'usedAt')
       AND OLD."decision" = 'APPROVED' AND OLD."scope" = 'CALL'
       AND (now() AT TIME ZONE 'UTC') < OLD."expiresAt" THEN
        RETURN NEW;
    END IF;
    IF OLD."decidedById" IS NOT NULL AND NEW."decidedById" IS NULL
       AND (to_jsonb(NEW) - 'decidedById') = (to_jsonb(OLD) - 'decidedById')
       AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = OLD."decidedById") THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'TOOL_APPROVAL_USED_ONCE' USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS tool_approval_used_once ON "ToolApproval";
CREATE TRIGGER tool_approval_used_once
    BEFORE UPDATE ON "ToolApproval"
    FOR EACH ROW EXECUTE FUNCTION tool_approval_used_once();

-- ═══════════════════════════════════════════════════════════════════
-- Row-level security: the workspace, then the book (issue #111).

ALTER TABLE "AgentRun" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AgentRun" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "AgentRun";
CREATE POLICY workspace_isolation ON "AgentRun"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "AgentRun";
CREATE POLICY superuser_bypass ON "AgentRun"
    USING (current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "AgentRun" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');

ALTER TABLE "AgentStep" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AgentStep" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "AgentStep";
CREATE POLICY workspace_isolation ON "AgentStep"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "AgentStep";
CREATE POLICY superuser_bypass ON "AgentStep"
    USING (current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "AgentStep" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');

ALTER TABLE "AgentToolCall" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AgentToolCall" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "AgentToolCall";
CREATE POLICY workspace_isolation ON "AgentToolCall"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "AgentToolCall";
CREATE POLICY superuser_bypass ON "AgentToolCall"
    USING (current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "AgentToolCall" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');

ALTER TABLE "ToolApproval" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ToolApproval" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "ToolApproval";
CREATE POLICY workspace_isolation ON "ToolApproval"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "ToolApproval";
CREATE POLICY superuser_bypass ON "ToolApproval"
    USING (current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ToolApproval" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
