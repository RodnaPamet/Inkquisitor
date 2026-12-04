-- Phase 6.2 (D39), owner decision 2026-12-04: a recorded export version is kept a year from its creation, and the
-- daily `export-retention` job deletes an older one that no unexpired export names. Its two reads: discovery across
-- workspaces by age (under the job's closed bypass), then one workspace's due versions, oldest first.

-- CreateIndex
CREATE INDEX "ExportSnapshot_createdAt_idx" ON "ExportSnapshot"("createdAt");

-- CreateIndex
CREATE INDEX "ExportSnapshot_workspaceId_createdAt_idx" ON "ExportSnapshot"("workspaceId", "createdAt");
