-- Phase 7.3 (decision D46): collaboration and sharing.
--
--   WorkspaceMembership.collaboratorKind  a COLLABORATOR (CO_AUTHOR, EDITOR, BETA_READER), NULL for a full member
--   MembershipBookGrant   the books a collaborator reaches (none is none, never "every book")
--   WorkspaceInvite       an invitation by email: the token's SHA-256 only, single-use, expiring, revocable
--   CommentThread, Comment  one generic thread model on an element, a relation, a scene or an enrichment proposal
--   EditorQuestion        a collaborator's question queued for the author's next round
--   ShareLink             a read-only link to a book's bible or one of its maps: the token's SHA-256 only
--   Question.editorAsked  a question asked in a collaborator's own words (origin GENERATOR, never re-worded)
--
-- Every new code is TEXT held by a CHECK, never an enum value (7.H item 10: a container of the previous build meets
-- no value it cannot read). Additive only: every existing table reads as before.

ALTER TABLE "Question" ADD COLUMN     "editorAsked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "WorkspaceMembership" ADD COLUMN     "collaboratorKind" TEXT;
CREATE TABLE "MembershipBookGrant" (
    "workspaceId" TEXT NOT NULL,
    "membershipId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MembershipBookGrant_pkey" PRIMARY KEY ("membershipId","bookId")
);
CREATE TABLE "WorkspaceInvite" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "collaboratorKind" TEXT NOT NULL,
    "bookIds" TEXT[],
    "invitedById" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "acceptedById" TEXT,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkspaceInvite_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "CommentThread" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "subjectType" TEXT NOT NULL,
    "elementId" TEXT,
    "relationId" TEXT,
    "sceneId" TEXT,
    "proposalId" TEXT,
    "createdById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommentThread_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Comment" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "authorId" TEXT,
    "body" TEXT NOT NULL,
    "editedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Comment_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "EditorQuestion" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "elementId" TEXT NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "askedById" TEXT,
    "questionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMP(3),

    CONSTRAINT "EditorQuestion_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ShareLink" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "mapKind" TEXT,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "includeRelationNotes" BOOLEAN NOT NULL DEFAULT false,
    "includeStickyNotes" BOOLEAN NOT NULL DEFAULT false,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShareLink_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MembershipBookGrant_workspaceId_membershipId_idx" ON "MembershipBookGrant"("workspaceId", "membershipId");
