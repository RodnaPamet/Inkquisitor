-- A-36: a finding kept as a research note names that note by a real foreign key, and the name clears when the note
-- is deleted, so the finding never links to a page that is gone and can be kept again. Elements are hard-deleted;
-- until now `keptElementId` was a plain column the finding's trigger never let clear, so a deleted note left its
-- finding refusing FINDING_KEPT for ever.
--
-- Forward-only and readable by the release before it: the column is unchanged, only a constraint, an index and the
-- trigger's one new admission are added (a release that reads NULL offers Keep, as it always did).

-- The trigger first: beside the one keep (NULL to a value), it admits the pointer clearing (a value to NULL), every
-- other column unchanged, ONLY while the element it named no longer exists — the foreign key's SET NULL below, and
-- this migration's own cleanup. A pointer at a live note can never be cleared.
CREATE OR REPLACE FUNCTION research_finding_fixed() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF OLD."keptElementId" IS NULL
       AND NEW."keptElementId" IS NOT NULL
       AND (to_jsonb(NEW) - 'keptElementId') = (to_jsonb(OLD) - 'keptElementId') THEN
        RETURN NEW;
    END IF;
    IF OLD."keptElementId" IS NOT NULL
       AND NEW."keptElementId" IS NULL
       AND (to_jsonb(NEW) - 'keptElementId') = (to_jsonb(OLD) - 'keptElementId')
       AND NOT EXISTS (SELECT 1 FROM "BibleElement" WHERE "id" = OLD."keptElementId") THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'RESEARCH_FINDING_FIXED: a finding changes only when it is kept, once (or when the note it was kept as is deleted)'
        USING ERRCODE = 'P0001';
END;
$$;

-- Findings already pointing at a deleted note: cleared, so the key can be added (and they can be kept again).
UPDATE "ResearchFinding" AS f
SET "keptElementId" = NULL
WHERE f."keptElementId" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "BibleElement" AS e WHERE e."id" = f."keptElementId");

CREATE INDEX "ResearchFinding_workspaceId_keptElementId_idx" ON "ResearchFinding"("workspaceId", "keptElementId");

-- Only the id column is set NULL (the workspace is the row's own and NOT NULL), as the composite keys of #66 item 4.
ALTER TABLE "ResearchFinding" ADD CONSTRAINT "ResearchFinding_workspaceId_keptElementId_fkey"
    FOREIGN KEY ("workspaceId", "keptElementId") REFERENCES "BibleElement"("workspaceId", "id") ON DELETE SET NULL ("keptElementId") ON UPDATE CASCADE;
