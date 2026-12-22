-- A-43 (the audit): a source passage's own share of its extraction request is priced ONCE, at upload, and stored with
-- it, so a dispatch prices the source from stored numbers and its book's names, never by decrypting and re-neutralising
-- every passage (about 7 ms a passage: ten seconds of the request's thread for a long source, and again on every
-- dispatch refused ESTIMATE_CHANGED). Two nullable integers: a chunk stored before this is priced from its text, as
-- before, and the previous release reads the table unchanged (it never names the columns). Both or neither, and never
-- negative. app_user's table grants cover the new columns.

ALTER TABLE "SourceChunk" ADD COLUMN "requestBytes" INTEGER,
ADD COLUMN "requestChars" INTEGER;

ALTER TABLE "SourceChunk" ADD CONSTRAINT "SourceChunk_request_share_shape"
    CHECK (("requestBytes" IS NULL) = ("requestChars" IS NULL) AND ("requestBytes" IS NULL OR ("requestBytes" >= 0 AND "requestChars" >= 0)));
