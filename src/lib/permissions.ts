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
 * Adapted from inflect-compliance's `src/lib/permissions.ts` (see
 * docs/carve-manifest.md): the shape (a nested record of booleans, resolved
 * once per request from the role) is inflect's; the domains are Inkquisitor's.
 */
import type { WorkspaceRole } from '@/app-layer/types';

export interface PermissionSet {
    workspace: { view: boolean; manage: boolean; export: boolean; delete: boolean; billing: boolean };
    members: { view: boolean; manage: boolean };
    bible: { view: boolean; edit: boolean };
    books: { delete: boolean; export: boolean };
    authorBio: { edit: boolean };
    audit: { view: boolean };
}

/** `'members.manage'`, … — every leaf of `PermissionSet`, compile-time exhaustive. */
export type PermissionKey = {
    [Domain in keyof PermissionSet]: `${Domain & string}.${keyof PermissionSet[Domain] & string}`;
}[keyof PermissionSet];

const ROLE_PERMISSIONS: Readonly<Record<WorkspaceRole, PermissionSet>> = {
    OWNER: {
        workspace: { view: true, manage: true, export: true, delete: true, billing: true },
        members: { view: true, manage: true },
        bible: { view: true, edit: true },
        books: { delete: true, export: true },
        authorBio: { edit: true },
        audit: { view: true },
    },
    EDITOR: {
        workspace: { view: true, manage: false, export: false, delete: false, billing: false },
        members: { view: true, manage: false },
        bible: { view: true, edit: true },
        books: { delete: false, export: true },
        authorBio: { edit: true },
        audit: { view: false },
    },
    READER: {
        workspace: { view: true, manage: false, export: false, delete: false, billing: false },
        members: { view: true, manage: false },
        bible: { view: true, edit: false },
        books: { delete: false, export: false },
        authorBio: { edit: false },
        audit: { view: false },
    },
};

/** A fresh copy, so a caller cannot mutate the table. */
export function getPermissionsForRole(role: WorkspaceRole): PermissionSet {
    return structuredClone(ROLE_PERMISSIONS[role]);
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
