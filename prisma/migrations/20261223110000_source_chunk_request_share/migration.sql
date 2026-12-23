-- A-43 (the audit): a source passage's own share of its extraction request is priced ONCE, at upload, and stored with
-- it, so a dispatch prices the source from stored numbers and its book's names, never by decrypting and re-neutralising
-- every passage (about 7 ms a passage: ten seconds of the request's thread for a long source, and again on every
-- dispatch refused ESTIMATE_CHANGED). Two nullable integers: a chunk stored before this is priced from its text, as
-- before, and the previous release reads the table unchanged (it never names the columns). Both or neither, and never
-- negative. app_user's table grants cover the new columns.
--
-- The CHECK is added NOT VALID (the final review, db-2). SourceChunk holds every passage of every source, the largest
-- table these migrations touch, and ADD COLUMN holds ACCESS EXCLUSIVE on it until this migration commits: validating
-- inline would scan every chunk under that lock while the previous release's reads (interview retrieval, the Sources
-- page, running ingestions) wait. Every row it would check holds the two columns this statement has just added NULL,
-- so the scan could find nothing. A NOT VALID constraint is still enforced on every insert and update; it is validated
-- by 20261226080000_source_chunk_request_share_validate, a migration of its own whose VALIDATE takes SHARE UPDATE
-- EXCLUSIVE, which blocks no read or write (tests/integration/migration-scans-under-blocking-locks.test.ts replays
-- these and counts the scans).

ALTER TABLE "SourceChunk" ADD COLUMN "requestBytes" INTEGER,
ADD COLUMN "requestChars" INTEGER;

ALTER TABLE "SourceChunk" ADD CONSTRAINT "SourceChunk_request_share_shape"
    CHECK (("requestBytes" IS NULL) = ("requestChars" IS NULL) AND ("requestBytes" IS NULL OR ("requestBytes" >= 0 AND "requestChars" >= 0)))
    NOT VALID;
