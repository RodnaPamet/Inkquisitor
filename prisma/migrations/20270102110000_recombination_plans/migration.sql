-- Subphase 8.3 (D55, D63, D64): a book's recombination plans. The author lays catalogue patterns over the book, joined
-- by CHAIN or OVERLAY, binds the plan's roles to elements and its steps to beats; the composition is held as codes in
-- these rows (src/lib/patterns/plans/compose.ts), and the check is computed on read and never stored. Nothing here
-- writes the bible (proposals are 8.4's).
--
-- HELD HERE AS WELL AS IN THE USECASE:
--   * every child names its plan through (workspaceId, bookId, planId), so it is of its plan's book;
--   * a role's element and a step's beat are of the book (same-book composite keys), and deleting either sets ONLY that
--     column NULL (`SET NULL ("elementId")`, `SET NULL ("beatId")`), flagging the row (`elementLost`, `beatLost`);
--   * a role's element is of one of the role's kinds, a step's beat a PLOT_BEAT (AFTER triggers, so row-level security
--     refuses another workspace's row first);
--   * every change to a child bumps the plan's version, a cascade's SET NULL included, so an open page is refused;
--   * a pattern's pin is written once: a re-pin deletes the row and inserts its successor.
-- CreateTable
CREATE TABLE "RecombinationPlan" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "planTitle" TEXT NOT NULL,
    "planNotes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT,
    "editedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecombinationPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecombinationPlanPattern" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "patternKey" TEXT NOT NULL,
    "pin" TEXT NOT NULL,
    "operator" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecombinationPlanPattern_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecombinationRole" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "roleKey" TEXT NOT NULL,
    "kinds" TEXT[],
    "elementId" TEXT,
    "elementLost" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecombinationRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecombinationRoleSource" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "patternRole" TEXT NOT NULL,

    CONSTRAINT "RecombinationRoleSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecombinationStep" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "stepKey" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "move" TEXT NOT NULL,
    "slots" JSONB NOT NULL,
    "rank" INTEGER NOT NULL,
    "beatId" TEXT,
    "beatLost" BOOLEAN NOT NULL DEFAULT false,
    "skipped" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecombinationStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecombinationConstraint" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "constraintKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "a" TEXT,
    "b" TEXT,
    "orderScale" TEXT,
    "tie" TEXT,
    "inner" JSONB,
    "origin" TEXT,

    CONSTRAINT "RecombinationConstraint_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RecombinationPlan_workspaceId_bookId_createdAt_idx" ON "RecombinationPlan"("workspaceId", "bookId", "createdAt");

-- CreateIndex
CREATE INDEX "RecombinationPlan_createdById_idx" ON "RecombinationPlan"("createdById");

-- CreateIndex
CREATE INDEX "RecombinationPlan_workspaceId_editedById_updatedAt_idx" ON "RecombinationPlan"("workspaceId", "editedById", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "RecombinationPlan_workspaceId_bookId_id_key" ON "RecombinationPlan"("workspaceId", "bookId", "id");

-- CreateIndex
CREATE INDEX "RecombinationPlanPattern_workspaceId_bookId_planId_idx" ON "RecombinationPlanPattern"("workspaceId", "bookId", "planId");

-- CreateIndex
CREATE UNIQUE INDEX "RecombinationPlanPattern_planId_position_key" ON "RecombinationPlanPattern"("planId", "position");

-- CreateIndex
CREATE INDEX "RecombinationRole_workspaceId_bookId_planId_idx" ON "RecombinationRole"("workspaceId", "bookId", "planId");

-- CreateIndex
CREATE INDEX "RecombinationRole_bookId_elementId_idx" ON "RecombinationRole"("bookId", "elementId");

-- CreateIndex
CREATE UNIQUE INDEX "RecombinationRole_planId_roleKey_key" ON "RecombinationRole"("planId", "roleKey");

-- CreateIndex
CREATE UNIQUE INDEX "RecombinationRole_workspaceId_bookId_id_key" ON "RecombinationRole"("workspaceId", "bookId", "id");

-- CreateIndex
CREATE INDEX "RecombinationRoleSource_workspaceId_bookId_roleId_idx" ON "RecombinationRoleSource"("workspaceId", "bookId", "roleId");

-- CreateIndex
CREATE UNIQUE INDEX "RecombinationRoleSource_roleId_position_patternRole_key" ON "RecombinationRoleSource"("roleId", "position", "patternRole");

-- CreateIndex
CREATE INDEX "RecombinationStep_workspaceId_bookId_planId_idx" ON "RecombinationStep"("workspaceId", "bookId", "planId");

-- CreateIndex
CREATE INDEX "RecombinationStep_bookId_beatId_idx" ON "RecombinationStep"("bookId", "beatId");

-- CreateIndex
CREATE UNIQUE INDEX "RecombinationStep_planId_stepKey_key" ON "RecombinationStep"("planId", "stepKey");

-- CreateIndex
CREATE INDEX "RecombinationConstraint_workspaceId_bookId_planId_idx" ON "RecombinationConstraint"("workspaceId", "bookId", "planId");

-- CreateIndex
CREATE UNIQUE INDEX "RecombinationConstraint_planId_constraintKey_key" ON "RecombinationConstraint"("planId", "constraintKey");

-- AddForeignKey
ALTER TABLE "RecombinationPlan" ADD CONSTRAINT "RecombinationPlan_workspaceId_bookId_fkey" FOREIGN KEY ("workspaceId", "bookId") REFERENCES "Book"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecombinationPlan" ADD CONSTRAINT "RecombinationPlan_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecombinationPlan" ADD CONSTRAINT "RecombinationPlan_editedById_fkey" FOREIGN KEY ("editedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecombinationPlanPattern" ADD CONSTRAINT "RecombinationPlanPattern_workspaceId_bookId_planId_fkey" FOREIGN KEY ("workspaceId", "bookId", "planId") REFERENCES "RecombinationPlan"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecombinationRole" ADD CONSTRAINT "RecombinationRole_workspaceId_bookId_planId_fkey" FOREIGN KEY ("workspaceId", "bookId", "planId") REFERENCES "RecombinationPlan"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecombinationRole" ADD CONSTRAINT "RecombinationRole_bookId_elementId_fkey" FOREIGN KEY ("bookId", "elementId") REFERENCES "BibleElement"("bookId", "id") ON DELETE SET NULL ("elementId") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecombinationRoleSource" ADD CONSTRAINT "RecombinationRoleSource_workspaceId_bookId_roleId_fkey" FOREIGN KEY ("workspaceId", "bookId", "roleId") REFERENCES "RecombinationRole"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecombinationStep" ADD CONSTRAINT "RecombinationStep_workspaceId_bookId_planId_fkey" FOREIGN KEY ("workspaceId", "bookId", "planId") REFERENCES "RecombinationPlan"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecombinationStep" ADD CONSTRAINT "RecombinationStep_bookId_beatId_fkey" FOREIGN KEY ("bookId", "beatId") REFERENCES "BibleElement"("bookId", "id") ON DELETE SET NULL ("beatId") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecombinationConstraint" ADD CONSTRAINT "RecombinationConstraint_workspaceId_bookId_planId_fkey" FOREIGN KEY ("workspaceId", "bookId", "planId") REFERENCES "RecombinationPlan"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ═══════════════════════════════════════════════════════════════════
-- What the columns may hold. (`PLAN_OPERATORS`, `PLAN_PATTERNS_MAX`, `ROLE_KINDS`: src/lib/patterns/plans/compose.ts,
-- src/lib/patterns/vocabulary.ts.)

ALTER TABLE "RecombinationPlan" ADD CONSTRAINT "RecombinationPlan_version_positive" CHECK ("version" >= 1);
ALTER TABLE "RecombinationPlanPattern" ADD CONSTRAINT "RecombinationPlanPattern_position_bounds" CHECK ("position" BETWEEN 1 AND 6);
ALTER TABLE "RecombinationPlanPattern" ADD CONSTRAINT "RecombinationPlanPattern_operator_shape"
    CHECK (CASE WHEN "position" = 1 THEN "operator" IS NULL ELSE "operator" IN ('CHAIN', 'OVERLAY') END);
ALTER TABLE "RecombinationPlanPattern" ADD CONSTRAINT "RecombinationPlanPattern_pin_shape"
    CHECK ("patternKey" ~ '^[A-Z][A-Za-z0-9]{0,47}$' AND "pin" ~ '^[A-Z][A-Za-z0-9]{0,47}@sha256:[0-9a-f]{64}$' AND split_part("pin", '@', 1) = "patternKey");
ALTER TABLE "RecombinationRole" ADD CONSTRAINT "RecombinationRole_key_shape" CHECK ("roleKey" ~ '^p[1-6]:[a-z][a-z0-9_]{0,31}$');
ALTER TABLE "RecombinationRole" ADD CONSTRAINT "RecombinationRole_kinds_known"
    CHECK (cardinality("kinds") BETWEEN 1 AND 6 AND "kinds" <@ ARRAY['CHARACTER', 'FACTION', 'SETTING', 'OBJECT', 'WORLD_RULE', 'TIMELINE_EVENT']::text[]);
ALTER TABLE "RecombinationRoleSource" ADD CONSTRAINT "RecombinationRoleSource_shape" CHECK ("position" BETWEEN 1 AND 6 AND "patternRole" ~ '^[a-z][a-z0-9_]{0,31}$');
ALTER TABLE "RecombinationStep" ADD CONSTRAINT "RecombinationStep_key_shape"
    CHECK ("stepKey" ~ '^p[1-6]:[a-z][a-z0-9_]{0,31}$' AND "position" BETWEEN 1 AND 6 AND "rank" BETWEEN 0 AND 59 AND jsonb_typeof("slots") = 'object');
-- A skipped step is realized by no beat: skipping is the author's choice to leave it out.
ALTER TABLE "RecombinationStep" ADD CONSTRAINT "RecombinationStep_skipped_unrealized" CHECK (NOT ("skipped" AND "beatId" IS NOT NULL));
ALTER TABLE "RecombinationConstraint" ADD CONSTRAINT "RecombinationConstraint_shape"
    CHECK (
        "constraintKey" ~ '^k[0-9]{1,4}$'
        AND CASE "kind"
            WHEN 'BEFORE' THEN "a" IS NOT NULL AND "b" IS NOT NULL AND "orderScale" IN ('STORY', 'TELLING') AND "origin" IN ('PATTERN', 'CHAIN') AND "tie" IS NULL
            WHEN 'DISTINCT' THEN "a" IS NOT NULL AND "b" IS NOT NULL AND "orderScale" IS NULL AND "tie" IS NULL AND "origin" IS NULL
            WHEN 'SAME' THEN "a" IS NOT NULL AND "b" IS NOT NULL AND "orderScale" IS NULL AND "tie" IS NULL AND "origin" IS NULL
            WHEN 'INSIDE' THEN "a" IS NOT NULL AND "b" IS NOT NULL AND "orderScale" IS NULL AND "tie" IS NULL AND "origin" IS NULL
            WHEN 'TIE' THEN "a" IS NOT NULL AND "b" IS NOT NULL AND "tie" ~ '^[A-Z][A-Z_]{0,47}$' AND "orderScale" IS NULL AND "origin" IS NULL
            WHEN 'NOT' THEN "inner" IS NOT NULL AND "a" IS NULL AND "b" IS NULL AND "orderScale" IS NULL AND "tie" IS NULL AND "origin" IS NULL
            WHEN 'NOT_BETWEEN' THEN "orderScale" IS NULL AND "tie" IS NULL AND "origin" IS NULL
            ELSE false
        END
    );

-- ═══════════════════════════════════════════════════════════════════
-- A role's element is of one of its kinds, a step's beat a PLOT_BEAT, each of the row's own book. AFTER, so row-level
-- security refuses another workspace's row first (the 5.1 kind triggers' shape). Keep the functions VOLATILE.

CREATE OR REPLACE FUNCTION recombination_role_element_kind() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF NEW."elementId" IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM "BibleElement" e WHERE e."id" = NEW."elementId" AND e."bookId" = NEW."bookId" AND e."kind"::text = ANY (NEW."kinds")) THEN
        RAISE EXCEPTION 'RECOMBINATION_ROLE_KIND: a role is bound to an element of its own book and of one of its kinds' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS recombination_role_element_kind ON "RecombinationRole";
