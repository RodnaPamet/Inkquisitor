-- Issue #111 (Phase 7.3, D46): a DATABASE backstop for a collaborator's per-book scope, which FAILS CLOSED.
--
-- Until now a collaborator's book scope (`MembershipBookGrant` -> `ctx.bookScope`) was held by the application alone:
-- `getWorkspaceCtx` and the `requireBook` family. Row-level security isolated workspaces, not books, so a usecase that
-- read a book-keyed row by id without asking the scope reached an ungranted book of the same workspace.
--
-- `runInWorkspaceContext` binds, transaction-local, beside `app.workspace_id`:
--   app.book_scope   what the context CLAIMS (its required `BookScope`): '*' every book, 'id1,id2,…' exactly these,
--                    '' none. Unset reaches no book: a transaction that switched to app_user any other way fails closed.
--   app.user_id      the person the context acts for, '' (or unset) for none: a job, a share link, a redemption.
--
-- The database does not take a '*' on trust. `app_book_scope()` is the EFFECTIVE scope, from the claim and the acting
-- person's membership of the bound workspace (`app_book_scope_actor()`):
--   no person          the claim (a job acting for the workspace: '*'; a share link: its one book);
--   a full member      the claim;
--   a collaborator     its granted books, intersected with the claim: a '*' arriving for a collaborator (a context
--                      spread or rebuilt without its scope, a job acting for one) is narrowed to its grants here;
--   any other person   no book (not a member of the workspace).
-- '*' is never a book id: an id containing it, or a comma, is refused before the setting is written, and the claim's
-- list has '*' removed besides, so only the exact setting '*' means every book. A row's book passes by EXACT element
-- equality (`ARRAY[book, '*'] && scope`): never a prefix, pattern or substring match.
--
-- `book_scope` is RESTRICTIVE, so PostgreSQL ANDs it with the permissive pair (`workspace_isolation` OR
-- `superuser_bypass`): it can only narrow. A restrictive policy binds every role RLS binds, the owning role included
-- (FORCE), so it carries the bypass's own term (`role != 'app_user'`) and the owning role's paths (migrations, sign-in,
-- discovery, the purges) are unchanged. A row with no book (`bookId` NULL: a series library, a workspace-wide model
-- call, an onboarding row, a row whose book was deleted and its key SET NULL) passes: it is governed by the workspace
-- policy and the application's permissions (`series.view`, `workspace.shared`). EXCEPT where a NULL `bookId` does not
-- mean "of no book": `StoryFact`, whose CHECK `StoryFact_kind_columns` forces `bookId` NULL on EVERY source fact, a
-- book library's included. There a NULL-book row passes only while its SOURCE row is visible, so a book library's
-- facts follow their source's book (one guard, not one per link: each is planned, with its target's own policy, into
-- every statement on the table or a child of it). USING and WITH CHECK are the same predicate (bar the grant table, below), so a scoped context can
-- neither read, insert into, update into nor delete from another book.
--
-- A table with no `bookId` whose rows belong to a book through a REQUIRED parent (a field through its element, an
-- answer through its question, a chunk through its source through its library) carries the same policy over its
-- parent: the row passes when the parent row is visible, and the parent's own `book_scope` decides that (a policy's
-- subquery is itself under row-level security). Without it the parent vanishes and the child stays, which a read that
-- includes the parent turns into a 500 rather than the 404 an unknown id gets. `EmbeddingTask` (a queue of ids with
-- no parent) and the workspace-level tables carry none.
--
-- `MembershipBookGrant` is where the effective scope is READ from, so its policy cannot ask `app_book_scope()` (it
-- would recurse). It is held by the membership instead: a grant is WRITTEN only by a context that acts for no person
-- or for a full member, within the books it claims (an owner granting books; a redemption, which binds no person) —
-- never by the collaborator it is for — and READ by that, or by the person it belongs to (the scope's own lookup).
--
-- The rows the effective scope is computed FROM are held too. `app_book_scope_actor()` reads the acting person's
-- `WorkspaceMembership`, and a redemption grants what a `WorkspaceInvite` names; a collaborator's own transaction
-- could otherwise UPDATE its membership to a full OWNER (and then read every book), INSERT one for an accomplice, or
-- write an invitation naming books it was never granted. RESTRICTIVE `book_scope_insert` / `_update` / `_delete`
-- policies on both tables admit a write only from a context that acts for no person or for a full member (the
-- standing read BEFORE the statement: a statement cannot pass by changing the row it is judged by).
--
-- The effective scope is read through scalar subqueries, which PostgreSQL plans as InitPlans: once per statement, not
-- once per row; its cost is one probe of the membership's (workspaceId, userId) key and, for a collaborator, its
-- grants by (workspaceId, membershipId).
--
-- The population is the schema (`Book`; every scoped table with a `bookId`; every one reached through a required
-- parent; the grant table), derived by tests/helpers/book-scope.ts and held by tests/guards/rls-migration-coverage.test.ts
-- and tests/integration/rls-coverage.test.ts, which also prove each policy narrows.

-- The three functions name every relation and function by schema and pin `search_path` (pg_catalog first, pg_temp
-- LAST): a SQL function's body is resolved when it runs, under the CALLER's search_path, where pg_temp comes first
-- unless placed. Without it a transaction as app_user could create a temporary "WorkspaceMembership" or
-- "MembershipBookGrant" and have the scope read it.
--
-- The acting person's standing in the bound workspace: NONE (no person bound), MEMBER (a full member), COLLABORATOR,
-- or STRANGER (a person who holds no membership of it).
CREATE FUNCTION app_book_scope_actor() RETURNS text
LANGUAGE sql STABLE PARALLEL SAFE
SET search_path = pg_catalog, public, pg_temp
AS $$
    SELECT CASE
        WHEN NULLIF(current_setting('app.user_id', true), '') IS NULL THEN 'NONE'
        ELSE COALESCE(
            (SELECT CASE WHEN m."collaboratorKind" IS NULL THEN 'MEMBER' ELSE 'COLLABORATOR' END
               FROM public."WorkspaceMembership" m
              WHERE m."workspaceId" = current_setting('app.workspace_id', true)
                AND m."userId" = current_setting('app.user_id', true)),
            'STRANGER')
    END
$$;

-- What the context claimed: {'*'} for every book (the exact setting '*' only), else its ids with any '*' or empty
-- entry removed; unset or '' is no book.
CREATE FUNCTION app_book_scope_claimed() RETURNS text[]
LANGUAGE sql STABLE PARALLEL SAFE
SET search_path = pg_catalog, public, pg_temp
AS $$
    SELECT CASE
        WHEN current_setting('app.book_scope', true) = '*' THEN ARRAY['*']::text[]
        ELSE array_remove(array_remove(string_to_array(COALESCE(current_setting('app.book_scope', true), ''), ','), '*'), '')
    END
$$;

-- The effective scope every book_scope policy reads: {'*'} for every book, else exactly the books it may reach.
CREATE FUNCTION app_book_scope() RETURNS text[]
LANGUAGE sql STABLE PARALLEL SAFE
SET search_path = pg_catalog, public, pg_temp
AS $$
    SELECT CASE public.app_book_scope_actor()
        WHEN 'NONE' THEN s.claimed
        WHEN 'MEMBER' THEN s.claimed
        WHEN 'COLLABORATOR' THEN ARRAY(
            SELECT g."bookId"
              FROM public."MembershipBookGrant" g
              JOIN public."WorkspaceMembership" m ON m."workspaceId" = g."workspaceId" AND m."id" = g."membershipId"
             WHERE m."workspaceId" = current_setting('app.workspace_id', true)
               AND m."userId" = current_setting('app.user_id', true)
               AND ('*' = ANY (s.claimed) OR g."bookId" = ANY (s.claimed))
             ORDER BY g."bookId")
        ELSE ARRAY[]::text[]
    END
    FROM (SELECT public.app_book_scope_claimed() AS claimed) s
$$;

-- Book, and every table that carries a bookId.
CREATE POLICY book_scope ON "AiCallLog" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "Book" AS RESTRICTIVE
    USING (ARRAY["id", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK (ARRAY["id", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "BibleElement" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "BibleRelation" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "BibleEntryVersion" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "BibleRelationVersion" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "BookWritableChoice" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "StoryMap" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "MapNode" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "MapEdge" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "CommentThread" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "Comment" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "EditorQuestion" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ShareLink" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ContinuityCheck" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ContinuitySettings" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ContinuityRun" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "StoryThread" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "StoryThreadProposal" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "StaleFlag" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "SceneDraftRead" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "DraftReadRun" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "StoryThreadSceneLink" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "SceneCard" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "SceneCardVersion" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ReconcileRun" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "EnrichmentProposal" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ExportSnapshot" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "Export" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ExportCover" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "StressTest" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "GapHunt" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "InterviewSession" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "Question" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "BookInterviewDefaults" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "Manuscript" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ManuscriptPart" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ManuscriptChapter" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ManuscriptScene" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "SceneElementLink" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "SceneBeatLink" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "SceneVersion" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "SceneNoteVersion" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "MaterialAnswer" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "MaterialVersion" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "QueryLetterVariant" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "OnboardingState" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ProseCheckSettings" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "SceneProseCheck" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ProseDismissal" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ProseBookBaseline" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "StyleSheetPart" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ResearchBrief" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ResearchSource" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ResearchRun" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ResearchEgress" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ResearchFinding" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ResearchProposal" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "SourceLibrary" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "StoryFact" AS RESTRICTIVE
    USING (ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user' OR ("bookId" IS NULL AND ("sourceId" IS NULL OR EXISTS (SELECT 1 FROM "Source" p WHERE p."id" = "StoryFact"."sourceId"))))
    WITH CHECK (ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user' OR ("bookId" IS NULL AND ("sourceId" IS NULL OR EXISTS (SELECT 1 FROM "Source" p WHERE p."id" = "StoryFact"."sourceId"))));
CREATE POLICY book_scope ON "StoryFactProposal" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "BibleFactExtraction" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "BookSeriesSource" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "StoryFactOverride" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "VectorEmbedding" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user');

-- The grants the scope is read from: held by the membership (it cannot ask app_book_scope(), which reads it).
CREATE POLICY book_scope ON "MembershipBookGrant" AS RESTRICTIVE
    USING (current_setting('role') != 'app_user' OR "membershipId" IN (SELECT m."id" FROM "WorkspaceMembership" m WHERE m."workspaceId" = current_setting('app.workspace_id', true) AND m."userId" = NULLIF(current_setting('app.user_id', true), '')) OR ((SELECT app_book_scope_actor()) IN ('NONE', 'MEMBER') AND ARRAY["bookId", '*'::text] && (SELECT app_book_scope_claimed())))
    WITH CHECK (current_setting('role') != 'app_user' OR ((SELECT app_book_scope_actor()) IN ('NONE', 'MEMBER') AND ARRAY["bookId", '*'::text] && (SELECT app_book_scope_claimed())));

-- Every table that reaches a book through a required parent: visible when its parent row is.
CREATE POLICY book_scope ON "BibleField" AS RESTRICTIVE
    USING ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "BibleElement" p WHERE p."id" = "BibleField"."elementId"))
    WITH CHECK ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "BibleElement" p WHERE p."id" = "BibleField"."elementId"));
CREATE POLICY book_scope ON "BibleRelationField" AS RESTRICTIVE
    USING ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "BibleRelation" p WHERE p."id" = "BibleRelationField"."relationId"))
    WITH CHECK ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "BibleRelation" p WHERE p."id" = "BibleRelationField"."relationId"));
