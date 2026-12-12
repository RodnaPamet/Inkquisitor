-- Issue #43 item 5: a reconcile run's model call is charged to the
-- workspace's model-call rate (D17, `chargeModelCalls`) before it is sent.
-- When the rate refuses the automatic run after a close or a stop, the run
-- ends FAILED with the outcome MODEL_RATE_LIMITED (src/lib/enrichment/
-- vocabulary.ts, RECONCILE_OUTCOMES): nothing was sent, and it may be run
-- again. The outcome is TEXT under this CHECK, widened by that one code; a
-- FAILED run's outcome is not restricted by `ReconcileRun_outcome_with_status`.
ALTER TABLE "ReconcileRun" DROP CONSTRAINT "ReconcileRun_outcome_known";
ALTER TABLE "ReconcileRun" ADD CONSTRAINT "ReconcileRun_outcome_known"
    CHECK ("outcome" IS NULL OR "outcome" IN (
        'OK', 'NOTHING_TO_RECONCILE', 'GUARD_REFUSED', 'TIMEOUT', 'ABORTED', 'PROVIDER_FAILURE',
        'INVALID_OUTPUT', 'KILL_SWITCH', 'WORKSPACE_CEILING', 'PROMPT_INVALID', 'AI_UNAVAILABLE',
        'RECONCILE_NOT_EVALUATED', 'CLAIM_EXPIRED', 'TOKEN_BUDGET', 'MODEL_RATE_LIMITED'));