CREATE TRIGGER recombination_role_element_kind AFTER INSERT OR UPDATE OF "elementId", "kinds" ON "RecombinationRole"
    FOR EACH ROW EXECUTE FUNCTION recombination_role_element_kind();

CREATE OR REPLACE FUNCTION recombination_step_beat_kind() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF NEW."beatId" IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM "BibleElement" e WHERE e."id" = NEW."beatId" AND e."bookId" = NEW."bookId" AND e."kind"::text = 'PLOT_BEAT') THEN
        RAISE EXCEPTION 'RECOMBINATION_STEP_BEAT: a step is realized by a beat of its own book' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS recombination_step_beat_kind ON "RecombinationStep";
CREATE TRIGGER recombination_step_beat_kind AFTER INSERT OR UPDATE OF "beatId" ON "RecombinationStep"
    FOR EACH ROW EXECUTE FUNCTION recombination_step_beat_kind();

-- A binding or a beat lost to its element's deletion says so. The deletion's SET NULL runs inside the foreign key's own
-- trigger, so it is told from the author's unbinding by the trigger depth: at depth 1 the author's own statement
-- changed it (the flag clears), deeper it is the cascade (the flag is set). Setting a new element or beat clears it.
CREATE OR REPLACE FUNCTION recombination_binding_lost() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF TG_TABLE_NAME = 'RecombinationRole' THEN
        IF NEW."elementId" IS DISTINCT FROM OLD."elementId" THEN
            NEW."elementLost" := (NEW."elementId" IS NULL AND OLD."elementId" IS NOT NULL AND pg_trigger_depth() > 1);
        END IF;
    ELSE
        IF NEW."beatId" IS DISTINCT FROM OLD."beatId" THEN
            NEW."beatLost" := (NEW."beatId" IS NULL AND OLD."beatId" IS NOT NULL AND pg_trigger_depth() > 1);
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS recombination_role_binding_lost ON "RecombinationRole";
CREATE TRIGGER recombination_role_binding_lost BEFORE UPDATE OF "elementId" ON "RecombinationRole"
    FOR EACH ROW EXECUTE FUNCTION recombination_binding_lost();
