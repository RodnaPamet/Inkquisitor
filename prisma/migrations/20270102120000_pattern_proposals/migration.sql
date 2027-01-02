-- Subphase 8.4 (deploy 2 of 2; D55, D62): the structure a story plan proposes, and the first writer of a PATTERN
-- version. A proposal is made by code from the plan's gaps and thread moves, holds codes and ids only, and is decided
-- once, by the author, one at a time (src/app-layer/usecases/pattern-proposals.ts).
--
-- HELD HERE AS WELL AS IN THE USECASE:
--   * a proposal is of its plan's book, and its step and role are of that plan's book (same-book composite keys):
--     deleting the plan, the step or the role deletes it;
--   * what a kind carries, and nothing else (CHECK `PatternProposal_kind_shape`);
--   * at most one pending a kind and target on a plan (the partial unique index);
--   * decided once: PENDING to ACCEPTED or REJECTED, only the decision's columns moving (trigger);
--   * a PATTERN version names a step of its own book (AFTER INSERT triggers on both version tables). The step id has
--     no foreign key: the version outlives the plan.

-- CreateTable
CREATE TABLE "PatternProposal" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "targetKey" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "stepId" TEXT NOT NULL,
    "roleId" TEXT,
    "pin" TEXT NOT NULL,
    "beatFunction" TEXT,
    "act" TEXT,
    "slotAfterId" TEXT,
    "slotBeforeId" TEXT,
    "elementKind" TEXT,
    "relationType" TEXT,
    "fromElementId" TEXT,
    "toElementId" TEXT,
    "threadKind" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdEntityId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PatternProposal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PatternProposal_workspaceId_bookId_planId_createdAt_idx" ON "PatternProposal"("workspaceId", "bookId", "planId", "createdAt");

-- CreateIndex
CREATE INDEX "PatternProposal_planId_kind_targetKey_idx" ON "PatternProposal"("planId", "kind", "targetKey");

-- CreateIndex
CREATE INDEX "PatternProposal_workspaceId_bookId_stepId_idx" ON "PatternProposal"("workspaceId", "bookId", "stepId");

-- CreateIndex
CREATE INDEX "PatternProposal_workspaceId_bookId_roleId_idx" ON "PatternProposal"("workspaceId", "bookId", "roleId");

-- CreateIndex
CREATE INDEX "PatternProposal_decidedById_idx" ON "PatternProposal"("decidedById");

-- CreateIndex
CREATE UNIQUE INDEX "RecombinationStep_workspaceId_bookId_id_key" ON "RecombinationStep"("workspaceId", "bookId", "id");

-- One pending a kind and target on a plan (Prisma cannot spell a partial index: never add a @@unique for it).
CREATE UNIQUE INDEX "PatternProposal_one_pending_key" ON "PatternProposal"("planId", "kind", "targetKey") WHERE "status" = 'PENDING';

-- AddForeignKey
ALTER TABLE "PatternProposal" ADD CONSTRAINT "PatternProposal_workspaceId_bookId_planId_fkey" FOREIGN KEY ("workspaceId", "bookId", "planId") REFERENCES "RecombinationPlan"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PatternProposal" ADD CONSTRAINT "PatternProposal_workspaceId_bookId_stepId_fkey" FOREIGN KEY ("workspaceId", "bookId", "stepId") REFERENCES "RecombinationStep"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PatternProposal" ADD CONSTRAINT "PatternProposal_workspaceId_bookId_roleId_fkey" FOREIGN KEY ("workspaceId", "bookId", "roleId") REFERENCES "RecombinationRole"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PatternProposal" ADD CONSTRAINT "PatternProposal_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ═══════════════════════════════════════════════════════════════════
-- What the columns may hold (`PATTERN_PROPOSAL_KINDS`: src/lib/patterns/plans/proposals.ts; `THREAD_KINDS`:
-- src/lib/continuity/vocabulary.ts; `ROLE_KINDS`: src/lib/patterns/vocabulary.ts).

ALTER TABLE "PatternProposal" ADD CONSTRAINT "PatternProposal_codes"
    CHECK (
        "fingerprint" ~ '^[0-9a-f]{64}$'
        AND "pin" ~ '^[A-Z][A-Za-z0-9]{0,47}@sha256:[0-9a-f]{64}$'
        AND "status" IN ('PENDING', 'ACCEPTED', 'REJECTED')
    );
