-- Phase 6.H-a (#83; D39 "Also"): a prose check cut at its notes cap or its text cap is one BATCH of the scene. It records
-- where it started (`fromChar`, an offset into the scene's plain text), which batch it is, and where the next one starts
-- (`nextFrom`, NULL when it reached the end). Once its notes are handled (dismissed, or their rule hidden) the scene's
-- next check reads from `nextFrom` and shows the next batch. Rows checked before this read as batch 1 from 0; the rules
-- version moves to 4 in the same change, so every stored check is OUTDATED and checked again.

-- AlterTable
ALTER TABLE "SceneProseCheck" ADD COLUMN "batch" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "fromChar" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "nextFrom" INTEGER;

ALTER TABLE "SceneProseCheck" ADD CONSTRAINT "SceneProseCheck_batch_bounds"
    CHECK ("batch" >= 1 AND "fromChar" >= 0 AND ("nextFrom" IS NULL OR "nextFrom" > "fromChar") AND ("batch" > 1 OR "fromChar" = 0));