DROP TRIGGER IF EXISTS recombination_step_binding_lost ON "RecombinationStep";
CREATE TRIGGER recombination_step_binding_lost BEFORE UPDATE OF "beatId" ON "RecombinationStep"
    FOR EACH ROW EXECUTE FUNCTION recombination_binding_lost();

-- Every change to a plan's rows bumps its version, a cascade's SET NULL included. A statement-level trigger would not
-- know the plan; this row-level one bumps once per row, which is only ever more than the page's one expected version.
CREATE OR REPLACE FUNCTION recombination_plan_bump() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
DECLARE
    plan_id text;
BEGIN
    IF TG_TABLE_NAME = 'RecombinationRoleSource' THEN
        SELECT r."planId" INTO plan_id FROM "RecombinationRole" r WHERE r."id" = COALESCE(NEW."roleId", OLD."roleId");
    ELSIF TG_OP = 'DELETE' THEN
        plan_id := OLD."planId";
    ELSE
        plan_id := NEW."planId";
    END IF;
    IF plan_id IS NOT NULL THEN
        -- The version only: `updatedAt` and `editedById` are the author's edit (the usecase stamps them), and a
        -- cascade from an element's deletion is nobody's edit of the plan.
        UPDATE "RecombinationPlan" SET "version" = "version" + 1 WHERE "id" = plan_id;
    END IF;
    RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS recombination_plan_pattern_bump ON "RecombinationPlanPattern";
