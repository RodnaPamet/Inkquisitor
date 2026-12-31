-- Phase 12.9, second part (D75, D77): a game's ink source, and the game spec frozen at version 1.
--
-- Both are columns with a constant default or none, so no row is rewritten, and the release before reads every row as it
-- did: it selects neither column.

-- How many blanks an ink export holds ("[to be written: …]"): a count, never a word. A column of its own, never a member
-- of `options`, which the release before reads strictly. NULL for every other kind, and until the file is built.
ALTER TABLE "Export" ADD COLUMN "inkBlanks" INTEGER;
ALTER TABLE "Export" ADD CONSTRAINT "Export_ink_blanks_only_ink" CHECK ("inkBlanks" IS NULL OR ("inkBlanks" >= 0 AND "kind"::text = 'INK_SOURCE'));

-- A milestone names its spec by the hash of the spec's JSON, and that JSON says its format version. A milestone marked
-- before the freeze named a version 0 file: its row says 0 (the default, which is also what the release before writes,
-- rightly, after a rollback), and one marked from now on says 1. The page shows a spec's name only where it is the name of
-- a file this version would write.
ALTER TABLE "GameMilestone" ADD COLUMN "specFormatVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "GameMilestone" ADD CONSTRAINT "GameMilestone_spec_format_version_known" CHECK ("specFormatVersion" >= 0);

-- Append-only still: the new column is fixed with the rest. Keep the function VOLATILE.
CREATE OR REPLACE FUNCTION game_milestone_append_only() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF NEW."id" IS DISTINCT FROM OLD."id" OR NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId" OR NEW."bookId" IS DISTINCT FROM OLD."bookId"
       OR NEW."stage" IS DISTINCT FROM OLD."stage" OR NEW."title" IS DISTINCT FROM OLD."title" OR NEW."snapshotId" IS DISTINCT FROM OLD."snapshotId"
       OR NEW."specSha256" IS DISTINCT FROM OLD."specSha256" OR NEW."specFormatVersion" IS DISTINCT FROM OLD."specFormatVersion"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
       OR (NEW."createdById" IS DISTINCT FROM OLD."createdById" AND NEW."createdById" IS NOT NULL) THEN
        RAISE EXCEPTION 'GAME_MILESTONE_APPEND_ONLY: a milestone does not change' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END;
$$;
