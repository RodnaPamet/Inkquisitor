-- #43 item 1 (owner decision 2026-12-18): a question's dedupe key is keyed per workspace.
--
-- `dedupeKeyId` names the key a row's `dedupeKey` was written under (`questionDedupeKeyId`). NULL is the
-- deployment-wide key of before: every existing row, which the `question-dedupe-rekey` job re-keys, workspace by
-- workspace, comparing each row's id with its workspace's current one. Nothing is backfilled here: the key derives
-- from the deployment's master key, which SQL does not hold.

ALTER TABLE "Question" ADD COLUMN "dedupeKeyId" TEXT;
ALTER TABLE "EditorQuestion" ADD COLUMN "dedupeKeyId" TEXT;

-- A key id is 16 lowercase hex characters, or NULL.
ALTER TABLE "Question" ADD CONSTRAINT "Question_dedupe_key_id_shape" CHECK ("dedupeKeyId" IS NULL OR "dedupeKeyId" ~ '^[0-9a-f]{16}$');
ALTER TABLE "EditorQuestion" ADD CONSTRAINT "EditorQuestion_dedupe_key_id_shape" CHECK ("dedupeKeyId" IS NULL OR "dedupeKeyId" ~ '^[0-9a-f]{16}$');

CREATE INDEX "Question_workspaceId_dedupeKeyId_idx" ON "Question"("workspaceId", "dedupeKeyId");
CREATE INDEX "EditorQuestion_workspaceId_dedupeKeyId_idx" ON "EditorQuestion"("workspaceId", "dedupeKeyId");
