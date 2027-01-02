/**
 * The permission set each workspace role grants (owner decision D4: OWNER,
 * EDITOR, READER).
 *
 * Permissions are KEYS, not roles: a route asks `requirePermission('members.manage')`
 * (`src/lib/security/permission-middleware.ts`), a usecase asks the same key
 * of `ctx.permissions`, and neither compares a role name. Adding a role, or a
 * custom role later, changes this table and nothing that reads it.
 *
 *   workspace.view     see the workspace                     all
 *   workspace.manage   rename, settings                      OWNER
 *   workspace.export   download everything the workspace     OWNER
 *                      holds, in one passphrase-protected
 *                      archive (Phase 5.H-a, D36)
 *   workspace.delete   delete the whole workspace (soft: 30  OWNER
 *                      days to restore, then purged; 5.H-a)
 *   workspace.billing  the Billing page: the plan, the       OWNER
 *                      month's usage against it, checkout
 *                      and the customer portal (Phase 7.1,
 *                      D43; everyone sees the month's meter
 *                      under workspace.view)
 *   members.view       see who belongs                       all
 *   members.manage     invite, change a role, remove         OWNER
 *   bible.view         read books and their bibles           all
 *   bible.edit         write books, bible elements, fields,  OWNER, EDITOR
 *                      relations; restore a version
 *   books.delete       delete a book (soft: 30 days to       OWNER
 *                      restore), list and restore the
 *                      workspace's deleted books (Phase 1.H)
 *   books.export       build a book's exports (DOCX, EPUB,   OWNER, EDITOR
 *                      print PDF, the bible as PDF and
 *                      Markdown), rebuild and download them,
 *                      upload its cover (Phase 6.2, D39)
 *   authorBio.edit     answer the author bio interview,      OWNER, EDITOR
 *                      draft and edit the workspace's bio
 *                      (Phase 6.3, D40: personal data about
 *                      the author; everyone reads it under
 *                      bible.view; EDITOR too by owner
 *                      decision, 2026-12-04)
 *   audit.view         read the audit trail                  OWNER
 *
 * Phase 7.3 (D46) adds COLLABORATORS: a membership with a `collaboratorKind` (CO_AUTHOR on the EDITOR role, EDITOR and
 * BETA_READER on the READER role) that reaches only the books it was granted (`src/app-layer/policies/book-scope.policy.ts`). Its
 * set is its role's with the workspace-wide keys taken away, and the collaboration keys its kind holds:
 *
 *   bible.export       download a book's bible as a Markdown   OWNER, EDITOR, READER, CO_AUTHOR
 *                      bundle or a PDF (answer 11, 2026-12-10:
 *                      a beta reader or an editor collaborator
 *                      reads the bible but does not take it away)
 *   series.view        read the workspace's series library,     OWNER, EDITOR, READER, CO_AUTHOR
 *                      its sources and facts (answer 12: a
 *                      co-author reads it; changing it stays
 *                      `workspace.shared`, full members only)
 *   books.create       make a new book (POST books, the        OWNER, EDITOR
 *                      welcome page, the sample book)
 *   books.share        create and revoke a read-only share      OWNER
 *                      link to a book's bible or a map
 *   workspace.shared   read and write what belongs to the       OWNER, EDITOR, READER
 *                      whole workspace rather than one book:
 *                      the series library and its facts, the
 *                      author bio, the workspace's defaults
 *   comments.view      read comment threads                     OWNER, EDITOR, READER, every collaborator
 *   comments.write     start a thread, reply, edit or delete    OWNER, EDITOR, every collaborator
 *                      one's own comment
 *   comments.moderate  delete ANYONE's comment (audited         OWNER
 *                      COMMENT_DELETED, deletedAs OWNER; owner
 *                      decision 2026-12-22, round 2): never a
 *                      collaborator or an EDITOR; edits stay
 *                      the writer's alone
 *   comments.resolve   resolve or reopen any thread             OWNER, EDITOR, CO_AUTHOR
 *   interview.ask      add one's own question to an             OWNER, EDITOR, CO_AUTHOR, EDITOR collaborator
 *                      interview's queue ("editor questions")
 *   game.run           link a game's engine folder, start,      OWNER, EDITOR
 *                      read and stop a run on it, and approve
 *                      what a tool would change (Phase 13.2,
 *                      D77; never a collaborator, Q31: it acts
 *                      on this computer, outside any one book)
 *   game.study         declare a study of a game, read it,      OWNER, EDITOR
 *                      record evidence in it and delete it
 *                      (Phase 17.1, D81, D82; never a
 *                      collaborator: a study belongs to the
 *                      author, not to one book)
 *
 * The owner's answers (D46, 2026-12-10), each a constant in `src/lib/collaboration/vocabulary.ts`: a BETA_READER comments
 * and does not resolve (`BETA_READER_MAY_COMMENT`); a CO_AUTHOR exports its granted books (`books.export`,
 * `CO_AUTHOR_MAY_EXPORT`), downloads their bibles (`bible.export`) and reads the series library (`series.view`); no
 * collaborator ever holds `workspace.export`.
 *
 * Adapted from inflect-compliance's `src/lib/permissions.ts` (see
 * docs/carve-manifest.md): the shape (a nested record of booleans, resolved
 * once per request from the role) is inflect's; the domains are Inkquisitor's.
 */