ALTER TABLE "PatternProposal" ADD CONSTRAINT "PatternProposal_kind_shape"
    CHECK (
        CASE "kind"
            WHEN 'NEW_BEAT' THEN "targetKey" ~ '^p[1-6]:[a-z][a-z0-9_]{0,31}$' AND "roleId" IS NULL
                AND "beatFunction" ~ '^[a-z][a-z0-9_]{0,63}$' AND ("act" IS NULL OR "act" ~ '^[a-z0-9][a-z0-9_]{0,63}$')
                AND "elementKind" IS NULL AND "relationType" IS NULL AND "fromElementId" IS NULL AND "toElementId" IS NULL AND "threadKind" IS NULL
            WHEN 'NEW_ELEMENT' THEN "targetKey" ~ '^p[1-6]:[a-z][a-z0-9_]{0,31}$' AND "roleId" IS NOT NULL
                AND "elementKind" IN ('CHARACTER', 'FACTION', 'SETTING', 'OBJECT', 'WORLD_RULE', 'TIMELINE_EVENT')
                AND "beatFunction" IS NULL AND "act" IS NULL AND "slotAfterId" IS NULL AND "slotBeforeId" IS NULL
                AND "relationType" IS NULL AND "fromElementId" IS NULL AND "toElementId" IS NULL AND "threadKind" IS NULL
            WHEN 'NEW_RELATION' THEN "targetKey" ~ '^k[0-9]{1,4}$' AND "roleId" IS NULL
                AND "relationType" ~ '^[a-z][a-z0-9_]{0,63}$' AND "fromElementId" IS NOT NULL AND "toElementId" IS NOT NULL AND "fromElementId" <> "toElementId"
                AND "beatFunction" IS NULL AND "act" IS NULL AND "slotAfterId" IS NULL AND "slotBeforeId" IS NULL AND "elementKind" IS NULL AND "threadKind" IS NULL
            WHEN 'NEW_THREAD' THEN "targetKey" ~ '^p[1-6]:[a-z][a-z0-9_]{0,31}$' AND "roleId" IS NULL
                AND "threadKind" IN ('PROMISE', 'CLUE', 'OPEN_QUESTION')
                AND "beatFunction" IS NULL AND "act" IS NULL AND "slotAfterId" IS NULL AND "slotBeforeId" IS NULL
                AND "elementKind" IS NULL AND "relationType" IS NULL AND "fromElementId" IS NULL AND "toElementId" IS NULL
            ELSE false
        END
    );
-- A pending proposal carries no decision; a decided one its time, and an accepted one what it made.
ALTER TABLE "PatternProposal" ADD CONSTRAINT "PatternProposal_decision_shape"
    CHECK (
        CASE "status"
            WHEN 'PENDING' THEN "decidedAt" IS NULL AND "decidedById" IS NULL AND "createdEntityId" IS NULL
            WHEN 'ACCEPTED' THEN "decidedAt" IS NOT NULL AND "createdEntityId" IS NOT NULL
            ELSE "decidedAt" IS NOT NULL AND "createdEntityId" IS NULL
        END
    );

-- ═══════════════════════════════════════════════════════════════════
-- Decided once. Nothing of a proposal changes but its decision, made once from PENDING; after it, only an account's
-- deletion clearing who decided (the foreign key's SET NULL). Keep the function VOLATILE.
CREATE OR REPLACE FUNCTION pattern_proposal_decided_once() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF (to_jsonb(NEW) - 'status' - 'decidedById' - 'decidedAt' - 'createdEntityId') IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'decidedById' - 'decidedAt' - 'createdEntityId') THEN
        RAISE EXCEPTION 'PATTERN_PROPOSAL_FIXED: a proposal does not change; it is accepted or rejected' USING ERRCODE = 'P0001';
    END IF;
    IF OLD."status" <> 'PENDING' THEN
        IF NEW."status" = OLD."status" AND NEW."decidedAt" IS NOT DISTINCT FROM OLD."decidedAt" AND NEW."createdEntityId" IS NOT DISTINCT FROM OLD."createdEntityId"
            AND NEW."decidedById" IS NULL THEN
            RETURN NEW;
        END IF;
        RAISE EXCEPTION 'PATTERN_PROPOSAL_DECIDED: a proposal is decided once' USING ERRCODE = 'P0001';
    END IF;
    IF NEW."status" NOT IN ('ACCEPTED', 'REJECTED') THEN
        RAISE EXCEPTION 'PATTERN_PROPOSAL_DECIDED: a pending proposal moves only to a decision' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS pattern_proposal_decided_once ON "PatternProposal";
CREATE TRIGGER pattern_proposal_decided_once BEFORE UPDATE ON "PatternProposal"
    FOR EACH ROW EXECUTE FUNCTION pattern_proposal_decided_once();

-- ═══════════════════════════════════════════════════════════════════
-- A PATTERN version names a step of its own book (D55). AFTER, so row-level security refuses another workspace's row
-- first; a step of another book, or none, refuses the version. Only at insert: the version outlives the plan.
CREATE OR REPLACE FUNCTION bible_version_pattern_step_of_book() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF NEW."sourcePatternStepId" IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM "RecombinationStep" s WHERE s."id" = NEW."sourcePatternStepId" AND s."bookId" = NEW."bookId" AND s."workspaceId" = NEW."workspaceId") THEN
        RAISE EXCEPTION 'PATTERN_STEP_OF_BOOK: a PATTERN version names a plan step of its own book' USING ERRCODE = 'P0001';
    END IF;
    RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS bible_entry_version_pattern_step ON "BibleEntryVersion";
CREATE TRIGGER bible_entry_version_pattern_step AFTER INSERT ON "BibleEntryVersion"
    FOR EACH ROW EXECUTE FUNCTION bible_version_pattern_step_of_book();
DROP TRIGGER IF EXISTS bible_relation_version_pattern_step ON "BibleRelationVersion";
CREATE TRIGGER bible_relation_version_pattern_step AFTER INSERT ON "BibleRelationVersion"
    FOR EACH ROW EXECUTE FUNCTION bible_version_pattern_step_of_book();

-- ═══════════════════════════════════════════════════════════════════
-- Row-level security: the workspace's, and of one book.

ALTER TABLE "PatternProposal" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PatternProposal" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "PatternProposal";
CREATE POLICY workspace_isolation ON "PatternProposal"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "PatternProposal";
CREATE POLICY superuser_bypass ON "PatternProposal" USING (current_setting('role') != 'app_user');
DROP POLICY IF EXISTS book_scope ON "PatternProposal";
CREATE POLICY book_scope ON "PatternProposal" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
