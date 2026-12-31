-- Phase 17.2 (D81, D82): THE PLAY INTERVIEW. Two more tables of the evidence room, under 17.1's rules: workspace-scoped,
-- no `bookId`, no key to a book's row or to the interview engine's tables; FORCE row-level security with
-- `workspace_isolation`, `superuser_bypass` and the room's RESTRICTIVE `evidence_room`; every word in a `sealed` column,
-- sealed with the study's own key; every other String column a code or an id, held to its shape by a CHECK.
--
--   EvidenceSession  one sitting: the part played, how long it runs, the day of the play.
--   EvidenceAsk      one question of a sitting, as it was shown, and the note its answer became.
--
-- The interview engine's `InterviewSession`, `Question` and `Answer` live in the design room and are read by its prompts:
-- nothing here writes them. This migration only adds (one unique index on `EvidenceUnit`, for the sitting's key to its
-- part, among it). A rollback leaves the tables where they are, empty in the hosted service.

-- CreateTable
CREATE TABLE "EvidenceSession" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "studyId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "unitId" TEXT,
    "lengthMode" TEXT NOT NULL,
    "questionsMax" INTEGER,
    "captured" DATE NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'OPEN',
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EvidenceSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvidenceAsk" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "studyId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "templateKey" TEXT NOT NULL,
    "sealed" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'ASKED',
    "itemId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EvidenceAsk_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceUnit_workspaceId_studyId_id_key" ON "EvidenceUnit"("workspaceId", "studyId", "id");

-- CreateIndex
CREATE INDEX "EvidenceSession_workspaceId_studyId_position_idx" ON "EvidenceSession"("workspaceId", "studyId", "position");

-- CreateIndex
CREATE INDEX "EvidenceSession_workspaceId_studyId_unitId_idx" ON "EvidenceSession"("workspaceId", "studyId", "unitId");

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceSession_workspaceId_studyId_id_key" ON "EvidenceSession"("workspaceId", "studyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceSession_studyId_position_key" ON "EvidenceSession"("studyId", "position");

-- CreateIndex
CREATE INDEX "EvidenceAsk_workspaceId_studyId_createdAt_idx" ON "EvidenceAsk"("workspaceId", "studyId", "createdAt");

-- CreateIndex
CREATE INDEX "EvidenceAsk_workspaceId_studyId_sessionId_position_idx" ON "EvidenceAsk"("workspaceId", "studyId", "sessionId", "position");

-- CreateIndex
CREATE INDEX "EvidenceAsk_workspaceId_studyId_itemId_idx" ON "EvidenceAsk"("workspaceId", "studyId", "itemId");

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceAsk_sessionId_position_key" ON "EvidenceAsk"("sessionId", "position");

