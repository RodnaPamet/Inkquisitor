-- Subphase 8.4b (D55, D59): interviews asked about a story plan. A PLAN session is a SELECTION over the plan's bound
-- elements and realized beats, naming its plan; a STEP session is a BETWEEN over the slot the plan defines for one
-- unrealized step (`resolvePlanSlot`), naming its step. Both keys are same-book composite keys whose deletion sets only
-- the id column NULL: a session outlives the plan or step it was asked about, as a question outlives its fact.
--
-- A plan's slot may lie at the start or the end of the story order, so a STEP session's BETWEEN slot may have ONE NULL
-- end (never both), which only a slot the plan defined may (`slotFromPlan`). Every other BETWEEN slot keeps both.

-- AlterTable
ALTER TABLE "InterviewSession" ADD COLUMN "recombinationPlanId" TEXT;
ALTER TABLE "InterviewSession" ADD COLUMN "patternStepId" TEXT;
ALTER TABLE "InterviewSession" ADD COLUMN "slotFromPlan" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "InterviewSession_workspaceId_recombinationPlanId_idx" ON "InterviewSession"("workspaceId", "recombinationPlanId");
CREATE INDEX "InterviewSession_workspaceId_patternStepId_idx" ON "InterviewSession"("workspaceId", "patternStepId");

-- AddForeignKey (the id column alone set NULL: the workspace and book columns are the session's own)
ALTER TABLE "InterviewSession" ADD CONSTRAINT "InterviewSession_workspaceId_bookId_recombinationPlanId_fkey"
    FOREIGN KEY ("workspaceId", "bookId", "recombinationPlanId") REFERENCES "RecombinationPlan"("workspaceId", "bookId", "id")
    ON DELETE SET NULL ("recombinationPlanId") ON UPDATE CASCADE;
ALTER TABLE "InterviewSession" ADD CONSTRAINT "InterviewSession_workspaceId_bookId_patternStepId_fkey"
    FOREIGN KEY ("workspaceId", "bookId", "patternStepId") REFERENCES "RecombinationStep"("workspaceId", "bookId", "id")
    ON DELETE SET NULL ("patternStepId") ON UPDATE CASCADE;

-- A plan session is a SELECTION; a step session's slot is the plan's.
ALTER TABLE "InterviewSession" ADD CONSTRAINT "InterviewSession_pattern_shape"
    CHECK (
        ("recombinationPlanId" IS NULL OR "scope" = 'SELECTION')
        AND ("patternStepId" IS NULL OR "slotFromPlan")
    );

-- The BETWEEN slot: both neighbours, distinct; or, for a slot the plan defined, at most one of them NULL.
ALTER TABLE "InterviewSession" DROP CONSTRAINT "InterviewSession_slot_shape";
ALTER TABLE "InterviewSession" ADD CONSTRAINT "InterviewSession_slot_shape"
    CHECK (
        ("scope" = 'BETWEEN'
            AND "slotKind" IS NOT NULL
            AND (
                ("slotAfterElementId" IS NOT NULL AND "slotBeforeElementId" IS NOT NULL AND "slotAfterElementId" <> "slotBeforeElementId")
                OR ("slotFromPlan" AND ("slotAfterElementId" IS NULL) <> ("slotBeforeElementId" IS NULL))
            )
            AND ("slotAct" IS NULL OR ("slotAct" ~ '^[a-z][a-z0-9_]*$' AND char_length("slotAct") <= 64)))
        OR ("scope" <> 'BETWEEN'
            AND "slotKind" IS NULL AND "slotAfterElementId" IS NULL AND "slotBeforeElementId" IS NULL AND "slotAct" IS NULL
            AND NOT "slotFromPlan")
    );
