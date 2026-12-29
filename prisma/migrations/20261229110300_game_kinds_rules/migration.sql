-- Subphase 12.2 (D74): the rules a game's kinds live under, for every writer.
--
-- 1. WHICH KINDS ARE A GAME'S. One function names the sixteen, so the three rules below cannot drift apart;
--    `tests/integration/game-kinds.test.ts` holds it equal to `GAME_KINDS`. It takes text, so no statement here uses an
--    enum value.
CREATE OR REPLACE FUNCTION bible_kind_is_a_games(kind text) RETURNS boolean
    LANGUAGE sql
    IMMUTABLE
    SET search_path = pg_catalog, public, pg_temp
AS $$
    SELECT kind IN (
        'ENGINE_TARGET', 'TECH_BUDGET', 'UI_SCREEN', 'AUDIO_CUE', 'ART_STYLE', 'CORE_LOOP', 'SYSTEM', 'MECHANIC',
        'RESOURCE', 'ABILITY', 'ITEM', 'ENEMY', 'LEVEL', 'ENCOUNTER', 'QUEST', 'ASSET'
    )
$$;

-- 2. A BOOK HOLDS NO GAME KIND (P0001 `KIND_NOT_IN_MEDIUM`; the usecases answer the same code as a 400). It takes no
--    lock: a project's medium never changes (`book_medium_fixed`). AFTER, so row-level security and the foreign key
--    refuse another workspace's project first, and it refuses when it sees no game to put the entry in. The WHEN keeps
--    a book's own writes from paying for it: a story kind never calls the function.
CREATE OR REPLACE FUNCTION bible_element_kind_in_medium() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM "Book" b WHERE b."id" = NEW."bookId" AND b."medium" = 'GAME') THEN
        RAISE EXCEPTION 'KIND_NOT_IN_MEDIUM: a book holds no entry of a kind that only a game has'
            USING ERRCODE = 'P0001';
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS bible_element_kind_in_medium ON "BibleElement";
CREATE TRIGGER bible_element_kind_in_medium
    AFTER INSERT OR UPDATE OF "kind", "bookId" ON "BibleElement"
    FOR EACH ROW
    WHEN (bible_kind_is_a_games(NEW."kind"::text))
    EXECUTE FUNCTION bible_element_kind_in_medium();

-- 3. NO MODEL WORK ON A GAME KIND YET. The bible-facts job reads a saved version with the BOOK's prompt, so a version of
--    a game kind, or of a relation with one at either end, would spend the author's money on the wrong question. The
--    place to stop it is here, as for the sample book (20261215110000_sample_book_no_ai_work): a row the dispatcher
--    skipped would be a row left behind for every save. The element is still embedded: a vector asks no question of a
--    model. The rest of both functions is that migration's, word for word. 12.10 takes the exclusion away, with a
--    prompt of a game's own.
CREATE OR REPLACE FUNCTION bible_entry_version_fact_outbox() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM "Book" b WHERE b."id" = NEW."bookId" AND b."sample") THEN
        RETURN NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "BibleElement" e WHERE e."id" = NEW."elementId" AND bible_kind_is_a_games(e."kind"::text)) THEN
        INSERT INTO "BibleFactExtraction" ("id", "workspaceId", "bookId", "kind", "elementId", "bibleVersionId")
            VALUES (gen_random_uuid()::text, NEW."workspaceId", NEW."bookId", 'BIBLE_VERSION', NEW."elementId", NEW."id");
    END IF;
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
    IF EXISTS (
        SELECT 1 FROM "BibleRelation" r JOIN "BibleElement" e ON e."id" IN (r."fromElementId", r."toElementId")
        WHERE r."id" = NEW."relationId" AND bible_kind_is_a_games(e."kind"::text)
    ) THEN
        RETURN NULL;
    END IF;
    INSERT INTO "BibleFactExtraction" ("id", "workspaceId", "bookId", "kind", "relationId", "relationVersionId")
        VALUES (gen_random_uuid()::text, NEW."workspaceId", NEW."bookId", 'RELATION_VERSION', NEW."relationId", NEW."id");
    RETURN NULL;
END
$$;

-- 4. A SHARE LINK MAY NAME A GAME'S MAP. The CHECK lists the kinds by name, so it is widened here with the enum; nothing
--    makes such a link before 12.6. "ShareLink" is a table of a few rows a workspace, so the scan under the lock is over
--    at once.
ALTER TABLE "ShareLink" DROP CONSTRAINT "ShareLink_map_kind";
ALTER TABLE "ShareLink" ADD CONSTRAINT "ShareLink_map_kind" CHECK (
    ("subject" = 'BIBLE' AND "mapKind" IS NULL)
    OR ("subject" = 'MAP' AND "mapKind" IN ('RELATIONSHIP', 'PLOT', 'TIMELINE', 'LOOP', 'PROGRESSION', 'LEVEL_FLOW', 'QUEST_FLOW', 'ASSET_USE')));
