-- Issue #111 (Phase 7.3, D46): a DATABASE backstop for a collaborator's per-book scope.
--
-- Until now a collaborator's book scope (`MembershipBookGrant` -> `ctx.bookScope`) was held by the application alone:
-- `getWorkspaceCtx` and the `requireBook` family. Row-level security isolated workspaces, not books, so a usecase that
-- read a book-keyed row by id without asking the scope reached an ungranted book of the same workspace.
--
-- `runInWorkspaceContext` now binds `app.book_scope` beside `app.workspace_id`, transaction-local:
--   '*'          every book (a full member, a job acting for the workspace, sign-up);
--   'id1,id2,…'  exactly these books (a collaborator: its grants; a share link: its one book);
--   ''           no book (a collaborator with no grant: zero is never "everything").
-- Unset (a transaction that switched to app_user any other way) reaches no book row: it fails closed.
--
-- `book_scope` is RESTRICTIVE, so PostgreSQL ANDs it with the permissive pair (`workspace_isolation` OR
-- `superuser_bypass`): it can only narrow. A restrictive policy binds every role RLS binds, the owning role included
-- (FORCE), so it carries the bypass's own term (`role != 'app_user'`) and the owning role's paths (migrations, sign-in,
-- discovery, the purges) are unchanged. A row with no book (`bookId` NULL: the series library, its facts and vectors,
-- a workspace-wide model call, an onboarding row) passes: it is governed by the workspace policy and the application's
-- permissions (`series.view`, `workspace.shared`). USING and WITH CHECK are the same predicate, so a scoped context can
-- neither read, insert into, update into nor delete from another book.
--
-- A table with no `bookId` whose rows belong to a book through a REQUIRED parent (a field through its element, an
-- answer through its question, a chunk through its source through its library) carries the same policy over its
-- parent: the row passes when the parent row is visible, and the parent's own `book_scope` decides that (a policy's
-- subquery is itself under row-level security). Without it the parent vanishes and the child stays, which a read that
-- includes the parent turns into a 500 rather than the 404 an unknown id gets. `EmbeddingTask` (a queue of ids with
-- no parent) and the workspace-level tables carry none.
--
-- For a full member the first term ('*') decides, before any other term or the parent's subquery runs. The setting is
-- read through scalar subqueries, which PostgreSQL plans as InitPlans: once per statement, not once per row.
--
-- The population is the schema (`Book`; every scoped table with a `bookId`; every one reached through a required
-- parent), derived by tests/helpers/book-scope.ts and held by tests/guards/rls-migration-coverage.test.ts and
-- tests/integration/rls-coverage.test.ts, which also prove each policy narrows.

-- Book, and every table that carries a bookId.
CREATE POLICY book_scope ON "Book" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "id" IS NULL OR "id" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "id" IS NULL OR "id" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "AiCallLog" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "BibleElement" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "BibleEntryVersion" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "BibleFactExtraction" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "BibleRelation" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "BibleRelationVersion" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "BookInterviewDefaults" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "BookSeriesSource" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "BookWritableChoice" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "Comment" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "CommentThread" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ContinuityCheck" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ContinuityRun" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ContinuitySettings" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "DraftReadRun" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "EditorQuestion" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "EnrichmentProposal" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "Export" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ExportCover" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ExportSnapshot" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "GapHunt" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "InterviewSession" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "Manuscript" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ManuscriptChapter" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ManuscriptPart" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ManuscriptScene" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "MapEdge" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "MapNode" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "MaterialAnswer" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "MaterialVersion" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "MembershipBookGrant" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "OnboardingState" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ProseBookBaseline" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ProseCheckSettings" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ProseDismissal" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "QueryLetterVariant" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "Question" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ReconcileRun" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ResearchBrief" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ResearchEgress" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ResearchFinding" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ResearchProposal" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ResearchRun" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ResearchSource" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "SceneBeatLink" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "SceneCard" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "SceneCardVersion" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "SceneDraftRead" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "SceneElementLink" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "SceneNoteVersion" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "SceneProseCheck" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "SceneVersion" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "ShareLink" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "SourceLibrary" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "StaleFlag" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "StoryFact" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "StoryFactOverride" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "StoryFactProposal" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "StoryMap" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "StoryThread" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "StoryThreadProposal" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "StoryThreadSceneLink" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "StressTest" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "StyleSheetPart" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');
CREATE POLICY book_scope ON "VectorEmbedding" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user')
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user');

