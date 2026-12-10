-- Phase 7.2 review (owner decision 2026-12-10, D44): THE SAMPLE BOOK TAKES NO AI WORK.
--
-- The sample book is the product's own content, read-only for everyone. Its versions (written once, by the one
-- transaction that makes it) must cost the workspace nothing: no fact extraction and no embedding. The place to stop
-- both is the outbox trigger itself, so no row is ever written for a sample book: a row the dispatcher or the job
-- skipped would be a row left behind for every sample book ever added.
--
-- `Book.sample` is set at INSERT and never changed, so reading it here is a primary-key probe of a row the version's
-- own foreign key already holds. The functions are otherwise the ones they replace
-- (20261126120000_embedding_task_generation, 20261126110000_fact_layer). No trigger is re-created.
--
-- 7.2 has not been deployed, so no sample book has rows to clean up.

CREATE OR REPLACE FUNCTION bible_entry_version_fact_outbox() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM "Book" b WHERE b."id" = NEW."bookId" AND b."sample") THEN
        RETURN NULL;
    END IF;
    INSERT INTO "BibleFactExtraction" ("id", "workspaceId", "bookId", "kind", "elementId", "bibleVersionId")
        VALUES (gen_random_uuid()::text, NEW."workspaceId", NEW."bookId", 'BIBLE_VERSION', NEW."elementId", NEW."id");
    INSERT INTO "EmbeddingTask" ("id", "workspaceId", "sourceModel", "sourceId")
        VALUES (gen_random_uuid()::text, NEW."workspaceId", 'BibleElement', NEW."elementId")
        ON CONFLICT ("workspaceId", "sourceModel", "sourceId") DO UPDATE SET "generation" = "EmbeddingTask"."generation" + 1;
    RETURN NULL;
END
$$;

CREATE OR REPLACE FUNCTION bible_relation_version_fact_outbox() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM "Book" b WHERE b."id" = NEW."bookId" AND b."sample") THEN
        RETURN NULL;
    END IF;
    INSERT INTO "BibleFactExtraction" ("id", "workspaceId", "bookId", "kind", "relationId", "relationVersionId")
        VALUES (gen_random_uuid()::text, NEW."workspaceId", NEW."bookId", 'RELATION_VERSION', NEW."relationId", NEW."id");
    RETURN NULL;
END
$$;
