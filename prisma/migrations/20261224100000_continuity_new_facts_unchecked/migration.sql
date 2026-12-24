-- K2 (2026-12-24): how many facts NEW to the nightly check's pass no answered deep call held. An entry with more new facts
-- than one call holds sends some of them only, and the pass then marks them all covered; the Continuity page said "every
-- fact checked" over it. Counted with each answered call, across the nights of a pass, and reset when a new pass starts (as
-- "parkedSubjects" is). Additive: the previous release neither reads nor writes it.

ALTER TABLE "ContinuityCheck" ADD COLUMN "newFactsUnchecked" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ContinuityCheck" ADD CONSTRAINT "ContinuityCheck_new_facts_unchecked" CHECK ("newFactsUnchecked" >= 0);

-- A book not changed since keeps its last pass's state, so what is already known is written once: an explained entry with
-- more new facts than its call held left at least the difference out. A lower bound (the call may have held old facts too),
-- never a guess; the book's next pass counts exactly.
UPDATE "ContinuityCheck" c SET "newFactsUnchecked" = s."unchecked"
FROM (SELECT "workspaceId", "bookId", sum("newFacts" - "factsSent")::int AS "unchecked" FROM "ContinuitySelectionSubject" WHERE "newFacts" > "factsSent" GROUP BY "workspaceId", "bookId") s
WHERE c."workspaceId" = s."workspaceId" AND c."bookId" = s."bookId";

-- The stored explanations' reasons, where their own counts prove one false (they stand until a later night explains the book
-- again, so a book that does not change would show them for good). An entry stored with NO_WITNESS had no pair to place, so its
-- call was simply its newest facts, the new ones first, and the counts say what it held: with nothing new there is nothing
-- to explain; more new facts than facts sent means some were left out, and no older fact was sent; as many means every new
-- fact and no older one was; fewer means every new fact was, then the newest of the older ones. An entry with pairs keeps
-- what it says: its counts prove nothing. A dismissal names the reasons it was made on, so an explanation corrected here
-- shows once more.
UPDATE "ContinuitySelectionSubject" SET "reasons" = CASE
    WHEN "newFacts" = 0 OR "newFacts" = "factsSent" THEN ARRAY[]::text[]
    WHEN "newFacts" > "factsSent" THEN ARRAY['NEW_FACTS_CUT']
    ELSE ARRAY['NO_WITNESS']
END
WHERE 'NO_WITNESS' = ANY ("reasons");
