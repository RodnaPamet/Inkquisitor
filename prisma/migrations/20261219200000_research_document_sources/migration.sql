-- A research brief's attached file may be a PDF, DOCX or EPUB, read to text by the source library's reader (issue #41
-- item 4; owner decision 2026-12-19). Only the extracted text is stored, as for a text file; the column records the
-- format the bytes were read as (`src/lib/research/file-text.ts`, SOURCE_MEDIA_TYPES, which this list equals).
--
-- Widening only: every row the previous release wrote still passes, and the previous release writes only the two text
-- types, so it runs against this schema unchanged (a rollback needs no migration).
ALTER TABLE "ResearchSource" DROP CONSTRAINT "ResearchSource_shape";
ALTER TABLE "ResearchSource" ADD CONSTRAINT "ResearchSource_shape"
    CHECK ("byteLength" >= 0 AND "mediaType" IN (
        'text/plain',
        'text/markdown',
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/epub+zip'
    ));
