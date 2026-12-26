/**
 * Workspace memberships. Workspace-scoped: inside `runInWorkspaceContext`
 * the `workspace_isolation` policy limits every query to the context's
 * workspace, and every query here ALSO filters by `workspaceId` (defence in
 * depth, and a clear empty result when the app is right). The two lookups
 * that run before a context exists (`findForGate`, `listForUser`) take the
 * plain client from `runWithoutRls`.
 */
import type { Prisma, WorkspaceRole } from '@prisma/client';
import { isNeutralWorkspaceSlug } from '@/lib/workspace/slug-alias';

type Db = Prisma.TransactionClient;

/** Phase 7.3: the books one collaborator's membership may name (more than any invitation or grant change allows). */
export const MEMBERSHIP_GRANTS_READ_MAX = 200;

export const MembershipRepository = {
    create(db: Db, data: { workspaceId: string; userId: string; role: WorkspaceRole; collaboratorKind?: string | null }) {
        return db.workspaceMembership.create({ data, select: { id: true, role: true } });
    },

    /** Phase 7.3 (D46): the workspace's collaborators, counted (`COLLABORATORS_MAX`). */
    countCollaborators(db: Db, workspaceId: string) {
        return db.workspaceMembership.count({ where: { workspaceId, collaboratorKind: { not: null } } });
    },

    /**
     * The gate's lookup: the workspace by slug (or by its alias, collab-1) and the user's membership in it. A DELETED
     * workspace (Phase 5.H-a) is not found: deleting it closes it to every member at once, as a missing one.
     */
    async findForGate(db: Db, slug: string, userId: string) {
        const select = {
            id: true,
            slug: true,
            name: true,
            memberships: {
                where: { userId },
                select: { id: true, role: true, collaboratorKind: true, bookGrants: { select: { bookId: true }, take: MEMBERSHIP_GRANTS_READ_MAX } },
                take: 1,
            },
        } as const;
        const bySlug = await db.workspace.findFirst({ where: { slug, deletedAt: null }, select });
        // collab-1 (A-118): a slug from before A-118 is its workspace's ALIAS, and still reaches it; the row answered
        // carries the workspace's own (neutral) slug, so every address built from it is the new one. A neutral slug is
        // never an alias (src/lib/workspace/slug-alias.ts), so it costs no second read.
        if (bySlug || isNeutralWorkspaceSlug(slug)) return bySlug;
        return db.workspace.findFirst({ where: { slugAlias: { is: { slug } }, deletedAt: null }, select });
    },

    /**
     * collab-1: the alias (its slug from before A-118) of the LIVE workspace whose own slug is `slug`, or null. The
     * entry redirects ask it only for a session whose claims do not admit the workspace's own slug
     * (`gateAdmittedSlug`), so the address they answer is one that session's gate admits.
     */
    aliasOfSlug(db: Db, slug: string) {
        return db.workspaceSlugAlias.findFirst({ where: { workspace: { slug, deletedAt: null } }, select: { slug: true } }).then((row) => row?.slug ?? null);
    },

    /** The user's LIVE workspaces (a deleted one is left out, 5.H-a), oldest membership first. */
    listForUser(db: Db, userId: string, take: number) {
        return db.workspaceMembership.findMany({
            where: { userId, workspace: { deletedAt: null } },
            orderBy: { createdAt: 'asc' },
            take,
            select: { role: true, collaboratorKind: true, workspace: { select: { id: true, slug: true } } },
        });
    },

    countForUser(db: Db, userId: string) {
        return db.workspaceMembership.count({ where: { userId } });
    },

    listForWorkspace(db: Db, workspaceId: string, take = 200) {
        return db.workspaceMembership.findMany({
            where: { workspaceId },
            orderBy: { createdAt: 'asc' },
            take,
            select: {
                id: true,
                role: true,
                collaboratorKind: true,
                createdAt: true,
                user: { select: { id: true, name: true, email: true } },
                bookGrants: { select: { bookId: true }, take: MEMBERSHIP_GRANTS_READ_MAX },
            },
        });
    },

    find(db: Db, workspaceId: string, membershipId: string) {
        return db.workspaceMembership.findFirst({
            where: { id: membershipId, workspaceId },
            select: { id: true, role: true, userId: true, collaboratorKind: true },
        });
    },

    /** `userId`'s own membership in the workspace (the actor's current role, re-read inside a transaction). */
    /** Phase 7.3 (D46): whether the account with this (normalised) address is a member — ONE exact lookup, never a list scanned. */
    async hasMemberWithEmail(db: Db, workspaceId: string, email: string): Promise<boolean> {
        return (await db.workspaceMembership.findFirst({ where: { workspaceId, user: { email } }, select: { id: true } })) !== null;
    },

    /**
     * Phase 7.3 (D46 answer 12): these people's memberships as they stand (role and collaborator kind), for a decision
     * that must be made on a named person's CURRENT authority, not the caller's (a series fact from an interview answer).
     */
    listForUsers(db: Db, workspaceId: string, userIds: readonly string[]) {
        if (userIds.length === 0) return Promise.resolve([]);
        return db.workspaceMembership.findMany({
            where: { workspaceId, userId: { in: [...userIds] } },
            take: userIds.length,
            select: { userId: true, role: true, collaboratorKind: true },
        });
    },

    findForUser(db: Db, workspaceId: string, userId: string) {
        return db.workspaceMembership.findFirst({
            where: { workspaceId, userId },
            select: { id: true, role: true, collaboratorKind: true, bookGrants: { select: { bookId: true }, take: MEMBERSHIP_GRANTS_READ_MAX } },
        });
    },

    /**
     * Phase 4.2: the workspace's longest-standing member of a role (the nightly continuity check runs as an OWNER, else an
     * EDITOR). Phase 7.3: a FULL member only — a collaborator (a co-author holds the EDITOR role) is never a job's actor.
     */
    oldestOfRole(db: Db, workspaceId: string, role: WorkspaceRole) {
        return db.workspaceMembership.findFirst({ where: { workspaceId, role, collaboratorKind: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { userId: true, role: true, collaboratorKind: true } });
    },

    countOwners(db: Db, workspaceId: string) {
        return db.workspaceMembership.count({ where: { workspaceId, role: 'OWNER' } });
    },

    updateRole(db: Db, workspaceId: string, membershipId: string, role: WorkspaceRole) {
        return db.workspaceMembership.updateMany({ where: { id: membershipId, workspaceId }, data: { role } });
    },

    remove(db: Db, workspaceId: string, membershipId: string) {
        return db.workspaceMembership.deleteMany({ where: { id: membershipId, workspaceId } });
    },
};
