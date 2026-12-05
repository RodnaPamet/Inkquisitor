-- Phase 6.H-a: correctness and data.
--
-- #82: the book details carry a version. Every PATCH names it, a mismatch is 409 VERSION_CONFLICT, and a change bumps
-- it, under the advisory lock `book-details:<bookId>` (the bundle import's book details take the same lock).
--
-- #88: a recorded export version is kept a year from its LAST use, not its creation. `lastUsedAt` is stamped (the
-- database's clock, under the content lock) whenever an export names the version; the retention's two reads move to
-- it. Backfilled to the newest of its creation and the creation of every export that names it.

-- AlterTable
ALTER TABLE "Book" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "ExportSnapshot" ADD COLUMN "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "ExportSnapshot" s
   SET "lastUsedAt" = GREATEST(s."createdAt", COALESCE((SELECT max(e."createdAt") FROM "Export" e
                                                          WHERE e."workspaceId" = s."workspaceId" AND e."snapshotId" = s."id"),
                                                         s."createdAt"));

-- DropIndex
DROP INDEX "ExportSnapshot_createdAt_idx";

-- DropIndex
DROP INDEX "ExportSnapshot_workspaceId_createdAt_idx";

-- CreateIndex
CREATE INDEX "ExportSnapshot_lastUsedAt_idx" ON "ExportSnapshot"("lastUsedAt");

-- CreateIndex
CREATE INDEX "ExportSnapshot_workspaceId_lastUsedAt_idx" ON "ExportSnapshot"("workspaceId", "lastUsedAt");
