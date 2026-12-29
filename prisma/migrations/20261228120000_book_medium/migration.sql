-- Subphase 12.1 (D74): a project is a BOOK or a GAME, chosen when it is made and never changed after (owner answer Q4:
-- a novel and its game are two projects).
--
-- `Book.medium` is TEXT under a CHECK, never an enum (`docs/deployment.md`, "Releasing": a new enum value ships in two
-- deploys, a CHECK is widened in one). Every existing row is a BOOK, by the default, and so is every row the release
-- before this one writes: it names no medium. Rolled back, that release reads a game as a book (it knows no other
-- kind of project) and changes none of its text; none exists in production, where creating one is off.
--
-- The CHECK is added with the column: a column added with a constant default rewrites no row, and "Book" is a table of
-- a few rows a workspace, so its scan under the lock is over at once (the NOT VALID rule is for `SourceChunk`).
--
-- FIXED, FOR EVERY ROLE. The medium decides which kinds of entry the project holds, which prompts work on it and which
-- pages it has, so a changed medium would leave rows no page of the new one can show. The trigger refuses an UPDATE that
-- changes it whoever writes: the owning role and a script included, as the append-only triggers do.
ALTER TABLE "Book" ADD COLUMN "medium" TEXT NOT NULL DEFAULT 'BOOK';
ALTER TABLE "Book" ADD CONSTRAINT "Book_medium_known" CHECK ("medium" IN ('BOOK', 'GAME'));

CREATE OR REPLACE FUNCTION book_medium_fixed() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
    RAISE EXCEPTION 'BOOK_MEDIUM_FIXED: whether a project is a book or a game is chosen when it is made and cannot be changed'
        USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS book_medium_fixed ON "Book";
CREATE TRIGGER book_medium_fixed
    BEFORE UPDATE ON "Book"
    FOR EACH ROW
    WHEN (OLD."medium" IS DISTINCT FROM NEW."medium")
    EXECUTE FUNCTION book_medium_fixed();
