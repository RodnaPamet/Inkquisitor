-- Phase 7.H-a (the review): a source passage the model DECLINED (2.1's MODEL_REFUSED) is marked read with that reason
-- on its chunk, as a passage that repeats the prompt is (REPEATS_PROMPT), so the source's card counts the declined
-- passages from its chunks and the count survives a resume. A TEXT code under the CHECK, never an enum value.

ALTER TABLE "SourceChunk" DROP CONSTRAINT "SourceChunk_unreadable_known";
ALTER TABLE "SourceChunk" ADD CONSTRAINT "SourceChunk_unreadable_known"
    CHECK ("unreadableReason" IS NULL OR ("unreadableReason" IN ('REPEATS_PROMPT', 'MODEL_REFUSED') AND "extractedAt" IS NOT NULL));