CREATE POLICY book_scope ON "MapSnapshot" AS RESTRICTIVE
    USING ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "StoryMap" p WHERE p."id" = "MapSnapshot"."mapId"))
    WITH CHECK ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "StoryMap" p WHERE p."id" = "MapSnapshot"."mapId"));
CREATE POLICY book_scope ON "EnrichmentCitation" AS RESTRICTIVE
    USING ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "EnrichmentProposal" p WHERE p."id" = "EnrichmentCitation"."proposalId"))
    WITH CHECK ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "EnrichmentProposal" p WHERE p."id" = "EnrichmentCitation"."proposalId"));
CREATE POLICY book_scope ON "StressWeakPoint" AS RESTRICTIVE
    USING ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "StressTest" p WHERE p."id" = "StressWeakPoint"."stressTestId"))
    WITH CHECK ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "StressTest" p WHERE p."id" = "StressWeakPoint"."stressTestId"));
CREATE POLICY book_scope ON "InterviewCompaction" AS RESTRICTIVE
    USING ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "InterviewSession" p WHERE p."id" = "InterviewCompaction"."sessionId"))
    WITH CHECK ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "InterviewSession" p WHERE p."id" = "InterviewCompaction"."sessionId"));
CREATE POLICY book_scope ON "InterviewRound" AS RESTRICTIVE
    USING ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "InterviewSession" p WHERE p."id" = "InterviewRound"."sessionId"))
    WITH CHECK ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "InterviewSession" p WHERE p."id" = "InterviewRound"."sessionId"));
