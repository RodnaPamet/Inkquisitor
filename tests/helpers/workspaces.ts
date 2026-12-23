/**
 * Integration-test fixtures for people and workspaces, built through the
 * product's own provisioning path (`provisionAccountWithWorkspace`), so a
 * fixture workspace has its data key, its OWNER and its audit rows exactly as
 * a sign-up would leave them. Emails are unique per call: suites share one
 * database and never clean the append-only audit trail.
 */
import { randomBytes } from 'node:crypto';
import type { WorkspaceRole } from '@prisma/client';
import { prisma } from '@/lib/db';
import { provisionAccountWithWorkspace, type ProvisionedAccount } from '@/app-layer/usecases/sign-up';
import { getPermissionsForRole } from '@/lib/permissions';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { booksScope, fullMemberBookScope } from '@/lib/db/book-scope';

/**
 * The book scope of a full member (issue #111), for a test's own scope object: what `memberContext` gives a membership
 * row with no collaborator kind. A collaborator's is `collaboratorScope(bookIds)`.
 */
export const MEMBER_SCOPE = fullMemberBookScope({ collaboratorKind: null });
export const collaboratorScope = (bookIds: readonly string[]) => booksScope(bookIds);

export function uniqueEmail(label = 'author'): string {
    return `${label}-${randomBytes(6).toString('hex')}@example.test`;
}

export async function createAccount(
    options: { email?: string; name?: string; workspaceName?: string; emailVerified?: Date | null } = {},
): Promise<ProvisionedAccount & { email: string }> {
    const email = options.email ?? uniqueEmail();
    const created = await provisionAccountWithWorkspace({
        email,
        name: options.name ?? 'Test Author',
        // As a sign-in leaves it: the provider proved the address.
        emailVerified: options.emailVerified === undefined ? new Date() : options.emailVerified,
        method: 'test-sign-in',
        workspaceName: options.workspaceName ?? `Desk ${randomBytes(3).toString('hex')}`,
    });
    return { ...created, email };
}

/**
 * The `account` a provider sign-in hands next-auth's callbacks for `userId`: a Google identity linked to the fixture
 * account (made on first use), as a real first sign-in leaves one. Sign-in is social only, so a test that drives the
 * `jwt` callback signs in this way.
 */
export async function providerAccountFor(userId: string): Promise<{ provider: 'google'; type: 'oauth'; providerAccountId: string }> {
    const providerAccountId = `fixture-google-${userId}`;
    await prisma.account.upsert({
        where: { provider_providerAccountId: { provider: 'google', providerAccountId } },
        create: { userId, provider: 'google', providerAccountId, type: 'oauth' },
        update: {},
    });
    return { provider: 'google', type: 'oauth', providerAccountId };
}

/** A user with no workspace of their own (a future invitee). */
export async function createBareUser(email = uniqueEmail('member')): Promise<{ id: string; email: string }> {
    return prisma.user.create({ data: { email, name: 'Member' }, select: { id: true, email: true } });
}

/** Add `userId` to a workspace directly (no invitation flow exists yet). */
export async function addMember(workspaceId: string, userId: string, role: WorkspaceRole): Promise<{ id: string }> {
    return prisma.workspaceMembership.create({ data: { workspaceId, userId, role }, select: { id: true } });
}

export function workspaceCtx(account: { userId: string; workspaceId: string; workspaceSlug: string }, role: WorkspaceRole = 'OWNER'): WorkspaceRequestContext {
    return {
        requestId: `test-${randomBytes(4).toString('hex')}`,
        userId: account.userId,
        workspaceId: account.workspaceId,
        workspaceSlug: account.workspaceSlug,
        role,
        permissions: getPermissionsForRole(role),
        bookScope: MEMBER_SCOPE,
    };
}

/**
 * collab-1 (audit A-118): leave `workspaceId` as provisioning left a workspace before A-118 — its slug built from a name
 * (`ada-quill-s-workspace`). The database now rewrites any such slug (trigger `workspace_slug_neutral`), so this sets
 * it with the triggers held off (`session_replication_role = replica`, superuser only), as the rows that migration
 * 20261226050000 renamed were written. Returns the slug set, unique per call.
 */
export async function givePreA118Slug(workspaceId: string, label = 'ada-quill-s-workspace'): Promise<string> {
    const slug = `${label}-${randomBytes(4).toString('hex')}`;
    await prisma.$transaction([
        prisma.$executeRaw`SET LOCAL session_replication_role = replica`,
        prisma.$executeRaw`UPDATE "Workspace" SET "slug" = ${slug} WHERE "id" = ${workspaceId}`,
    ]);
    return slug;
}

/** The migration's rename of one workspace (`workspace_slug_neutralise`): its new neutral slug, or null when it had one. */
export async function neutraliseSlug(workspaceId: string): Promise<string | null> {
    const [row] = await prisma.$queryRaw<Array<{ slug: string | null }>>`SELECT workspace_slug_neutralise(${workspaceId}) AS slug`;
    return row?.slug ?? null;
}
