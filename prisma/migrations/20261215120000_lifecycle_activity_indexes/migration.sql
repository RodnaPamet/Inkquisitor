-- Phase 7.2 review (owner decision 2026-12-10, D44): THE REMINDER'S IDLE CLOCK COUNTS ANY SAVE.
--
-- A member's last activity is the newest of their answers, bible entry and relation versions, scene, scene-note and
-- scene-card versions, map saves, material answers and material versions. The hourly dispatcher asks it for every
-- opted-in member, and the weekly note counts a week of three of them, so each is an index probe by (workspace,
-- author, time) rather than a scan of everything the author ever wrote. Indexes only; no row changes.

-- CreateIndex
CREATE INDEX "Answer_workspaceId_answeredById_createdAt_idx" ON "Answer"("workspaceId", "answeredById", "createdAt");

-- CreateIndex
CREATE INDEX "BibleEntryVersion_workspaceId_authorId_createdAt_idx" ON "BibleEntryVersion"("workspaceId", "authorId", "createdAt");

-- CreateIndex
CREATE INDEX "BibleRelationVersion_workspaceId_authorId_createdAt_idx" ON "BibleRelationVersion"("workspaceId", "authorId", "createdAt");

-- CreateIndex
CREATE INDEX "MapSnapshot_workspaceId_createdById_createdAt_idx" ON "MapSnapshot"("workspaceId", "createdById", "createdAt");

-- CreateIndex
CREATE INDEX "SceneVersion_workspaceId_authorId_createdAt_idx" ON "SceneVersion"("workspaceId", "authorId", "createdAt");

-- CreateIndex
CREATE INDEX "SceneNoteVersion_workspaceId_authorId_createdAt_idx" ON "SceneNoteVersion"("workspaceId", "authorId", "createdAt");

-- CreateIndex
CREATE INDEX "SceneCardVersion_workspaceId_authorId_createdAt_idx" ON "SceneCardVersion"("workspaceId", "authorId", "createdAt");

-- CreateIndex
CREATE INDEX "MaterialAnswer_workspaceId_createdById_createdAt_idx" ON "MaterialAnswer"("workspaceId", "createdById", "createdAt");

-- CreateIndex
CREATE INDEX "MaterialVersion_workspaceId_createdById_createdAt_idx" ON "MaterialVersion"("workspaceId", "createdById", "createdAt");
