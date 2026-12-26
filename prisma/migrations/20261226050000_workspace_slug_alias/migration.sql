-- collab-1 (audit A-118). A slug is in every path, so it reaches the request log's `route`, the span's
-- `http.route`, Sentry's route tag and the return addresses handed to Stripe. Since A-118 provisioning gives a new
-- workspace a NEUTRAL slug (`workspace-<6 hex>`, `PROVISIONED_SLUG_BASE`); a workspace provisioned before it kept the
-- slug its owner's name gave it (`ada-quill-s-workspace`). This migration renames every such workspace to a neutral
-- slug and keeps the old one as its ALIAS (`WorkspaceSlugAlias`), so an old link, bookmark or Stripe return address
-- still reaches it: the gate admits the session's claim of the alias, `findForGate` resolves it, and the workspace
-- layout moves the browser to the new address.
--
-- NEUTRAL is `^workspace(-[0-9a-f]{6})?$`: what provisioning makes, and what slugify's fallback made before A-118
-- (`workspace`, suffixed when taken). Every other slug was built from a name. An alias is never neutral (CHECK), and
-- every slug is (trigger `workspace_slug_neutral`, below), so an alias can never name another workspace.
--
-- READABLE BY THE RELEASE BEFORE IT (docs/deployment.md, "Releasing"): that release reads a slug as a value and never
-- the alias table, so a rollback serves every workspace at its new address (an old link then reaches /no-workspace,
-- whose Home goes to the workspace). The trigger REWRITES a name-derived slug that an older release still provisions
-- during the roll (or after a rollback) instead of refusing it, so its sign-ups keep working and get a neutral slug.

-- CreateTable
CREATE TABLE "WorkspaceSlugAlias" (
    "slug" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkspaceSlugAlias_pkey" PRIMARY KEY ("slug")
);

-- CreateIndex
CREATE UNIQUE INDEX "WorkspaceSlugAlias_workspaceId_key" ON "WorkspaceSlugAlias"("workspaceId");

-- AddForeignKey
ALTER TABLE "WorkspaceSlugAlias" ADD CONSTRAINT "WorkspaceSlugAlias_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- An alias is a name-derived slug, never a neutral one: the neutral shape is every slug's.
ALTER TABLE "WorkspaceSlugAlias" ADD CONSTRAINT "WorkspaceSlugAlias_not_neutral" CHECK ("slug" !~ '^workspace(-[0-9a-f]{6})?$');

-- ─── Grants ────────────────────────────────────────────────────────────

-- Read before any workspace context exists (the gate's lookup, the session's claims) and written only by this
-- migration, both as the owning role. app_user may read its own workspace's alias (the policy below) and write none.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE "WorkspaceSlugAlias" FROM app_user;

-- ─── Row-level security ────────────────────────────────────────────────

ALTER TABLE "WorkspaceSlugAlias" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WorkspaceSlugAlias" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "WorkspaceSlugAlias";
CREATE POLICY workspace_isolation ON "WorkspaceSlugAlias"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "WorkspaceSlugAlias";
CREATE POLICY superuser_bypass ON "WorkspaceSlugAlias"
    USING (current_setting('role') != 'app_user');

-- ─── A neutral slug no workspace holds ─────────────────────────────────

-- Run by the trigger below for whoever writes a slug, so it stays executable by every role: it reads only the slugs
-- its caller may see and writes nothing (the unique index is what holds a slug to one workspace).

CREATE OR REPLACE FUNCTION workspace_neutral_slug() RETURNS TEXT
LANGUAGE plpgsql VOLATILE AS $$
DECLARE
    candidate TEXT;
BEGIN
    LOOP
        candidate := 'workspace-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
        EXIT WHEN NOT EXISTS (SELECT 1 FROM "Workspace" WHERE "slug" = candidate);
    END LOOP;
    RETURN candidate;
END;
$$;

-- ─── Every slug from now on is neutral, whoever writes it ──────────────

-- A name-derived slug written by any writer (an older release during the roll or after a rollback, a hand-written
-- insert) is replaced by a neutral one; RETURNING gives the writer the slug it got.
CREATE OR REPLACE FUNCTION workspace_slug_neutral() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."slug" !~ '^workspace(-[0-9a-f]{6})?$' THEN
        NEW."slug" := workspace_neutral_slug();
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS workspace_slug_neutral ON "Workspace";
CREATE TRIGGER workspace_slug_neutral
    BEFORE INSERT OR UPDATE OF "slug" ON "Workspace"
    FOR EACH ROW EXECUTE FUNCTION workspace_slug_neutral();

-- ─── The rename ────────────────────────────────────────────────────────

-- One workspace: a neutral slug, and its old one kept as its alias. NULL when its slug is already neutral (nothing
-- to do), so running it twice renames nothing twice. The owning role only.
CREATE OR REPLACE FUNCTION workspace_slug_neutralise(p_workspace_id TEXT) RETURNS TEXT
LANGUAGE plpgsql VOLATILE AS $$
DECLARE
    old_slug TEXT;
    new_slug TEXT;
BEGIN
    SELECT "slug" INTO old_slug FROM "Workspace" WHERE "id" = p_workspace_id FOR UPDATE;
    IF old_slug IS NULL OR old_slug ~ '^workspace(-[0-9a-f]{6})?$' THEN
        RETURN NULL;
    END IF;
    new_slug := workspace_neutral_slug();
    INSERT INTO "WorkspaceSlugAlias" ("slug", "workspaceId") VALUES (old_slug, p_workspace_id);
    UPDATE "Workspace" SET "slug" = new_slug WHERE "id" = p_workspace_id;
    RETURN new_slug;
END;
$$;
REVOKE EXECUTE ON FUNCTION workspace_slug_neutralise(TEXT) FROM PUBLIC;

-- Every workspace provisioned before A-118, deleted ones (awaiting their purge) included: a restore must not bring a
-- name back.
DO $$
DECLARE
    w RECORD;
BEGIN
    FOR w IN SELECT "id" FROM "Workspace" WHERE "slug" !~ '^workspace(-[0-9a-f]{6})?$' ORDER BY "id" LOOP
        PERFORM workspace_slug_neutralise(w."id");
    END LOOP;
END;
$$;
