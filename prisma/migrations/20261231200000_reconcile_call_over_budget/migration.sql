-- 12.5 (the game's reconcile, D74): its per-call cost budget is ENFORCED. When a round's call is over that budget even
-- with the names block halved to nothing, nothing is sent and the run ends REFUSED with the outcome CALL_OVER_BUDGET
-- (src/lib/enrichment/vocabulary.ts, RECONCILE_OUTCOMES), re-runnable. The outcome is TEXT under these two CHECKs, each
-- widened by that one code; a release before this one never writes it, and reads it as an outcome it has no words for.
ALTER TABLE "ReconcileRun" DROP CONSTRAINT "ReconcileRun_outcome_known";
ALTER TABLE "ReconcileRun" ADD CONSTRAINT "ReconcileRun_outcome_known"
    CHECK ("outcome" IS NULL OR "outcome" IN (
        'OK', 'NOTHING_TO_RECONCILE', 'GUARD_REFUSED', 'TIMEOUT', 'ABORTED', 'PROVIDER_FAILURE',
        'INVALID_OUTPUT', 'KILL_SWITCH', 'WORKSPACE_CEILING', 'PROMPT_INVALID', 'AI_UNAVAILABLE',
        'RECONCILE_NOT_EVALUATED', 'CLAIM_EXPIRED', 'TOKEN_BUDGET', 'MODEL_RATE_LIMITED', 'CALL_OVER_BUDGET'));
ALTER TABLE "ReconcileRun" DROP CONSTRAINT "ReconcileRun_outcome_with_status";
ALTER TABLE "ReconcileRun" ADD CONSTRAINT "ReconcileRun_outcome_with_status"
    CHECK (("status" = 'RUNNING') = ("outcome" IS NULL)
       AND ("status" = 'RUNNING') = ("finishedAt" IS NULL)
       AND ("status" <> 'DONE' OR "outcome" IN ('OK', 'NOTHING_TO_RECONCILE'))
       AND ("status" <> 'REFUSED' OR "outcome" IN ('AI_UNAVAILABLE', 'RECONCILE_NOT_EVALUATED', 'TOKEN_BUDGET', 'CALL_OVER_BUDGET')));
