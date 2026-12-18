-- #106 item 7, deploy 1 of 2: retire what password sign-in left behind.
--
-- Sign-in is social only (owner decision 2026-12-10, D44): no route reads or
-- writes a password hash, and no verification email is sent. This release
-- takes "passwordHash" and "VerificationToken" out of the Prisma client and
-- clears what they hold; the column and the table themselves stay for one
-- release, so a rollback to the release before (whose client still names
-- them) runs against this schema unchanged. Deploy 2 drops both.
--
-- Clearing the hashes is data minimisation: an account from before keeps no
-- credential nobody can use. The first vouched sign-in still claims such an
-- account (its address is still unproved), signing out every session.

UPDATE "User" SET "passwordHash" = NULL WHERE "passwordHash" IS NOT NULL;

DELETE FROM "VerificationToken";