CREATE POLICY book_scope ON "Answer" AS RESTRICTIVE
    USING ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "Question" p WHERE p."id" = "Answer"."questionId"))
    WITH CHECK ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "Question" p WHERE p."id" = "Answer"."questionId"));
CREATE POLICY book_scope ON "ProseFinding" AS RESTRICTIVE
    USING ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "SceneProseCheck" p WHERE p."id" = "ProseFinding"."checkId"))
    WITH CHECK ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "SceneProseCheck" p WHERE p."id" = "ProseFinding"."checkId"));
CREATE POLICY book_scope ON "ResearchCitation" AS RESTRICTIVE
    USING ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "ResearchFinding" p WHERE p."id" = "ResearchCitation"."findingId"))
    WITH CHECK ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "ResearchFinding" p WHERE p."id" = "ResearchCitation"."findingId"));
CREATE POLICY book_scope ON "ResearchProposalFinding" AS RESTRICTIVE
    USING ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "ResearchProposal" p WHERE p."id" = "ResearchProposalFinding"."proposalId"))
    WITH CHECK ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "ResearchProposal" p WHERE p."id" = "ResearchProposalFinding"."proposalId"));
CREATE POLICY book_scope ON "Source" AS RESTRICTIVE
    USING ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "SourceLibrary" p WHERE p."id" = "Source"."libraryId"))
    WITH CHECK ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "SourceLibrary" p WHERE p."id" = "Source"."libraryId"));
