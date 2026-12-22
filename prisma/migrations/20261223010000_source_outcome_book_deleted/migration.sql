-- A-45: an ingestion whose book was deleted (in the bin) stops BOOK_DELETED, sending nothing more; its author resumes it
-- once the book is restored. A TEXT code under a CHECK (7.H item 10): this widens the CHECK by one value, and the release
-- before this one reads the code as any other stopped outcome ("Stopped.").
ALTER TABLE "Source" DROP CONSTRAINT "Source_outcome_known";
ALTER TABLE "Source" ADD CONSTRAINT "Source_outcome_known" CHECK ("outcome" IS NULL OR "outcome" IN ('OK', 'PARTIAL', 'CEILING', 'KILL_SWITCH', 'BUDGET', 'AI_UNAVAILABLE', 'NOT_EVALUATED', 'REQUESTER_NOT_PERMITTED', 'BOOK_DELETED', 'CLAIM_EXPIRED', 'ABORTED', 'ENQUEUE_FAILED', 'INTERNAL'));