import type { WorkspaceRole } from '@/app-layer/types';
import { BETA_READER_MAY_COMMENT, CO_AUTHOR_MAY_EXPORT, CO_AUTHOR_MAY_EXPORT_BIBLE, CO_AUTHOR_MAY_READ_SERIES, type CollaboratorKind } from '@/lib/collaboration/vocabulary';

export interface PermissionSet {
    workspace: { view: boolean; manage: boolean; export: boolean; delete: boolean; billing: boolean; shared: boolean };
    members: { view: boolean; manage: boolean };
    bible: { view: boolean; edit: boolean; export: boolean };
    /** Phase 7.3 (D46, answer 12): reading the workspace's series library. */
    series: { view: boolean };
    books: { delete: boolean; export: boolean; create: boolean; share: boolean };
    authorBio: { edit: boolean };
    audit: { view: boolean };
    /** Phase 7.3 (D46). */
    comments: { view: boolean; write: boolean; resolve: boolean; moderate: boolean };
    interview: { ask: boolean };
    /** Phase 13.2 (D77, Q31): the engine work of a game. */
    game: { run: boolean; study: boolean };
    /**
     * Phase 8.2 (D65): reading the built-in story-pattern catalogue. Every member and every collaborator, on every plan.
     * Phase 8.3 (D58): `plan`, changing a book's recombination plans: OWNER and EDITOR, and a co-author on its granted
     * books (catalogue pins only). A plan is read with `bible.view`.
     */
    patterns: { view: boolean; plan: boolean };
}

/** `'members.manage'`, … — every leaf of `PermissionSet`, compile-time exhaustive. */
export type PermissionKey = {
    [Domain in keyof PermissionSet]: `${Domain & string}.${keyof PermissionSet[Domain] & string}`;
}[keyof PermissionSet];

const ROLE_PERMISSIONS: Readonly<Record<WorkspaceRole, PermissionSet>> = {
    OWNER: {
        workspace: { view: true, manage: true, export: true, delete: true, billing: true, shared: true },
        members: { view: true, manage: true },
        bible: { view: true, edit: true, export: true },
        series: { view: true },
        books: { delete: true, export: true, create: true, share: true },
        authorBio: { edit: true },
        audit: { view: true },
        comments: { view: true, write: true, resolve: true, moderate: true },
        interview: { ask: true },
        game: { run: true, study: true },
        patterns: { view: true, plan: true },
    },
    EDITOR: {
        workspace: { view: true, manage: false, export: false, delete: false, billing: false, shared: true },
        members: { view: true, manage: false },
        bible: { view: true, edit: true, export: true },
        series: { view: true },
        books: { delete: false, export: true, create: true, share: false },
        authorBio: { edit: true },
        audit: { view: false },
        comments: { view: true, write: true, resolve: true, moderate: false },
        interview: { ask: true },
        game: { run: true, study: true },
        patterns: { view: true, plan: true },
    },
    READER: {
        workspace: { view: true, manage: false, export: false, delete: false, billing: false, shared: true },
        members: { view: true, manage: false },
        bible: { view: true, edit: false, export: true },
        series: { view: true },
        books: { delete: false, export: false, create: false, share: false },
        authorBio: { edit: false },
        audit: { view: false },
        comments: { view: true, write: false, resolve: false, moderate: false },
        interview: { ask: false },
        game: { run: false, study: false },
        patterns: { view: true, plan: false },
    },
};