CREATE TRIGGER recombination_plan_pattern_bump AFTER INSERT OR UPDATE OR DELETE ON "RecombinationPlanPattern" FOR EACH ROW EXECUTE FUNCTION recombination_plan_bump();
DROP TRIGGER IF EXISTS recombination_role_bump ON "RecombinationRole";
CREATE TRIGGER recombination_role_bump AFTER INSERT OR UPDATE OR DELETE ON "RecombinationRole" FOR EACH ROW EXECUTE FUNCTION recombination_plan_bump();
DROP TRIGGER IF EXISTS recombination_step_bump ON "RecombinationStep";
CREATE TRIGGER recombination_step_bump AFTER INSERT OR UPDATE OR DELETE ON "RecombinationStep" FOR EACH ROW EXECUTE FUNCTION recombination_plan_bump();
DROP TRIGGER IF EXISTS recombination_constraint_bump ON "RecombinationConstraint";
CREATE TRIGGER recombination_constraint_bump AFTER INSERT OR UPDATE OR DELETE ON "RecombinationConstraint" FOR EACH ROW EXECUTE FUNCTION recombination_plan_bump();

-- A pattern's pin is written once: nothing of the row changes after its insert (a re-pin replaces the row).
CREATE OR REPLACE FUNCTION recombination_plan_pattern_fixed() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    RAISE EXCEPTION 'RECOMBINATION_PIN_FIXED: a pinned pattern does not change; a re-pin replaces it' USING ERRCODE = 'P0001';
END;
$$;
DROP TRIGGER IF EXISTS recombination_plan_pattern_fixed ON "RecombinationPlanPattern";
CREATE TRIGGER recombination_plan_pattern_fixed BEFORE UPDATE ON "RecombinationPlanPattern"
    FOR EACH ROW EXECUTE FUNCTION recombination_plan_pattern_fixed();

