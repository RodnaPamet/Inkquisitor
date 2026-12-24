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
