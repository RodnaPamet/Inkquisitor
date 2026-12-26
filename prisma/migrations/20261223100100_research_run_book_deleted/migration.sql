-- A-38: a run whose book was deleted after it was dispatched ends REFUSED `BOOK_DELETED` (nothing was sent), instead
-- of staying QUEUED until it reads stale. The outcome is a code under the run's CHECKs, which are widened to it
-- (src/lib/research/vocabulary.ts, RESEARCH_OUTCOMES and REFUSED_OUTCOMES). Forward-only: a release that does not
-- know the code never writes it, and every stored row still passes.
ALTER TABLE "ResearchRun" DROP CONSTRAINT "ResearchRun_outcome_known";
ALTER TABLE "ResearchRun" ADD CONSTRAINT "ResearchRun_outcome_known"
    CHECK ("outcome" IS NULL OR "outcome" IN (
        'OK', 'NO_SOURCES', 'NO_FINDINGS', 'ALL_REFUSED', 'BUDGET_SPENT',
        'GUARD_REFUSED', 'QUERY_REFUSED', 'TIMEOUT', 'ABORTED', 'PROVIDER_FAILURE', 'INVALID_OUTPUT',
        'KILL_SWITCH', 'WORKSPACE_CEILING', 'PROMPT_INVALID', 'CLAIM_EXPIRED', 'INTERNAL',
        'AI_UNAVAILABLE', 'RESEARCH_NOT_EVALUATED', 'BRIEF_QUOTES_BIBLE', 'REQUESTER_NOT_PERMITTED', 'BOOK_DELETED'));
ALTER TABLE "ResearchRun" DROP CONSTRAINT "ResearchRun_outcome_with_status";
ALTER TABLE "ResearchRun" ADD CONSTRAINT "ResearchRun_outcome_with_status"
    CHECK (("status" IN ('QUEUED', 'RUNNING')) = ("outcome" IS NULL)
       AND ("status" IN ('QUEUED', 'RUNNING')) = ("finishedAt" IS NULL)
       AND ("status" <> 'QUEUED' OR "startedAt" IS NULL)
       AND ("status" <> 'DONE' OR "outcome" IN ('OK', 'NO_SOURCES', 'NO_FINDINGS', 'ALL_REFUSED', 'BUDGET_SPENT'))
       AND ("status" <> 'REFUSED' OR "outcome" IN ('AI_UNAVAILABLE', 'RESEARCH_NOT_EVALUATED', 'BRIEF_QUOTES_BIBLE', 'REQUESTER_NOT_PERMITTED', 'BOOK_DELETED')));
