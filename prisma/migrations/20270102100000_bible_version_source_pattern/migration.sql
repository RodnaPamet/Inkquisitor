-- Subphase 8.3 (deploy 1 of 2; D55): a bible version written from a recombination plan's step. In a file of its own:
-- an enum value a transaction adds cannot be used in that transaction, and the value ships before anything writes it
-- (7.H item 10), so a rollback to the release before this one never meets a row that names it. Nothing writes
-- PATTERN before 8.4 (tests/guards/pattern-writes-wait-for-8-4.test.ts).
ALTER TYPE "BibleVersionSource" ADD VALUE 'PATTERN';
