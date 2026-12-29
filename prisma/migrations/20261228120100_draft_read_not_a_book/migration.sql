-- Subphase 12.1 (D74): the nightly draft reading is a book's. Its dispatch passes a game over, and a run that names one
-- anyway is SKIPPED with this outcome: no scene is read and no model is called. A CHECK is widened in one deploy; the
-- release before this one never writes the new code.
ALTER TABLE "DraftReadRun" DROP CONSTRAINT "DraftReadRun_outcome_known";
ALTER TABLE "DraftReadRun" ADD CONSTRAINT "DraftReadRun_outcome_known" CHECK ("outcome" IS NULL OR "outcome" IN (
    'OK', 'PAGED', 'NOTHING_TO_READ', 'BOOK_DELETED', 'NO_ACTOR', 'CEILING', 'NIGHTLY_CAP', 'KILL_SWITCH', 'AI_UNAVAILABLE',
    'NOT_EVALUATED', 'MODEL_RATE_LIMITED', 'CALL_FAILED', 'ABORTED', 'CLAIM_EXPIRED', 'INTERNAL', 'BOOK_READ_ONLY', 'NOT_A_BOOK'));
