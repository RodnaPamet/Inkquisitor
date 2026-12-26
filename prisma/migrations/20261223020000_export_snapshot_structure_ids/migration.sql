-- A-62 (the whole-repository audit): the parts and chapters a manuscript export version holds.
--
-- A manuscript snapshot's payload carries every live part's and chapter's TITLE, empty ones included, but recorded only
-- its scenes' ids, so purging an empty chapter (or a part holding only empty chapters) passed no id and left the title
-- in the recorded version for its year, and in the ready files built from it (D36: full deletion is full). The ids now
-- recorded beside the scenes'; the manuscript purge of a chapter or part deletes every version that names it.
--
-- Additive: a column with a default, which the release before this one neither reads nor writes. A version recorded
-- before it holds none, and goes with its scenes as before, or at the end of its year.
ALTER TABLE "ExportSnapshot" ADD COLUMN "structureIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
