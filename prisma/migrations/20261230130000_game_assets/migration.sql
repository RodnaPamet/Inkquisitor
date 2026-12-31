-- Phase 14.1 (D77, D85, D87): a game's assets and their versions. The files stay in the app data; a version's manifest is
-- encrypted by the application.
--
-- HELD HERE AS WELL AS IN THE USECASES: a version starts REGISTERED and moves only as `VERSION_MOVES` says; an approval has a
-- time, a hash and a licence; one version of an asset is approved at a time; what a version is made from, and where it came
-- from, never changes; and an asset whose bible entry was deleted is RETIRED and keeps its versions.

-- CreateTable
CREATE TABLE "GameAsset" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "elementId" TEXT,
    "key" TEXT NOT NULL,
    "assetType" TEXT NOT NULL,
    "budgetClass" TEXT,
    "targetProfiles" TEXT[],
    "state" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GameAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GameAssetVersion" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "parentId" TEXT,
    "manifest" TEXT NOT NULL,
    "recipeSha256" TEXT,
    "origin" TEXT NOT NULL,
    "licenceCode" TEXT,
    "aiCallId" TEXT,
    "state" TEXT NOT NULL DEFAULT 'REGISTERED',
    "checkSetVersion" INTEGER,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decidedSha256" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GameAssetVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GameAsset_workspaceId_bookId_createdAt_idx" ON "GameAsset"("workspaceId", "bookId", "createdAt");

-- CreateIndex
CREATE INDEX "GameAsset_bookId_elementId_idx" ON "GameAsset"("bookId", "elementId");

