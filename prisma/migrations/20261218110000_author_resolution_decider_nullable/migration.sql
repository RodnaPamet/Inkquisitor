-- An author's "both true" resolution outlives its author's account (owner decision 2026-12-12, the retention review).
--
-- `StoryFact_kind_columns` required "decidedById" IS NOT NULL on an AUTHOR_RESOLUTION fact, while
-- `StoryFact_decidedById_fkey` is ON DELETE SET NULL. So deleting an account that had ever recorded such a resolution
-- cascaded a NULL the CHECK refused, and the delete failed: the daily `data-retention` job could never honour that
-- account's deletion request, and a workspace purge holding such an account rolled back whole, every day.
--
-- An author's deletion clears the decider, as it clears `authorId` on every version table: the fact stays the book's
-- (it records what the author decided; `resolvesProposalId` still names the decision), and only who decided is
-- forgotten. Every other arm is exactly 20261204110000's; only the AUTHOR_RESOLUTION arm loses
-- `"decidedById" IS NOT NULL`. The writer still sets it (`fact-proposals.ts`); nothing reads it as required.
--
-- Forward only: dropping and adding a CHECK validates the table; every existing row satisfied the stricter form, so it
-- satisfies this one.
ALTER TABLE "StoryFact" DROP CONSTRAINT "StoryFact_kind_columns";
ALTER TABLE "StoryFact" ADD CONSTRAINT "StoryFact_kind_columns" CHECK (
    CASE "sourceKind"::text
        WHEN 'SOURCE_CHUNK' THEN "sourceId" IS NOT NULL AND "chunkId" IS NOT NULL AND "bookId" IS NULL AND "elementId" IS NULL
            AND "relationId" IS NULL AND "bibleVersionId" IS NULL AND "relationVersionId" IS NULL AND NOT "automatic" AND "dedupeKey" IS NULL
            AND "resolvesProposalId" IS NULL AND "sceneId" IS NULL AND "sceneTextKey" IS NULL
        WHEN 'BIBLE_VERSION' THEN "sourceId" IS NULL AND "chunkId" IS NULL AND "bookId" IS NOT NULL AND "elementId" IS NOT NULL
            AND "relationId" IS NULL AND "bibleVersionId" IS NOT NULL AND "relationVersionId" IS NULL AND "automatic"
            AND "dedupeKey" IS NOT NULL AND "status" = 'CONFIRMED' AND "carriedFromFactId" IS NULL AND "resolvesProposalId" IS NULL
            AND "sceneId" IS NULL AND "sceneTextKey" IS NULL
        WHEN 'RELATION_VERSION' THEN "sourceId" IS NULL AND "chunkId" IS NULL AND "bookId" IS NOT NULL AND "elementId" IS NULL
            AND "relationId" IS NOT NULL AND "bibleVersionId" IS NULL AND "relationVersionId" IS NOT NULL AND "automatic"
            AND "dedupeKey" IS NOT NULL AND "status" = 'CONFIRMED' AND "carriedFromFactId" IS NULL AND "resolvesProposalId" IS NULL
            AND "sceneId" IS NULL AND "sceneTextKey" IS NULL
        WHEN 'AUTHOR_RESOLUTION' THEN "sourceId" IS NULL AND "chunkId" IS NULL AND "bookId" IS NOT NULL AND "elementId" IS NULL
            AND "relationId" IS NULL AND "bibleVersionId" IS NULL AND "relationVersionId" IS NULL AND NOT "automatic"
            AND "dedupeKey" IS NULL AND "status" = 'CONFIRMED' AND "carriedFromFactId" IS NULL AND "resolvesProposalId" IS NOT NULL
            AND "sceneId" IS NULL AND "sceneTextKey" IS NULL
        WHEN 'SCENE_TEXT' THEN "sourceId" IS NULL AND "chunkId" IS NULL AND "bookId" IS NOT NULL AND "elementId" IS NULL
            AND "relationId" IS NULL AND "bibleVersionId" IS NULL AND "relationVersionId" IS NULL AND "automatic"
            AND "dedupeKey" IS NOT NULL AND "status" = 'PENDING' AND "decidedById" IS NULL AND "decidedAt" IS NULL
            AND "decidedByAnswerId" IS NULL AND "carriedFromFactId" IS NULL AND "resolvesProposalId" IS NULL
            AND "invalidatedByFactId" IS NULL
            AND "sceneId" IS NOT NULL AND "sceneTextKey" ~ '^[0-9a-f]{64}$'
        ELSE false
    END
);
