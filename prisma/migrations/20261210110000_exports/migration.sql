-- Phase 6.2, exports (D39).
--
--   ExportSnapshot  the version an export is built from: the manuscript or the bible as it stood, one JSON document
--                   (encrypted by the extension), keyed by a workspace-keyed HMAC of its content, so every export of
--                   one version shares it and a rebuild reads it rather than the live rows. `sceneIds` lists the
--                   scenes a manuscript snapshot holds: the scene purge deletes the snapshots holding a purged scene.
--   Export          one requested file. Its stored object is sealed under a key of its own (`fileKey`, encrypted by
--                   the extension); the row outlives the file (EXPIRED) and can be rebuilt from its snapshot.
--   ExportCover     an uploaded cover image (JPEG or PNG by its magic bytes), sealed like an export's file.
--
-- All three are workspace-scoped: FORCE row-level security, `workspace_isolation` and `superuser_bypass` below.

-- CreateTable
CREATE TABLE "ExportSnapshot" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "kind" "ExportSnapshotKind" NOT NULL,
    "contentHash" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "sceneIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "units" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExportSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Export" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "kind" "ExportKind" NOT NULL,
    "status" "ExportStatus" NOT NULL DEFAULT 'QUEUED',
    "options" JSONB NOT NULL,
    "snapshotId" TEXT,
    "coverId" TEXT,
    "rebuildOfId" TEXT,
    "requestedById" TEXT,
    "failureReason" TEXT,
    "validation" JSONB,
    "validationMessages" TEXT,
    "storeReady" BOOLEAN NOT NULL DEFAULT false,
    "storeReadyReasons" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "objectKey" TEXT,
    "fileName" TEXT,
    "contentType" TEXT,
    "sizeBytes" INTEGER,
    "sha256" TEXT,
    "scanStatus" TEXT,
    "fileKey" TEXT,
    "pages" INTEGER,
    "durationMs" INTEGER,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Export_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExportCover" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "mediaType" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "scanStatus" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "fileKey" TEXT NOT NULL,
    "uploadedById" TEXT,
    "removedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExportCover_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExportSnapshot_workspaceId_id_key" ON "ExportSnapshot"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ExportSnapshot_workspaceId_bookId_kind_contentHash_key" ON "ExportSnapshot"("workspaceId", "bookId", "kind", "contentHash");

-- CreateIndex
CREATE INDEX "Export_workspaceId_bookId_kind_createdAt_idx" ON "Export"("workspaceId", "bookId", "kind", "createdAt");

-- CreateIndex
CREATE INDEX "Export_workspaceId_bookId_createdAt_idx" ON "Export"("workspaceId", "bookId", "createdAt");

-- CreateIndex
CREATE INDEX "Export_status_expiresAt_idx" ON "Export"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "Export_workspaceId_status_expiresAt_idx" ON "Export"("workspaceId", "status", "expiresAt");

-- CreateIndex
CREATE INDEX "Export_workspaceId_snapshotId_idx" ON "Export"("workspaceId", "snapshotId");

-- CreateIndex
CREATE INDEX "Export_workspaceId_coverId_idx" ON "Export"("workspaceId", "coverId");

-- CreateIndex
CREATE INDEX "Export_requestedById_idx" ON "Export"("requestedById");

-- CreateIndex
CREATE INDEX "ExportCover_workspaceId_bookId_createdAt_idx" ON "ExportCover"("workspaceId", "bookId", "createdAt");

-- CreateIndex
CREATE INDEX "ExportCover_uploadedById_idx" ON "ExportCover"("uploadedById");

-- CreateIndex
CREATE UNIQUE INDEX "ExportCover_workspaceId_id_key" ON "ExportCover"("workspaceId", "id");

-- AddForeignKey
ALTER TABLE "ExportSnapshot" ADD CONSTRAINT "ExportSnapshot_workspaceId_bookId_fkey" FOREIGN KEY ("workspaceId", "bookId") REFERENCES "Book"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Export" ADD CONSTRAINT "Export_workspaceId_bookId_fkey" FOREIGN KEY ("workspaceId", "bookId") REFERENCES "Book"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The workspace travels in both keys, and a deleted snapshot or cover sets only its own column NULL (`SET NULL (col)`,
-- PostgreSQL 15+): the export stays, readable, and is no longer rebuildable (snapshot) or names no cover (cover).
-- Prisma cannot spell it, so the schema says NoAction.

-- AddForeignKey
ALTER TABLE "Export" ADD CONSTRAINT "Export_workspaceId_snapshotId_fkey" FOREIGN KEY ("workspaceId", "snapshotId") REFERENCES "ExportSnapshot"("workspaceId", "id") ON DELETE SET NULL ("snapshotId") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Export" ADD CONSTRAINT "Export_workspaceId_coverId_fkey" FOREIGN KEY ("workspaceId", "coverId") REFERENCES "ExportCover"("workspaceId", "id") ON DELETE SET NULL ("coverId") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Export" ADD CONSTRAINT "Export_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExportCover" ADD CONSTRAINT "ExportCover_workspaceId_bookId_fkey" FOREIGN KEY ("workspaceId", "bookId") REFERENCES "Book"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExportCover" ADD CONSTRAINT "ExportCover_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ═══ Shapes the database holds, whoever writes ═════════════════════════════════════════════════════════════════════

-- A ready export has its file; a failed one names why; only an EPUB carries a validation.
ALTER TABLE "Export" ADD CONSTRAINT "Export_ready_has_file" CHECK (
    "status" <> 'READY' OR ("objectKey" IS NOT NULL AND "sha256" IS NOT NULL AND "sizeBytes" IS NOT NULL AND "fileKey" IS NOT NULL AND "scanStatus" IS NOT NULL)
);
ALTER TABLE "Export" ADD CONSTRAINT "Export_failed_has_reason" CHECK ("status" <> 'FAILED' OR "failureReason" IS NOT NULL);
ALTER TABLE "Export" ADD CONSTRAINT "Export_validation_only_epub" CHECK ("validation" IS NULL OR "kind" = 'EPUB');
ALTER TABLE "Export" ADD CONSTRAINT "Export_store_ready_reasons_bounded" CHECK (cardinality("storeReadyReasons") <= 10);
ALTER TABLE "ExportCover" ADD CONSTRAINT "ExportCover_media_type" CHECK ("mediaType" IN ('image/jpeg', 'image/png'));
ALTER TABLE "ExportCover" ADD CONSTRAINT "ExportCover_dimensions" CHECK ("width" > 0 AND "height" > 0);

-- ═══ Row-level security ═══════════════════════════════════════════════════════════════════════════════════════════

ALTER TABLE "ExportSnapshot" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ExportSnapshot" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "ExportSnapshot";
CREATE POLICY workspace_isolation ON "ExportSnapshot"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "ExportSnapshot";
CREATE POLICY superuser_bypass ON "ExportSnapshot"
    USING (current_setting('role') != 'app_user');

ALTER TABLE "Export" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Export" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "Export";
CREATE POLICY workspace_isolation ON "Export"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "Export";
CREATE POLICY superuser_bypass ON "Export"
    USING (current_setting('role') != 'app_user');

ALTER TABLE "ExportCover" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ExportCover" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "ExportCover";
CREATE POLICY workspace_isolation ON "ExportCover"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "ExportCover";
CREATE POLICY superuser_bypass ON "ExportCover"
    USING (current_setting('role') != 'app_user');
