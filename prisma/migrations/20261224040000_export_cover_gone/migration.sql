-- Owner decision 5, 2026-12-22 (the whole-repository audit, round 2): a book's EPUB covers are bounded.
--
-- A cover the author removed was kept while ANY export named it, so a rebuild carried the same cover and gave the same
-- file (D39), and nothing deleted it but the book's purge: a paid workspace could store one cover per EPUB request with
-- no end. Now a removed cover is deleted once no export naming it can still be rebuilt (each one's recorded version is
-- gone or past EXPORT_SNAPSHOT_RETENTION_DAYS from its last use, and none is queued, running or ready with its file
-- kept), by the daily `export-retention` job; and a book keeps at most COVERS_KEPT_PER_BOOK_MAX (20) covers, the oldest
-- removed one going first when a cover is added (never the book's current one, never one a live build names).
--
-- The cover's deletion sets each naming export's `coverId` NULL (the foreign key's `SET NULL ("coverId")`), which until
-- now read as "carried no cover": a rebuild of it made an EPUB WITHOUT its cover. `coverGone` says the cover was
-- deleted instead; the deleter sets it with `coverId` NULL in one statement, before the cover row goes, and a rebuild of
-- such an export fails COVER_GONE (a named build failure the page words).
--
-- Additive: a column with a default and a CHECK every existing row meets (all false), which the release before this
-- one neither reads nor writes, and one index. Rolled back, that release reads a gone cover as "none", as before.
ALTER TABLE "Export" ADD COLUMN "coverGone" BOOLEAN NOT NULL DEFAULT false;

-- A deleted cover is named by no row: the flag and the key are never both set.
ALTER TABLE "Export" ADD CONSTRAINT "Export_cover_gone_names_no_cover" CHECK (NOT "coverGone" OR "coverId" IS NULL);

-- The retention's discovery across workspaces and its due removed covers of one workspace.
CREATE INDEX "ExportCover_workspaceId_removedAt_idx" ON "ExportCover"("workspaceId", "removedAt");
