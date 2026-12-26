-- The final review, db-2: SourceChunk's share-shape CHECK (20261223110000, replaced by 20261223110100) is added NOT
-- VALID, because validating it there would scan every chunk under the ACCESS EXCLUSIVE lock those migrations' ADD
-- COLUMN holds to commit, while the previous release's reads of the table wait. This migration validates it, alone in
-- its own transaction: VALIDATE CONSTRAINT takes SHARE UPDATE EXCLUSIVE, which conflicts with no read and no write, so
-- the previous release reads and writes SourceChunk throughout the scan. Nothing else may go in this file: any
-- statement here that took a stronger lock would hold it across the scan.
--
-- Forward only, and readable by the release before it: a validated CHECK is the same rule the NOT VALID one already
-- enforced on every write. tests/integration/migration-scans-under-blocking-locks.test.ts replays the three on a
-- scratch table and fails on a scan made under a lock that blocks a read or a write.

ALTER TABLE "SourceChunk" VALIDATE CONSTRAINT "SourceChunk_request_share_shape";