-- AddForeignKey
ALTER TABLE "EvidenceSession" ADD CONSTRAINT "EvidenceSession_workspaceId_studyId_fkey" FOREIGN KEY ("workspaceId", "studyId") REFERENCES "EvidenceStudy"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceSession" ADD CONSTRAINT "EvidenceSession_workspaceId_studyId_unitId_fkey" FOREIGN KEY ("workspaceId", "studyId", "unitId") REFERENCES "EvidenceUnit"("workspaceId", "studyId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceAsk" ADD CONSTRAINT "EvidenceAsk_workspaceId_studyId_fkey" FOREIGN KEY ("workspaceId", "studyId") REFERENCES "EvidenceStudy"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceAsk" ADD CONSTRAINT "EvidenceAsk_workspaceId_studyId_sessionId_fkey" FOREIGN KEY ("workspaceId", "studyId", "sessionId") REFERENCES "EvidenceSession"("workspaceId", "studyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceAsk" ADD CONSTRAINT "EvidenceAsk_workspaceId_studyId_itemId_fkey" FOREIGN KEY ("workspaceId", "studyId", "itemId") REFERENCES "EvidenceItem"("workspaceId", "studyId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- ═══════════════════════════════════════════════════════════════════
-- What the columns may hold. The lists are `src/lib/game/evidence/vocabulary.ts`; `tests/unit/game/evidence-vocabulary.test.ts`
-- holds them equal.

ALTER TABLE "EvidenceAsk" ADD CONSTRAINT "EvidenceAsk_sealed_shape" CHECK ("sealed" LIKE 'ev1:%');

ALTER TABLE "EvidenceSession" ADD CONSTRAINT "EvidenceSession_length_known" CHECK ("lengthMode" IN ('QUESTIONS', 'UNTIL_STOPPED') AND (("lengthMode" = 'QUESTIONS' AND "questionsMax" BETWEEN 5 AND 30) OR ("lengthMode" = 'UNTIL_STOPPED' AND "questionsMax" IS NULL)));
ALTER TABLE "EvidenceSession" ADD CONSTRAINT "EvidenceSession_state_known" CHECK ("state" IN ('OPEN', 'STOPPED', 'DONE') AND ("state" = 'OPEN') = ("endedAt" IS NULL));
ALTER TABLE "EvidenceSession" ADD CONSTRAINT "EvidenceSession_position" CHECK ("position" >= 0);

ALTER TABLE "EvidenceAsk" ADD CONSTRAINT "EvidenceAsk_template_shape" CHECK ("templateKey" ~ '^[a-z][a-z0-9_]{0,31}(\.[a-z][a-z0-9_]{0,31})?$');
-- An answered question names the note its answer became, and no other question does.
ALTER TABLE "EvidenceAsk" ADD CONSTRAINT "EvidenceAsk_state_known" CHECK ("state" IN ('ASKED', 'ANSWERED', 'SKIPPED') AND ("state" = 'ANSWERED') = ("itemId" IS NOT NULL));
ALTER TABLE "EvidenceAsk" ADD CONSTRAINT "EvidenceAsk_position" CHECK ("position" >= 0);

-- ═══════════════════════════════════════════════════════════════════
-- What never changes. Keep the functions VOLATILE.

-- A question is shown once, in its words: what it was worded from and how it read never change, and an answered or
-- skipped one is not asked again. Only its note moves, to a correction of that note.
CREATE OR REPLACE FUNCTION evidence_ask_fixed() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF NEW."templateKey" IS DISTINCT FROM OLD."templateKey" OR NEW."sealed" IS DISTINCT FROM OLD."sealed" OR NEW."sessionId" IS DISTINCT FROM OLD."sessionId"
        OR NEW."position" IS DISTINCT FROM OLD."position" OR NEW."studyId" IS DISTINCT FROM OLD."studyId" OR NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId"
        OR (OLD."state" <> 'ASKED' AND NEW."state" IS DISTINCT FROM OLD."state") THEN
        RAISE EXCEPTION 'EVIDENCE_ASK_FIXED' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS evidence_ask_fixed ON "EvidenceAsk";
CREATE TRIGGER evidence_ask_fixed
    BEFORE UPDATE ON "EvidenceAsk"
    FOR EACH ROW EXECUTE FUNCTION evidence_ask_fixed();

-- A sitting that ended stays ended; its part, its length and its day never change.
CREATE OR REPLACE FUNCTION evidence_session_fixed() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF NEW."unitId" IS DISTINCT FROM OLD."unitId" OR NEW."lengthMode" IS DISTINCT FROM OLD."lengthMode" OR NEW."questionsMax" IS DISTINCT FROM OLD."questionsMax"
        OR NEW."captured" IS DISTINCT FROM OLD."captured" OR NEW."position" IS DISTINCT FROM OLD."position" OR NEW."studyId" IS DISTINCT FROM OLD."studyId"
        OR NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId" OR (OLD."state" <> 'OPEN' AND NEW."state" IS DISTINCT FROM OLD."state") THEN
        RAISE EXCEPTION 'EVIDENCE_SESSION_FIXED' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS evidence_session_fixed ON "EvidenceSession";
CREATE TRIGGER evidence_session_fixed
    BEFORE UPDATE ON "EvidenceSession"
    FOR EACH ROW EXECUTE FUNCTION evidence_session_fixed();

-- ═══════════════════════════════════════════════════════════════════
-- Row-level security: the workspace's, and the room's.

ALTER TABLE "EvidenceSession" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EvidenceSession" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "EvidenceSession";
CREATE POLICY workspace_isolation ON "EvidenceSession"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "EvidenceSession";
CREATE POLICY superuser_bypass ON "EvidenceSession" USING (current_setting('role') != 'app_user');
DROP POLICY IF EXISTS evidence_room ON "EvidenceSession";
CREATE POLICY evidence_room ON "EvidenceSession" AS RESTRICTIVE
    USING (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user')
    WITH CHECK (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user');

ALTER TABLE "EvidenceAsk" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EvidenceAsk" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "EvidenceAsk";
CREATE POLICY workspace_isolation ON "EvidenceAsk"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "EvidenceAsk";
CREATE POLICY superuser_bypass ON "EvidenceAsk" USING (current_setting('role') != 'app_user');
DROP POLICY IF EXISTS evidence_room ON "EvidenceAsk";
CREATE POLICY evidence_room ON "EvidenceAsk" AS RESTRICTIVE
    USING (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user')
    WITH CHECK (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user');