-- Every table reached through a required parent.
CREATE POLICY book_scope ON "BibleField" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "BibleElement" p WHERE p."id" = "BibleField"."elementId"))
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "BibleElement" p WHERE p."id" = "BibleField"."elementId"));
CREATE POLICY book_scope ON "BibleRelationField" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "BibleRelation" p WHERE p."id" = "BibleRelationField"."relationId"))
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "BibleRelation" p WHERE p."id" = "BibleRelationField"."relationId"));
CREATE POLICY book_scope ON "MapSnapshot" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "StoryMap" p WHERE p."id" = "MapSnapshot"."mapId"))
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "StoryMap" p WHERE p."id" = "MapSnapshot"."mapId"));
CREATE POLICY book_scope ON "EnrichmentCitation" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "EnrichmentProposal" p WHERE p."id" = "EnrichmentCitation"."proposalId"))
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "EnrichmentProposal" p WHERE p."id" = "EnrichmentCitation"."proposalId"));
CREATE POLICY book_scope ON "StressWeakPoint" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "StressTest" p WHERE p."id" = "StressWeakPoint"."stressTestId"))
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "StressTest" p WHERE p."id" = "StressWeakPoint"."stressTestId"));
CREATE POLICY book_scope ON "InterviewCompaction" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "InterviewSession" p WHERE p."id" = "InterviewCompaction"."sessionId"))
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "InterviewSession" p WHERE p."id" = "InterviewCompaction"."sessionId"));
CREATE POLICY book_scope ON "InterviewRound" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "InterviewSession" p WHERE p."id" = "InterviewRound"."sessionId"))
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "InterviewSession" p WHERE p."id" = "InterviewRound"."sessionId"));
CREATE POLICY book_scope ON "Answer" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "Question" p WHERE p."id" = "Answer"."questionId"))
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "Question" p WHERE p."id" = "Answer"."questionId"));
CREATE POLICY book_scope ON "ProseFinding" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "SceneProseCheck" p WHERE p."id" = "ProseFinding"."checkId"))
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "SceneProseCheck" p WHERE p."id" = "ProseFinding"."checkId"));
CREATE POLICY book_scope ON "ResearchCitation" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "ResearchFinding" p WHERE p."id" = "ResearchCitation"."findingId"))
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "ResearchFinding" p WHERE p."id" = "ResearchCitation"."findingId"));
CREATE POLICY book_scope ON "ResearchProposalFinding" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "ResearchProposal" p WHERE p."id" = "ResearchProposalFinding"."proposalId"))
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "ResearchProposal" p WHERE p."id" = "ResearchProposalFinding"."proposalId"));
CREATE POLICY book_scope ON "Source" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "SourceLibrary" p WHERE p."id" = "Source"."libraryId"))
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "SourceLibrary" p WHERE p."id" = "Source"."libraryId"));
CREATE POLICY book_scope ON "SourceChunk" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "Source" p WHERE p."id" = "SourceChunk"."sourceId"))
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "Source" p WHERE p."id" = "SourceChunk"."sourceId"));
CREATE POLICY book_scope ON "StoryFactProvenance" AS RESTRICTIVE
    USING ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "StoryFact" p WHERE p."id" = "StoryFactProvenance"."factId"))
    WITH CHECK ((SELECT current_setting('app.book_scope', true)) = '*' OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "StoryFact" p WHERE p."id" = "StoryFactProvenance"."factId"));
