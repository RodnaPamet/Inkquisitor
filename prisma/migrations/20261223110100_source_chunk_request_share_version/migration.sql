-- The A-43 review: a chunk's stored share of its extraction request (20261223110000) is a derivative of CODE (the
-- fence's markup around the heading block, and how 2.1's neutraliser rewrites a passage), and nothing recorded which
-- code priced it. After a release that changed either, a dispatch priced the source from stale shares while the job
-- checks each chunk over its real blocks: an understated share made the author confirm less than a chunk needs, and a
-- source with one chunk left stopped BUDGET on every resume, with no way out. So a share now names the pricing that
-- produced it (`CHUNK_SHARE_VERSION`, src/lib/sources/chunk-share-version.ts, which a unit test pins to the hash of the
-- files that compute a share), and a dispatch prices any chunk whose share names another version from its text, as it
-- prices a chunk stored before A-43.
--
-- One nullable integer, forward only: the previous release never names it. The CHECK replaces the share's shape
-- check: all three, or none; never negative; a version from 1.
--
-- No chunk holds a share when this runs, so none is stamped (the final review, db-2): this migration and
-- 20261223110000 ship in one release, every migration runs before that release's first container starts, and only
-- that release writes a share. The UPDATE that stamped one scanned every chunk under the ACCESS EXCLUSIVE lock
-- ADD COLUMN holds to commit, and matched nothing. The CHECK is added NOT VALID for the same reason as its first form
-- (every row holds the three columns NULL), is enforced on every write from here, and is validated by
-- 20261226080000_source_chunk_request_share_validate under SHARE UPDATE EXCLUSIVE, which blocks no read or write; a
-- chunk that somehow held a share with no version would fail that validation by name rather than pass unchecked.

ALTER TABLE "SourceChunk" ADD COLUMN "requestShareVersion" INTEGER;

ALTER TABLE "SourceChunk" DROP CONSTRAINT "SourceChunk_request_share_shape";

ALTER TABLE "SourceChunk" ADD CONSTRAINT "SourceChunk_request_share_shape"
    CHECK (
        ("requestBytes" IS NULL) = ("requestChars" IS NULL)
        AND ("requestBytes" IS NULL) = ("requestShareVersion" IS NULL)
        AND ("requestBytes" IS NULL OR ("requestBytes" >= 0 AND "requestChars" >= 0 AND "requestShareVersion" >= 1))
    )
    NOT VALID;