/** A fresh copy, so a caller cannot mutate the table. A full member's set (no collaborator kind). */
export function getPermissionsForRole(role: WorkspaceRole): PermissionSet {
    return structuredClone(ROLE_PERMISSIONS[role]);
}

/**
 * Phase 7.3 (D46): what a COLLABORATOR holds. Its role's set with every workspace-wide key taken away (the member
 * list, the series library and bio, making books, billing, export of the workspace), then the collaboration keys
 * its kind holds. Never wider than its role's set.
 */
const COLLABORATOR_GRANTS: Readonly<
    Record<CollaboratorKind, { comments: Omit<PermissionSet['comments'], 'moderate'>; ask: boolean; edit: boolean; export: boolean; bibleExport: boolean; seriesView: boolean }>
> = {
    CO_AUTHOR: { comments: { view: true, write: true, resolve: true }, ask: true, edit: true, export: CO_AUTHOR_MAY_EXPORT, bibleExport: CO_AUTHOR_MAY_EXPORT_BIBLE, seriesView: CO_AUTHOR_MAY_READ_SERIES },
    EDITOR: { comments: { view: true, write: true, resolve: false }, ask: true, edit: false, export: false, bibleExport: false, seriesView: false },
    BETA_READER: { comments: { view: BETA_READER_MAY_COMMENT, write: BETA_READER_MAY_COMMENT, resolve: false }, ask: false, edit: false, export: false, bibleExport: false, seriesView: false },
};

/** The set a membership holds: its role's, or a collaborator's when `collaboratorKind` is set. */
export function permissionsFor(role: WorkspaceRole, collaboratorKind: CollaboratorKind | null | undefined): PermissionSet {
    const base = getPermissionsForRole(role);
    if (!collaboratorKind) return base;
    const grant = COLLABORATOR_GRANTS[collaboratorKind];
    return {
        workspace: { view: true, manage: false, export: false, delete: false, billing: false, shared: false },
        members: { view: false, manage: false },
        bible: { view: true, edit: base.bible.edit && grant.edit, export: base.bible.export && grant.bibleExport },
        series: { view: base.series.view && grant.seriesView },
        books: { delete: false, export: base.books.export && grant.export, create: false, share: false },
        authorBio: { edit: false },
        audit: { view: false },
        // A collaborator never deletes somebody else's comment: `moderate` is the workspace OWNER's alone.
        comments: { view: base.comments.view && grant.comments.view, write: grant.comments.write && grant.comments.view, resolve: grant.comments.resolve, moderate: false },
        interview: { ask: grant.ask },
        // What a tool changes is on this computer, and belongs to no one book (Q31).
        // Nor does a collaborator study a game here: the evidence room is the workspace's own (17.1).
        game: { run: false, study: false },
        // The catalogue is public-domain works and our own wording: nothing of the workspace's (8.2, D65).
        // A plan is a book's, so a co-author changes those of its granted books (D58): pinning catalogue patterns only,
        // since the workspace's own library (8.5b) is a full member's.
        patterns: { view: base.patterns.view, plan: base.patterns.plan && grant.edit },
    };
}

export function hasPermission(permissions: PermissionSet, key: PermissionKey): boolean {
    const [domain, action] = key.split('.') as [keyof PermissionSet, string];
    const bag = permissions[domain] as Record<string, boolean> | undefined;
    return bag?.[action] === true;
}

/** Every key, for tests and for the permission table in the docs. */
export const ALL_PERMISSION_KEYS: readonly PermissionKey[] = (
    Object.entries(ROLE_PERMISSIONS.OWNER) as Array<[keyof PermissionSet, Record<string, boolean>]>
).flatMap(([domain, bag]) => Object.keys(bag).map((action) => `${domain}.${action}` as PermissionKey));
