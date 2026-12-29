-- Phase 13.2, second part (D77; Q26): what the author allowed us to keep in a linked project's own folder. Both are no
-- until the author says yes, because a project may be in a public repository. While they are no, the folder holds two
-- ids and a number (`src/lib/tools/project-folder.ts`). Forward only: the release before reads neither column.

ALTER TABLE "GameProjectLink"
    ADD COLUMN "filesAllowed" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "bibleAllowed" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "bibleWrittenAt" TIMESTAMP(3);

-- The second question comes after the first.
ALTER TABLE "GameProjectLink" ADD CONSTRAINT "GameProjectLink_bible_needs_files" CHECK (NOT "bibleAllowed" OR "filesAllowed");