CREATE INDEX "MembershipBookGrant_workspaceId_bookId_idx" ON "MembershipBookGrant"("workspaceId", "bookId");
CREATE UNIQUE INDEX "WorkspaceInvite_tokenHash_key" ON "WorkspaceInvite"("tokenHash");
CREATE INDEX "WorkspaceInvite_workspaceId_createdAt_idx" ON "WorkspaceInvite"("workspaceId", "createdAt");
CREATE INDEX "WorkspaceInvite_workspaceId_email_idx" ON "WorkspaceInvite"("workspaceId", "email");
CREATE INDEX "WorkspaceInvite_invitedById_idx" ON "WorkspaceInvite"("invitedById");
CREATE INDEX "WorkspaceInvite_acceptedById_idx" ON "WorkspaceInvite"("acceptedById");
CREATE INDEX "CommentThread_workspaceId_bookId_lastActivityAt_idx" ON "CommentThread"("workspaceId", "bookId", "lastActivityAt");
CREATE INDEX "CommentThread_bookId_elementId_lastActivityAt_idx" ON "CommentThread"("bookId", "elementId", "lastActivityAt");
CREATE INDEX "CommentThread_bookId_relationId_lastActivityAt_idx" ON "CommentThread"("bookId", "relationId", "lastActivityAt");
CREATE INDEX "CommentThread_workspaceId_bookId_sceneId_lastActivityAt_idx" ON "CommentThread"("workspaceId", "bookId", "sceneId", "lastActivityAt");
CREATE INDEX "CommentThread_workspaceId_bookId_proposalId_lastActivityAt_idx" ON "CommentThread"("workspaceId", "bookId", "proposalId", "lastActivityAt");
CREATE INDEX "CommentThread_createdById_idx" ON "CommentThread"("createdById");
CREATE INDEX "CommentThread_resolvedById_idx" ON "CommentThread"("resolvedById");
CREATE UNIQUE INDEX "CommentThread_workspaceId_id_key" ON "CommentThread"("workspaceId", "id");
CREATE UNIQUE INDEX "CommentThread_workspaceId_bookId_id_key" ON "CommentThread"("workspaceId", "bookId", "id");
CREATE INDEX "Comment_workspaceId_threadId_createdAt_idx" ON "Comment"("workspaceId", "threadId", "createdAt");
CREATE INDEX "Comment_workspaceId_bookId_threadId_idx" ON "Comment"("workspaceId", "bookId", "threadId");
CREATE INDEX "Comment_authorId_idx" ON "Comment"("authorId");
CREATE INDEX "EditorQuestion_workspaceId_sessionId_status_createdAt_idx" ON "EditorQuestion"("workspaceId", "sessionId", "status", "createdAt");
CREATE INDEX "EditorQuestion_workspaceId_bookId_idx" ON "EditorQuestion"("workspaceId", "bookId");
CREATE INDEX "EditorQuestion_bookId_elementId_idx" ON "EditorQuestion"("bookId", "elementId");
CREATE INDEX "EditorQuestion_askedById_idx" ON "EditorQuestion"("askedById");
CREATE UNIQUE INDEX "EditorQuestion_workspaceId_sessionId_questionId_key" ON "EditorQuestion"("workspaceId", "sessionId", "questionId");
CREATE UNIQUE INDEX "ShareLink_tokenHash_key" ON "ShareLink"("tokenHash");
CREATE INDEX "ShareLink_workspaceId_bookId_createdAt_idx" ON "ShareLink"("workspaceId", "bookId", "createdAt");
CREATE INDEX "ShareLink_createdById_idx" ON "ShareLink"("createdById");
CREATE UNIQUE INDEX "EnrichmentProposal_workspaceId_bookId_id_key" ON "EnrichmentProposal"("workspaceId", "bookId", "id");
CREATE UNIQUE INDEX "WorkspaceMembership_workspaceId_id_key" ON "WorkspaceMembership"("workspaceId", "id");
ALTER TABLE "MembershipBookGrant" ADD CONSTRAINT "MembershipBookGrant_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MembershipBookGrant" ADD CONSTRAINT "MembershipBookGrant_workspaceId_membershipId_fkey" FOREIGN KEY ("workspaceId", "membershipId") REFERENCES "WorkspaceMembership"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MembershipBookGrant" ADD CONSTRAINT "MembershipBookGrant_workspaceId_bookId_fkey" FOREIGN KEY ("workspaceId", "bookId") REFERENCES "Book"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkspaceInvite" ADD CONSTRAINT "WorkspaceInvite_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkspaceInvite" ADD CONSTRAINT "WorkspaceInvite_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "WorkspaceInvite" ADD CONSTRAINT "WorkspaceInvite_acceptedById_fkey" FOREIGN KEY ("acceptedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CommentThread" ADD CONSTRAINT "CommentThread_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommentThread" ADD CONSTRAINT "CommentThread_workspaceId_bookId_fkey" FOREIGN KEY ("workspaceId", "bookId") REFERENCES "Book"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommentThread" ADD CONSTRAINT "CommentThread_bookId_elementId_fkey" FOREIGN KEY ("bookId", "elementId") REFERENCES "BibleElement"("bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommentThread" ADD CONSTRAINT "CommentThread_bookId_relationId_fkey" FOREIGN KEY ("bookId", "relationId") REFERENCES "BibleRelation"("bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommentThread" ADD CONSTRAINT "CommentThread_workspaceId_bookId_sceneId_fkey" FOREIGN KEY ("workspaceId", "bookId", "sceneId") REFERENCES "ManuscriptScene"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommentThread" ADD CONSTRAINT "CommentThread_workspaceId_bookId_proposalId_fkey" FOREIGN KEY ("workspaceId", "bookId", "proposalId") REFERENCES "EnrichmentProposal"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommentThread" ADD CONSTRAINT "CommentThread_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CommentThread" ADD CONSTRAINT "CommentThread_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- A comment belongs to its thread's BOOK as well as its thread (the 7.3 review): the thread is named with the book, and
-- the book is a key of its own, so a comment can never carry another book's id than its thread's, and goes with it.
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_workspaceId_bookId_threadId_fkey" FOREIGN KEY ("workspaceId", "bookId", "threadId") REFERENCES "CommentThread"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_workspaceId_bookId_fkey" FOREIGN KEY ("workspaceId", "bookId") REFERENCES "Book"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EditorQuestion" ADD CONSTRAINT "EditorQuestion_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EditorQuestion" ADD CONSTRAINT "EditorQuestion_workspaceId_bookId_sessionId_fkey" FOREIGN KEY ("workspaceId", "bookId", "sessionId") REFERENCES "InterviewSession"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EditorQuestion" ADD CONSTRAINT "EditorQuestion_bookId_elementId_fkey" FOREIGN KEY ("bookId", "elementId") REFERENCES "BibleElement"("bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EditorQuestion" ADD CONSTRAINT "EditorQuestion_workspaceId_sessionId_questionId_fkey" FOREIGN KEY ("workspaceId", "sessionId", "questionId") REFERENCES "Question"("workspaceId", "sessionId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EditorQuestion" ADD CONSTRAINT "EditorQuestion_askedById_fkey" FOREIGN KEY ("askedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ShareLink" ADD CONSTRAINT "ShareLink_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ShareLink" ADD CONSTRAINT "ShareLink_workspaceId_bookId_fkey" FOREIGN KEY ("workspaceId", "bookId") REFERENCES "Book"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ShareLink" ADD CONSTRAINT "ShareLink_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ─── Codes and shapes ──────────────────────────────────────────────────

-- A collaborator's kind decides its role, so the role every reader already understands (the last-OWNER guard, the
-- jobs' actor pick) stays true: a co-author writes as an EDITOR, an editor and a beta reader read as a READER.
ALTER TABLE "WorkspaceMembership" ADD CONSTRAINT "WorkspaceMembership_collaborator_role" CHECK (
    "collaboratorKind" IS NULL
    OR ("collaboratorKind" = 'CO_AUTHOR' AND "role" = 'EDITOR')
    OR ("collaboratorKind" IN ('EDITOR', 'BETA_READER') AND "role" = 'READER'));

-- A grant belongs to a collaborator: a full member reaches every book and holds none. AFTER, so row-level security
-- refuses another workspace's row first (its WITH CHECK runs before AFTER triggers).
CREATE OR REPLACE FUNCTION membership_book_grant_collaborator_only() RETURNS trigger AS $$
DECLARE
    kind TEXT;
BEGIN
    SELECT "collaboratorKind" INTO kind FROM "WorkspaceMembership" WHERE "id" = NEW."membershipId" AND "workspaceId" = NEW."workspaceId";
    IF kind IS NULL THEN
        RAISE EXCEPTION 'MEMBERSHIP_NOT_A_COLLABORATOR' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER membership_book_grant_collaborator_only AFTER INSERT OR UPDATE ON "MembershipBookGrant"
    FOR EACH ROW EXECUTE FUNCTION membership_book_grant_collaborator_only();

ALTER TABLE "WorkspaceInvite" ADD CONSTRAINT "WorkspaceInvite_kind_known" CHECK ("collaboratorKind" IN ('CO_AUTHOR', 'EDITOR', 'BETA_READER'));
ALTER TABLE "WorkspaceInvite" ADD CONSTRAINT "WorkspaceInvite_books_bounded" CHECK (cardinality("bookIds") BETWEEN 1 AND 20);
ALTER TABLE "WorkspaceInvite" ADD CONSTRAINT "WorkspaceInvite_email_shape" CHECK ("email" = lower(btrim("email")) AND length("email") BETWEEN 3 AND 320 AND position('@' in "email") > 1);
ALTER TABLE "WorkspaceInvite" ADD CONSTRAINT "WorkspaceInvite_token_hash_shape" CHECK ("tokenHash" ~ '^[0-9a-f]{64}$');
ALTER TABLE "WorkspaceInvite" ADD CONSTRAINT "WorkspaceInvite_expiry_after_creation" CHECK ("expiresAt" > "createdAt");
ALTER TABLE "WorkspaceInvite" ADD CONSTRAINT "WorkspaceInvite_accepted_pairs" CHECK (("acceptedAt" IS NULL) OR ("revokedAt" IS NULL));
-- One OPEN invitation an address (the 7.3 review): a new invitation to an address that holds one REPLACES it (the
-- usecase revokes the old one first, under the workspace's collaborators lock). Prisma cannot spell a partial index:
-- never add a @@unique for it. An expired, unrevoked invitation still counts as open here; the replace revokes it too.
CREATE UNIQUE INDEX "WorkspaceInvite_one_open_per_email" ON "WorkspaceInvite"("workspaceId", "email") WHERE "acceptedAt" IS NULL AND "revokedAt" IS NULL;

ALTER TABLE "CommentThread" ADD CONSTRAINT "CommentThread_subject_known" CHECK ("subjectType" IN ('ELEMENT', 'RELATION', 'SCENE', 'PROPOSAL'));
-- Exactly the column the subject names, and no other.
ALTER TABLE "CommentThread" ADD CONSTRAINT "CommentThread_one_subject" CHECK (
    (("subjectType" = 'ELEMENT') = ("elementId" IS NOT NULL))
    AND (("subjectType" = 'RELATION') = ("relationId" IS NOT NULL))
    AND (("subjectType" = 'SCENE') = ("sceneId" IS NOT NULL))
    AND (("subjectType" = 'PROPOSAL') = ("proposalId" IS NOT NULL)));
ALTER TABLE "CommentThread" ADD CONSTRAINT "CommentThread_resolved_pairs" CHECK ("resolvedById" IS NULL OR "resolvedAt" IS NOT NULL);

ALTER TABLE "EditorQuestion" ADD CONSTRAINT "EditorQuestion_status_known" CHECK ("status" IN ('QUEUED', 'ASKED', 'WITHDRAWN', 'REPEAT'));
ALTER TABLE "EditorQuestion" ADD CONSTRAINT "EditorQuestion_asked_names_question" CHECK (("status" = 'ASKED') = ("questionId" IS NOT NULL));
ALTER TABLE "EditorQuestion" ADD CONSTRAINT "EditorQuestion_settled_when_not_queued" CHECK (("status" = 'QUEUED') = ("settledAt" IS NULL));
ALTER TABLE "EditorQuestion" ADD CONSTRAINT "EditorQuestion_dedupe_key_shape" CHECK ("dedupeKey" ~ '^[0-9a-f]{64}$');
ALTER TABLE "EditorQuestion" ADD CONSTRAINT "EditorQuestion_field_key_shape" CHECK ("fieldKey" ~ '^[a-z][a-z0-9_]{0,63}$');

ALTER TABLE "ShareLink" ADD CONSTRAINT "ShareLink_subject_known" CHECK ("subject" IN ('BIBLE', 'MAP'));
ALTER TABLE "ShareLink" ADD CONSTRAINT "ShareLink_map_kind" CHECK (
    ("subject" = 'BIBLE' AND "mapKind" IS NULL)
    OR ("subject" = 'MAP' AND "mapKind" IN ('RELATIONSHIP', 'PLOT', 'TIMELINE')));
ALTER TABLE "ShareLink" ADD CONSTRAINT "ShareLink_token_hash_shape" CHECK ("tokenHash" ~ '^[0-9a-f]{64}$');
ALTER TABLE "ShareLink" ADD CONSTRAINT "ShareLink_expiry_after_creation" CHECK ("expiresAt" > "createdAt");
-- The owner's answer 3: what a link shows is chosen per link. Sticky notes belong to a map: a bible link never carries them.
ALTER TABLE "ShareLink" ADD CONSTRAINT "ShareLink_sticky_notes_on_a_map" CHECK (NOT "includeStickyNotes" OR "subject" = 'MAP');
-- The owner's answer 13: opens are counted on the link, one atomic increment each; a count, never a viewer.
ALTER TABLE "ShareLink" ADD CONSTRAINT "ShareLink_view_count_counts" CHECK ("viewCount" >= 0);

-- A question in a collaborator's own words: code-worded (GENERATOR, so "Ask me this differently" refuses it), asked
-- plainly (no persona, no recommendation, no challenge). Its generator stays FRONTIER until a later deploy writes a
-- value of its own; the origin check admits that one pairing for it alone.
ALTER TABLE "Question" DROP CONSTRAINT "Question_generator_origin";
ALTER TABLE "Question" ADD CONSTRAINT "Question_generator_origin"
    CHECK ("origin" <> 'GENERATOR' OR "generator" <> 'FRONTIER' OR "editorAsked");
ALTER TABLE "Question" ADD CONSTRAINT "Question_editor_asked_shape" CHECK (
    NOT "editorAsked"
    OR ("origin" = 'GENERATOR' AND "generator" = 'FRONTIER' AND "mode" = 'FRONTIER' AND "personaKey" IS NULL
        AND "recommendedAnswer" IS NULL AND "challengeQuote" IS NULL AND cardinality("targetsFieldKeys") = 1));

-- ─── Grants ────────────────────────────────────────────────────────────

-- An invitation and a share link are revoked, never deleted by a request; an editor question is withdrawn.
REVOKE DELETE, TRUNCATE ON TABLE "WorkspaceInvite" FROM app_user;
REVOKE DELETE, TRUNCATE ON TABLE "ShareLink" FROM app_user;
REVOKE DELETE, TRUNCATE ON TABLE "EditorQuestion" FROM app_user;
REVOKE TRUNCATE ON TABLE "CommentThread", "Comment", "MembershipBookGrant" FROM app_user;

-- ─── Row-level security ────────────────────────────────────────────────

ALTER TABLE "MembershipBookGrant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MembershipBookGrant" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "MembershipBookGrant";
CREATE POLICY workspace_isolation ON "MembershipBookGrant"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "MembershipBookGrant";
CREATE POLICY superuser_bypass ON "MembershipBookGrant"
    USING (current_setting('role') != 'app_user');

ALTER TABLE "WorkspaceInvite" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WorkspaceInvite" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "WorkspaceInvite";
CREATE POLICY workspace_isolation ON "WorkspaceInvite"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "WorkspaceInvite";
CREATE POLICY superuser_bypass ON "WorkspaceInvite"
    USING (current_setting('role') != 'app_user');

ALTER TABLE "CommentThread" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CommentThread" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "CommentThread";
CREATE POLICY workspace_isolation ON "CommentThread"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "CommentThread";
CREATE POLICY superuser_bypass ON "CommentThread"
    USING (current_setting('role') != 'app_user');

ALTER TABLE "Comment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Comment" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "Comment";
CREATE POLICY workspace_isolation ON "Comment"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "Comment";
CREATE POLICY superuser_bypass ON "Comment"
    USING (current_setting('role') != 'app_user');

ALTER TABLE "EditorQuestion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EditorQuestion" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "EditorQuestion";
CREATE POLICY workspace_isolation ON "EditorQuestion"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "EditorQuestion";
CREATE POLICY superuser_bypass ON "EditorQuestion"
    USING (current_setting('role') != 'app_user');

ALTER TABLE "ShareLink" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ShareLink" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "ShareLink";
CREATE POLICY workspace_isolation ON "ShareLink"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "ShareLink";
CREATE POLICY superuser_bypass ON "ShareLink"
    USING (current_setting('role') != 'app_user');
