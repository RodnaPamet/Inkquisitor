-- Phase 7.1 (D43 item 3): a workspace whose plan does not include deep-tier calls has its nightly continuity check
-- stop after the rules with a named outcome (PLAN_EXCLUDES_DEEP), never a failure. A TEXT column held by a CHECK, so
-- the new value is a constraint change, not an enum value (no two-deploy rollout).
ALTER TABLE "ContinuityRun" DROP CONSTRAINT "ContinuityRun_outcome_known";
ALTER TABLE "ContinuityRun" ADD CONSTRAINT "ContinuityRun_outcome_known" CHECK ("outcome" IS NULL OR "outcome" IN (
    'OK', 'PAGED', 'NO_FACTS', 'NOTHING_NEW', 'BOOK_DELETED', 'NO_ACTOR', 'CEILING', 'NIGHTLY_CAP', 'KILL_SWITCH', 'AI_UNAVAILABLE',
    'NOT_EVALUATED', 'MODEL_RATE_LIMITED', 'CALL_FAILED', 'GUARD_REFUSED', 'CALL_OVER_BUDGET', 'ABORTED', 'CLAIM_EXPIRED', 'INTERNAL',
    'PLAN_EXCLUDES_DEEP'));