CREATE POLICY book_scope ON "SourceChunk" AS RESTRICTIVE
    USING ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "Source" p WHERE p."id" = "SourceChunk"."sourceId"))
    WITH CHECK ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "Source" p WHERE p."id" = "SourceChunk"."sourceId"));
CREATE POLICY book_scope ON "StoryFactProvenance" AS RESTRICTIVE
    USING ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "StoryFact" p WHERE p."id" = "StoryFactProvenance"."factId"))
    WITH CHECK ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "StoryFact" p WHERE p."id" = "StoryFactProvenance"."factId"));

-- The rows the effective scope is computed from: written only by a context that acts for no person or a full member.
CREATE POLICY book_scope_insert ON "WorkspaceMembership" AS RESTRICTIVE FOR INSERT
    WITH CHECK ((SELECT app_book_scope_actor()) IN ('NONE', 'MEMBER') OR current_setting('role') != 'app_user');
CREATE POLICY book_scope_update ON "WorkspaceMembership" AS RESTRICTIVE FOR UPDATE
    USING ((SELECT app_book_scope_actor()) IN ('NONE', 'MEMBER') OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT app_book_scope_actor()) IN ('NONE', 'MEMBER') OR current_setting('role') != 'app_user');
CREATE POLICY book_scope_delete ON "WorkspaceMembership" AS RESTRICTIVE FOR DELETE
    USING ((SELECT app_book_scope_actor()) IN ('NONE', 'MEMBER') OR current_setting('role') != 'app_user');
CREATE POLICY book_scope_insert ON "WorkspaceInvite" AS RESTRICTIVE FOR INSERT
    WITH CHECK ((SELECT app_book_scope_actor()) IN ('NONE', 'MEMBER') OR current_setting('role') != 'app_user');
CREATE POLICY book_scope_update ON "WorkspaceInvite" AS RESTRICTIVE FOR UPDATE
    USING ((SELECT app_book_scope_actor()) IN ('NONE', 'MEMBER') OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT app_book_scope_actor()) IN ('NONE', 'MEMBER') OR current_setting('role') != 'app_user');
CREATE POLICY book_scope_delete ON "WorkspaceInvite" AS RESTRICTIVE FOR DELETE
    USING ((SELECT app_book_scope_actor()) IN ('NONE', 'MEMBER') OR current_setting('role') != 'app_user');
