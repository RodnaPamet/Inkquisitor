-- What the author asked one run for (Phase 14.3, D77): "build this layout of that level".
--
--   AgentRun.asked   ids, codes and yes or no, never a word of anybody's; NULL for a trial, and for every run there is.
--                    What may stand in it is `src/lib/tools/run-asked.ts`. The previous release never reads the column.
ALTER TABLE "AgentRun" ADD COLUMN     "asked" JSONB;
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_asked_shape" CHECK ("asked" IS NULL OR (jsonb_typeof("asked") = 'object' AND jsonb_typeof("asked" -> 'do') IS NOT DISTINCT FROM 'string'));