-- CreateIndex
CREATE UNIQUE INDEX "GameAsset_bookId_key_key" ON "GameAsset"("bookId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "GameAsset_workspaceId_bookId_id_key" ON "GameAsset"("workspaceId", "bookId", "id");

-- CreateIndex
CREATE INDEX "GameAssetVersion_workspaceId_bookId_assetId_parentId_idx" ON "GameAssetVersion"("workspaceId", "bookId", "assetId", "parentId");

-- CreateIndex
CREATE INDEX "GameAssetVersion_decidedById_idx" ON "GameAssetVersion"("decidedById");

-- CreateIndex
CREATE UNIQUE INDEX "GameAssetVersion_assetId_number_key" ON "GameAssetVersion"("assetId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "GameAssetVersion_workspaceId_bookId_id_key" ON "GameAssetVersion"("workspaceId", "bookId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "GameAssetVersion_workspaceId_bookId_assetId_id_key" ON "GameAssetVersion"("workspaceId", "bookId", "assetId", "id");

-- AddForeignKey
ALTER TABLE "GameAsset" ADD CONSTRAINT "GameAsset_workspaceId_bookId_fkey" FOREIGN KEY ("workspaceId", "bookId") REFERENCES "Book"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
-- That column alone: `bookId` is the asset's own. Prisma cannot spell it, and its schema says NoAction.
ALTER TABLE "GameAsset" ADD CONSTRAINT "GameAsset_bookId_elementId_fkey" FOREIGN KEY ("bookId", "elementId") REFERENCES "BibleElement"("bookId", "id") ON DELETE SET NULL ("elementId") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameAssetVersion" ADD CONSTRAINT "GameAssetVersion_workspaceId_bookId_assetId_fkey" FOREIGN KEY ("workspaceId", "bookId", "assetId") REFERENCES "GameAsset"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameAssetVersion" ADD CONSTRAINT "GameAssetVersion_workspaceId_bookId_assetId_parentId_fkey" FOREIGN KEY ("workspaceId", "bookId", "assetId", "parentId") REFERENCES "GameAssetVersion"("workspaceId", "bookId", "assetId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameAssetVersion" ADD CONSTRAINT "GameAssetVersion_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ═══════════════════════════════════════════════════════════════════
-- What the columns may hold.

ALTER TABLE "GameAsset" ADD CONSTRAINT "GameAsset_state_known" CHECK ("state" IN ('DRAFT', 'LOCKED', 'RETIRED'));
ALTER TABLE "GameAsset" ADD CONSTRAINT "GameAsset_type_known" CHECK ("assetType" IN ('character', 'creature', 'prop', 'building_piece', 'material', 'effect', 'audio', 'interface_art'));
ALTER TABLE "GameAsset" ADD CONSTRAINT "GameAsset_key_shape" CHECK ("key" ~ '^[a-z][a-z0-9]*(_[a-z0-9]+)*$' AND length("key") <= 48);
ALTER TABLE "GameAsset" ADD CONSTRAINT "GameAsset_budget_shape" CHECK ("budgetClass" IS NULL OR ("budgetClass" ~ '^[a-z][a-z0-9_]*([.][a-z][a-z0-9_]*)?$' AND length("budgetClass") <= 64));
-- Known ones, each once, and one an engine. IS NOT NULL first: a CHECK that comes to NULL passes.
ALTER TABLE "GameAsset" ADD CONSTRAINT "GameAsset_target_profiles" CHECK ("targetProfiles" IS NOT NULL
    AND "targetProfiles" <@ ARRAY['unreal-desktop-nanite', 'unreal-desktop', 'unity-desktop-urp']::text[]
    AND cardinality("targetProfiles") = (('unreal-desktop-nanite' = ANY("targetProfiles") OR 'unreal-desktop' = ANY("targetProfiles"))::int + ('unity-desktop-urp' = ANY("targetProfiles"))::int));
ALTER TABLE "GameAsset" ADD CONSTRAINT "GameAsset_version_positive" CHECK ("version" >= 1);
-- An asset for no entry of the bible is put away, whoever took the entry from it.
ALTER TABLE "GameAsset" ADD CONSTRAINT "GameAsset_has_entry_or_is_retired" CHECK ("elementId" IS NOT NULL OR "state" = 'RETIRED');

ALTER TABLE "GameAssetVersion" ADD CONSTRAINT "GameAssetVersion_state_known" CHECK ("state" IN ('REGISTERED', 'CHECKING', 'CHECKED', 'CHECK_FAILED', 'APPROVED', 'RETAKE', 'REJECTED', 'SUPERSEDED'));
ALTER TABLE "GameAssetVersion" ADD CONSTRAINT "GameAssetVersion_origin_known" CHECK ("origin" IN ('IMPORTED', 'LIBRARY', 'GENERATED', 'EDITED'));
ALTER TABLE "GameAssetVersion" ADD CONSTRAINT "GameAssetVersion_shapes" CHECK ("number" >= 1 AND ("recipeSha256" IS NULL OR "recipeSha256" ~ '^[0-9a-f]{64}$')
    AND ("licenceCode" IS NULL OR ("licenceCode" ~ '^[a-z0-9]+([.-][a-z0-9]+)*$' AND length("licenceCode") <= 64))
    AND ("aiCallId" IS NULL OR "aiCallId" ~ '^[A-Za-z0-9_-]{1,64}$') AND ("decidedSha256" IS NULL OR "decidedSha256" ~ '^[0-9a-f]{64}$'));
ALTER TABLE "GameAssetVersion" ADD CONSTRAINT "GameAssetVersion_call_of_generated" CHECK ("aiCallId" IS NULL OR "origin" = 'GENERATED');
ALTER TABLE "GameAssetVersion" ADD CONSTRAINT "GameAssetVersion_edited_has_parent" CHECK ("origin" <> 'EDITED' OR "parentId" IS NOT NULL);
-- A set of checks judged it, from the moment there is an answer and not before.
ALTER TABLE "GameAssetVersion" ADD CONSTRAINT "GameAssetVersion_check_set" CHECK (("state" IN ('REGISTERED', 'CHECKING')) = ("checkSetVersion" IS NULL) AND ("checkSetVersion" IS NULL OR "checkSetVersion" >= 1));
-- A decision has its time and the hash it was made for, and nothing undecided has either. `decidedById` is cleared with the
-- account, so nothing here asks for it.
ALTER TABLE "GameAssetVersion" ADD CONSTRAINT "GameAssetVersion_decision" CHECK (("state" IN ('APPROVED', 'RETAKE', 'REJECTED', 'SUPERSEDED')) = ("decidedAt" IS NOT NULL)
    AND ("decidedAt" IS NULL) = ("decidedSha256" IS NULL) AND ("decidedById" IS NULL OR "decidedAt" IS NOT NULL));
ALTER TABLE "GameAssetVersion" ADD CONSTRAINT "GameAssetVersion_approved_has_licence" CHECK ("state" NOT IN ('APPROVED', 'SUPERSEDED') OR "licenceCode" IS NOT NULL);

-- One approved version an asset. (Partial: never add a @@unique for it.)
CREATE UNIQUE INDEX "GameAssetVersion_one_approved" ON "GameAssetVersion"("assetId") WHERE "state" = 'APPROVED';

-- ═══════════════════════════════════════════════════════════════════
-- What moves, and what never does. Keep the functions VOLATILE.

REVOKE DELETE, TRUNCATE ON TABLE "GameAsset" FROM app_user;
REVOKE DELETE, TRUNCATE ON TABLE "GameAssetVersion" FROM app_user;

-- The entry was deleted (or taken away): the asset is put away with it, in the same statement.
CREATE OR REPLACE FUNCTION game_asset_retired_with_entry() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF OLD."elementId" IS NOT NULL AND NEW."elementId" IS NULL AND NEW."state" <> 'RETIRED' THEN
        NEW."state" := 'RETIRED';
        NEW."version" := OLD."version" + 1;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS game_asset_retired_with_entry ON "GameAsset";
CREATE TRIGGER game_asset_retired_with_entry
    BEFORE UPDATE OF "elementId" ON "GameAsset"
    FOR EACH ROW EXECUTE FUNCTION game_asset_retired_with_entry();

-- An asset is for an ASSET entry of its own game. AFTER, so that row-level security refuses another workspace's row first.
CREATE OR REPLACE FUNCTION game_asset_entry_is_asset() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF NEW."elementId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "BibleElement" WHERE "id" = NEW."elementId" AND "bookId" = NEW."bookId" AND "kind"::text = 'ASSET') THEN
        RAISE EXCEPTION 'GAME_ASSET_ENTRY_KIND: an asset is for an asset entry of its game' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS game_asset_entry_is_asset ON "GameAsset";
CREATE TRIGGER game_asset_entry_is_asset
    AFTER INSERT OR UPDATE OF "elementId" ON "GameAsset"
    FOR EACH ROW EXECUTE FUNCTION game_asset_entry_is_asset();

-- A version starts REGISTERED, moves only along these lines, and what it IS never changes. (The manifest is encrypted, and a
-- key may be replaced, so its column is left out: `decidedSha256` holds what was approved.)
CREATE OR REPLACE FUNCTION game_asset_version_rules() RETURNS trigger
LANGUAGE plpgsql
VOLATILE
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW."state" <> 'REGISTERED' THEN
            RAISE EXCEPTION 'GAME_ASSET_VERSION_STATE: a version starts REGISTERED' USING ERRCODE = 'P0001';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId" OR NEW."bookId" IS DISTINCT FROM OLD."bookId" OR NEW."assetId" IS DISTINCT FROM OLD."assetId"
       OR NEW."number" IS DISTINCT FROM OLD."number" OR NEW."parentId" IS DISTINCT FROM OLD."parentId" OR NEW."recipeSha256" IS DISTINCT FROM OLD."recipeSha256"
       OR NEW."origin" IS DISTINCT FROM OLD."origin" OR NEW."licenceCode" IS DISTINCT FROM OLD."licenceCode" OR NEW."aiCallId" IS DISTINCT FROM OLD."aiCallId"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
        RAISE EXCEPTION 'GAME_ASSET_VERSION_FIXED: what a version is made of does not change' USING ERRCODE = 'P0001';
    END IF;
    IF NEW."state" IS DISTINCT FROM OLD."state" AND NOT (
        (OLD."state" = 'REGISTERED' AND NEW."state" = 'CHECKING')
        OR (OLD."state" = 'CHECKING' AND NEW."state" IN ('CHECKED', 'CHECK_FAILED', 'REGISTERED'))
        OR (OLD."state" = 'CHECKED' AND NEW."state" IN ('APPROVED', 'RETAKE', 'REJECTED'))
        OR (OLD."state" = 'APPROVED' AND NEW."state" = 'SUPERSEDED')
    ) THEN
        RAISE EXCEPTION 'GAME_ASSET_VERSION_STATE: % to % refused', OLD."state", NEW."state" USING ERRCODE = 'P0001';
    END IF;
    -- A decision is made once. Only its maker is cleared, when that account is deleted.
    IF OLD."decidedAt" IS NOT NULL AND (NEW."decidedAt" IS DISTINCT FROM OLD."decidedAt" OR NEW."decidedSha256" IS DISTINCT FROM OLD."decidedSha256"
       OR NEW."checkSetVersion" IS DISTINCT FROM OLD."checkSetVersion" OR (NEW."decidedById" IS DISTINCT FROM OLD."decidedById" AND NEW."decidedById" IS NOT NULL)) THEN
        RAISE EXCEPTION 'GAME_ASSET_VERSION_DECIDED: a decision does not change' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS game_asset_version_rules ON "GameAssetVersion";
CREATE TRIGGER game_asset_version_rules
    BEFORE INSERT OR UPDATE ON "GameAssetVersion"
    FOR EACH ROW EXECUTE FUNCTION game_asset_version_rules();

-- ═══════════════════════════════════════════════════════════════════
-- Row-level security.

ALTER TABLE "GameAsset" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "GameAsset" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "GameAsset";
CREATE POLICY workspace_isolation ON "GameAsset"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "GameAsset";
CREATE POLICY superuser_bypass ON "GameAsset" USING (current_setting('role') != 'app_user');
DROP POLICY IF EXISTS book_scope ON "GameAsset";
CREATE POLICY book_scope ON "GameAsset" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');

ALTER TABLE "GameAssetVersion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "GameAssetVersion" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "GameAssetVersion";
CREATE POLICY workspace_isolation ON "GameAssetVersion"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "GameAssetVersion";
CREATE POLICY superuser_bypass ON "GameAssetVersion" USING (current_setting('role') != 'app_user');
DROP POLICY IF EXISTS book_scope ON "GameAssetVersion";
CREATE POLICY book_scope ON "GameAssetVersion" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
