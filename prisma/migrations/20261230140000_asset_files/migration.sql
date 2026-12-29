-- Phase 14.1 (D77), its second pull request: the files of an asset, asked for and put into an engine.
--
--   GameAsset          what the author asked to add: files on their own computer, named by path in an encrypted column, which
--                      the tool host copies and then makes a version of
--   EngineReceipt      may be of an asset's version as well as of a document: one subject id, the one of its kind

-- AlterTable
ALTER TABLE "GameAsset" ADD COLUMN     "ask" TEXT,
ADD COLUMN     "askFile" INTEGER,
ADD COLUMN     "askReason" TEXT,
ADD COLUMN     "askState" TEXT,
ADD COLUMN     "askedAt" TIMESTAMP(3),
ADD COLUMN     "askedById" TEXT;

-- AlterTable
ALTER TABLE "EngineReceipt" ADD COLUMN     "assetVersionId" TEXT;

-- CreateIndex
CREATE INDEX "GameAsset_askedById_idx" ON "GameAsset"("askedById");

-- CreateIndex
CREATE INDEX "EngineReceipt_workspaceId_bookId_assetVersionId_idx" ON "EngineReceipt"("workspaceId", "bookId", "assetVersionId");

-- AddForeignKey
ALTER TABLE "GameAsset" ADD CONSTRAINT "GameAsset_askedById_fkey" FOREIGN KEY ("askedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EngineReceipt" ADD CONSTRAINT "EngineReceipt_workspaceId_bookId_assetVersionId_fkey" FOREIGN KEY ("workspaceId", "bookId", "assetVersionId") REFERENCES "GameAssetVersion"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ═══════════════════════════════════════════════════════════════════
-- What the columns may hold. IS NOT DISTINCT FROM and IS NULL first: a CHECK that comes to NULL passes.

-- What was asked, and when, stand and go together; a reason, and the file it is about, only where it was refused.
ALTER TABLE "GameAsset" ADD CONSTRAINT "GameAsset_ask" CHECK (("askState" IS NULL OR "askState" IN ('WAITING', 'READING', 'REFUSED'))
    AND ("askState" IS NULL) = ("ask" IS NULL) AND ("askState" IS NULL) = ("askedAt" IS NULL)
    AND ("askState" IS NOT DISTINCT FROM 'REFUSED') = ("askReason" IS NOT NULL) AND ("askReason" IS NULL OR "askReason" ~ '^[A-Z][A-Z_]{0,63}$')
    AND ("askFile" IS NULL OR ("askReason" IS NOT NULL AND "askFile" BETWEEN 0 AND 31)));

ALTER TABLE "EngineReceipt" DROP CONSTRAINT "EngineReceipt_subject_id";
ALTER TABLE "EngineReceipt" ADD CONSTRAINT "EngineReceipt_subject_id" CHECK (
    ("subject" IN ('SPEC', 'LAYOUT') AND "documentId" IS NOT NULL AND "assetVersionId" IS NULL)
    OR ("subject" = 'ASSET_VERSION' AND "assetVersionId" IS NOT NULL AND "documentId" IS NULL));