-- ═══════════════════════════════════════════════════════════════════
-- Row-level security: every table is the workspace's and of one book.

ALTER TABLE "RecombinationPlan" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RecombinationPlan" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "RecombinationPlan";
CREATE POLICY workspace_isolation ON "RecombinationPlan"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "RecombinationPlan";
CREATE POLICY superuser_bypass ON "RecombinationPlan" USING (current_setting('role') != 'app_user');
DROP POLICY IF EXISTS book_scope ON "RecombinationPlan";
CREATE POLICY book_scope ON "RecombinationPlan" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');

ALTER TABLE "RecombinationPlanPattern" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RecombinationPlanPattern" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "RecombinationPlanPattern";
CREATE POLICY workspace_isolation ON "RecombinationPlanPattern"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "RecombinationPlanPattern";
CREATE POLICY superuser_bypass ON "RecombinationPlanPattern" USING (current_setting('role') != 'app_user');
DROP POLICY IF EXISTS book_scope ON "RecombinationPlanPattern";
CREATE POLICY book_scope ON "RecombinationPlanPattern" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');

ALTER TABLE "RecombinationRole" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RecombinationRole" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "RecombinationRole";
CREATE POLICY workspace_isolation ON "RecombinationRole"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "RecombinationRole";
CREATE POLICY superuser_bypass ON "RecombinationRole" USING (current_setting('role') != 'app_user');
DROP POLICY IF EXISTS book_scope ON "RecombinationRole";
CREATE POLICY book_scope ON "RecombinationRole" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');

ALTER TABLE "RecombinationRoleSource" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RecombinationRoleSource" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "RecombinationRoleSource";
CREATE POLICY workspace_isolation ON "RecombinationRoleSource"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "RecombinationRoleSource";
CREATE POLICY superuser_bypass ON "RecombinationRoleSource" USING (current_setting('role') != 'app_user');
DROP POLICY IF EXISTS book_scope ON "RecombinationRoleSource";
CREATE POLICY book_scope ON "RecombinationRoleSource" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');

ALTER TABLE "RecombinationStep" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RecombinationStep" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "RecombinationStep";
CREATE POLICY workspace_isolation ON "RecombinationStep"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "RecombinationStep";
CREATE POLICY superuser_bypass ON "RecombinationStep" USING (current_setting('role') != 'app_user');
DROP POLICY IF EXISTS book_scope ON "RecombinationStep";
CREATE POLICY book_scope ON "RecombinationStep" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');

ALTER TABLE "RecombinationConstraint" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RecombinationConstraint" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "RecombinationConstraint";
CREATE POLICY workspace_isolation ON "RecombinationConstraint"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "RecombinationConstraint";
CREATE POLICY superuser_bypass ON "RecombinationConstraint" USING (current_setting('role') != 'app_user');
DROP POLICY IF EXISTS book_scope ON "RecombinationConstraint";
CREATE POLICY book_scope ON "RecombinationConstraint" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
