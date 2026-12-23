-- D46 answer 12, the review of facts-1: a stress test's weak point may rest on the SERIES library without citing it.
-- Its label and questions are held to the whole shown canon, which for a member's run holds the series facts and
-- passages the book draws on, so a weak point citing only an element may restate a series fact. The stress test now
-- judges, when it writes a weak point, whether its words draw on the series rows the call was shown
-- (`drawsOnSeriesText` in src/lib/stress-test/validate.ts), and stores that as the flag `SERIES_TEXT`; the page then
-- withholds the label and questions from a reader kept from the series library (an editor collaborator, a beta reader).
--
-- The flags CHECK is widened to admit it (`WEAK_POINT_FLAGS` in src/lib/stress-test/vocabulary.ts). Additive for a
-- rolling deploy: the previous release writes only POSSIBLE_INSTRUCTION, which the wider CHECK admits, and reads a
-- row carrying SERIES_TEXT as one more flag it does not show.

ALTER TABLE "StressWeakPoint" DROP CONSTRAINT "StressWeakPoint_flags_known";
ALTER TABLE "StressWeakPoint" ADD CONSTRAINT "StressWeakPoint_flags_known"
    CHECK ("flags" <@ ARRAY['POSSIBLE_INSTRUCTION', 'SERIES_TEXT']::text[]);
