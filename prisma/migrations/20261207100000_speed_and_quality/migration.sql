-- Phase 5.H-b: speed and quality (roadmap 5.H items 1–3, D36, D37; issues #73, #75, #77, #69).
--
--   ProseUsefulnessReview  the owner's overrule of the usefulness rubric's label for one finding of the frozen sample
--                          (public-domain text: the row holds the finding's key and a label, never text)
--   User.deletionRequestedAt  an account's own deletion request (#77 item 2): honoured by whichever workspace purge
--                          removes its last membership
--   StoryFactProposal      a settlement's time is the DATABASE's clock (#75 item 6): `settledAt`, newly set by app_user,
--                          is stamped now() whatever the job's clock said

-- ═══ ProseUsefulnessReview ═════════════════════════════════════════════════════════════════════════════════════════

CREATE TABLE "ProseUsefulnessReview" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "sampleKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProseUsefulnessReview_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ProseUsefulnessReview_workspaceId_idx" ON "ProseUsefulnessReview"("workspaceId");

CREATE UNIQUE INDEX "ProseUsefulnessReview_workspaceId_sampleKey_key" ON "ProseUsefulnessReview"("workspaceId", "sampleKey");

ALTER TABLE "ProseUsefulnessReview" ADD CONSTRAINT "ProseUsefulnessReview_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A key is a corpus finding's (`hound#3:filter-words:120:123`), never text; a label one of two.
ALTER TABLE "ProseUsefulnessReview" ADD CONSTRAINT "ProseUsefulnessReview_key_shape"
    CHECK ("sampleKey" ~ '^[a-z]+(-[a-z]+)*#[0-9]{1,4}:[a-z]+(-[a-z]+)*:[0-9]{1,7}:[0-9]{1,7}$' AND length("sampleKey") <= 120);
ALTER TABLE "ProseUsefulnessReview" ADD CONSTRAINT "ProseUsefulnessReview_label"
    CHECK ("label" IN ('USEFUL', 'NOT_USEFUL'));

ALTER TABLE "ProseUsefulnessReview" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProseUsefulnessReview" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "ProseUsefulnessReview";
CREATE POLICY workspace_isolation ON "ProseUsefulnessReview"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "ProseUsefulnessReview";
CREATE POLICY superuser_bypass ON "ProseUsefulnessReview"
    USING (current_setting('role') != 'app_user');

-- ═══ User.deletionRequestedAt ═════════════════════════════════════════════════════════════════════════════════════
-- No grant to app_user: the request is written by the deletion usecase and read by the purge, both outside row-level
-- security as the owning role (app_user reads only id, name and email of a user).

ALTER TABLE "User" ADD COLUMN "deletionRequestedAt" TIMESTAMP(3);

-- ═══ A settlement is stamped by the database's clock ═══════════════════════════════════════════════════════════════
-- `settledAt` is written once (the draft-mismatch write-once trigger refuses moving it). For app_user, a newly set
-- `settledAt` is now() — the "recently resolved" window already reads the database's clock, so the stamp it is read
-- against is the database's too. The owning role (tests backdating a settlement) is left alone.

CREATE OR REPLACE FUNCTION story_fact_proposal_settled_at_is_now() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF current_setting('role') <> 'app_user' OR NEW."settledAt" IS NULL OR OLD."settledAt" IS NOT NULL THEN
        RETURN NEW;
    END IF;
    NEW."settledAt" := (now() AT TIME ZONE 'UTC');
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS story_fact_proposal_settled_at_is_now ON "StoryFactProposal";
CREATE TRIGGER story_fact_proposal_settled_at_is_now
    BEFORE UPDATE OF "settledAt" ON "StoryFactProposal"
    FOR EACH ROW EXECUTE FUNCTION story_fact_proposal_settled_at_is_now();
