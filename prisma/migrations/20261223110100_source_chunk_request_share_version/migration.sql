-- The A-43 review: a chunk's stored share of its extraction request (20261223110000) is a derivative of CODE (the
-- fence's markup around the heading block, and how 2.1's neutraliser rewrites a passage), and nothing recorded which
-- code priced it. After a release that changed either, a dispatch priced the source from stale shares while the job
-- checks each chunk over its real blocks: an understated share made the author confirm less than a chunk needs, and a
-- source with one chunk left stopped BUDGET on every resume, with no way out. So a share now names the pricing that
-- produced it (`CHUNK_SHARE_VERSION`, src/lib/sources/chunk-share-version.ts, which a unit test pins to the hash of the
-- files that compute a share), and a dispatch prices any chunk whose share names another version from its text, as it
-- prices a chunk stored before A-43.
--
-- One nullable integer, forward only: the previous release never names it. A share stored before this migration was
-- priced by the code this migration ships with (version 1), so it is stamped 1. The CHECK replaces the share's shape
-- check: all three, or none; never negative; a version from 1.

ALTER TABLE "SourceChunk" ADD COLUMN "requestShareVersion" INTEGER;

UPDATE "SourceChunk" SET "requestShareVersion" = 1 WHERE "requestBytes" IS NOT NULL;

ALTER TABLE "SourceChunk" DROP CONSTRAINT "SourceChunk_request_share_shape";

ALTER TABLE "SourceChunk" ADD CONSTRAINT "SourceChunk_request_share_shape"
    CHECK (
        ("requestBytes" IS NULL) = ("requestChars" IS NULL)
        AND ("requestBytes" IS NULL) = ("requestShareVersion" IS NULL)
        AND ("requestBytes" IS NULL OR ("requestBytes" >= 0 AND "requestChars" >= 0 AND "requestShareVersion" >= 1))
    );
