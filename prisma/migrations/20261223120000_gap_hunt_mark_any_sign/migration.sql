-- A-77, the review: a gap hunt's "the book changed since" mark is twice the bible's versions (element and relation)
-- less its live elements and relations (`bookVersionMark`), so that a deletion moves it. That number is a FINGERPRINT
-- of the bible's state, not an amount, and it is negative for a book holding rows with no version: a relation saved
-- before 3.3 (which wrote no `BibleRelationVersion`), or an element written outside the versioned save. The CHECK made
-- at 4.3 held the mark to `>= 0` beside the hunt's cost, so such a book's gap hunt failed its insert (23514, a 500).
--
-- The cost stays held to `>= 0`; the mark is held to nothing. Additive for a rolling deploy: the previous release only
-- ever writes a mark `>= 0`, which the wider CHECK admits.

ALTER TABLE "GapHunt" DROP CONSTRAINT "GapHunt_money_not_negative";
ALTER TABLE "GapHunt" ADD CONSTRAINT "GapHunt_money_not_negative" CHECK ("costMicroUsd" >= 0);
