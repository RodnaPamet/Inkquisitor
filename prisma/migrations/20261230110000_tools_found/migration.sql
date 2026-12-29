-- Phase 13.4 (D77, D79): the tools found on this computer. How a program was found, whether its maker's signature was
-- checked, whether the author chose it themselves, and when its add-on last answered; a state for a program that is not
-- where it was; and one row a workspace that says when somebody last looked, and what could not be read. Codes, dates
-- and yes or no alone: the program's path stays in its encrypted column. Forward only: the release before reads none of it.

ALTER TABLE "ToolConnection"
    ADD COLUMN "foundBy" TEXT,
    ADD COLUMN "publisherChecked" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "chosenByAuthor" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "lastAnswerAt" TIMESTAMP(3);

-- Until now only a tool that answered had a row with a list, and `lastSeenAt` was when it did.
UPDATE "ToolConnection" SET "lastAnswerAt" = "lastSeenAt" WHERE "toolListSha256" IS NOT NULL;

ALTER TABLE "ToolConnection" ADD CONSTRAINT "ToolConnection_found_by_known" CHECK ("foundBy" IN ('AUTHOR', 'VENDOR', 'FILE', 'REGISTRY', 'FOLDER', 'PATH'));
-- NOT_FOUND: it was there, and is not now. OFF stays the author's own.
ALTER TABLE "ToolConnection" DROP CONSTRAINT "ToolConnection_state_known";
ALTER TABLE "ToolConnection" ADD CONSTRAINT "ToolConnection_state_known" CHECK ("state" IN ('FOUND', 'READY', 'NEEDS_REVIEW', 'UNSUPPORTED', 'NOT_FOUND', 'OFF'));

-- CreateTable
CREATE TABLE "ToolLook" (
    "workspaceId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "askedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),
    "notes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "ToolLook_pkey" PRIMARY KEY ("workspaceId")
);

-- AddForeignKey
ALTER TABLE "ToolLook" ADD CONSTRAINT "ToolLook_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ToolLook" ADD CONSTRAINT "ToolLook_status_known" CHECK ("status" IN ('QUEUED', 'RUNNING', 'DONE', 'FAILED'));
ALTER TABLE "ToolLook" ADD CONSTRAINT "ToolLook_done_is_finished" CHECK ("status" <> 'DONE' OR "finishedAt" IS NOT NULL);
-- Codes, and few: nothing a tool or a file said.
ALTER TABLE "ToolLook" ADD CONSTRAINT "ToolLook_notes_are_codes" CHECK (cardinality("notes") <= 40 AND array_position("notes", NULL) IS NULL AND array_to_string("notes", ' ') ~ '^[A-Z0-9_ ]*$');

REVOKE DELETE, TRUNCATE ON TABLE "ToolLook" FROM app_user;

-- Row-level security: the workspace's, as a connection is. It names no book.
ALTER TABLE "ToolLook" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ToolLook" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "ToolLook";
CREATE POLICY workspace_isolation ON "ToolLook"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "ToolLook";
CREATE POLICY superuser_bypass ON "ToolLook"
    USING (current_setting('role') != 'app_user');
