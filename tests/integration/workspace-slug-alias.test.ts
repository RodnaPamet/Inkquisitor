/**
 * collab-1 (audit A-118): a workspace provisioned before A-118 had a slug built from its owner's name
 * (`ada-quill-s-workspace`), and that slug is in every path — the request log's `route`, the span's `http.route`,
 * Sentry's route tag and the return addresses handed to Stripe. Migration 20261226050000 renames every such workspace
 * to a neutral slug, keeps the old one as its alias, and holds every slug neutral from then on whoever writes it. These
 * run against the real database: the rename, the trigger, and an old link still reaching its workspace — the gate's
 * claims, the server's lookup, a route's context and every address built from it, and the entry redirect — while the
 * alias reaches nothing for anybody who is not a member.
 */
const session: { userId: string | null } = { userId: null };
jest.mock('@/auth', () => ({
    auth: async () => (session.userId ? { user: { id: session.userId, email: 'x@example.test', name: null }, expires: '' } : null),
}));

import { prisma } from '@/lib/db';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { createWorkspaceWithDek } from '@/app-layer/repositories/workspace.repository';
import { getWorkspaceCtx, resolveWorkspaceMembership } from '@/app-layer/context';
import { entryRedirectPath, homePathFor } from '@/app-layer/usecases/entry-redirect';
import { readMembershipClaims } from '@/lib/auth/membership-claims';
import { checkWorkspaceAccess, gateClaimsOf } from '@/lib/auth/workspace-gate';
import { NEUTRAL_WORKSPACE_SLUG } from '@/lib/workspace/slug-alias';
import { addMember, createAccount, createBareUser, givePreA118Slug, neutraliseSlug } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());
afterEach(() => {
    session.userId = null;
});

const slugOf = async (workspaceId: string) => (await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { slug: true } })).slug;
const aliasOf = async (workspaceId: string) => (await prisma.workspaceSlugAlias.findUnique({ where: { workspaceId }, select: { slug: true } }))?.slug ?? null;

/** A workspace as the migration leaves one provisioned before A-118: renamed, its old slug its alias. */
async function renamedWorkspace() {
    const owner = await createAccount();
    const oldSlug = await givePreA118Slug(owner.workspaceId);
    expect(await slugOf(owner.workspaceId)).toBe(oldSlug);
    const newSlug = await neutraliseSlug(owner.workspaceId);
    if (!newSlug) throw new Error('the rename renamed nothing');
    return { owner, oldSlug, newSlug };
}

it('no workspace in the database has a slug built from a name: the migration renamed them all, and the trigger holds every new one', async () => {
    const [{ n }] = await prisma.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM "Workspace" WHERE "slug" !~ ${NEUTRAL_WORKSPACE_SLUG.source}`;
    expect(n).toBe(0);
    // Zero is never complete: the database does hold workspaces.
    const [{ all }] = await prisma.$queryRaw<Array<{ all: number }>>`SELECT count(*)::int AS "all" FROM "Workspace"`;
    expect(all).toBeGreaterThan(0);
});

describe('the rename (migration 20261226050000)', () => {
    it('gives a name-derived slug a neutral one and keeps the old one as the alias; once is enough', async () => {
        const { owner, oldSlug, newSlug } = await renamedWorkspace();
        expect(newSlug).toMatch(NEUTRAL_WORKSPACE_SLUG);
        expect(await slugOf(owner.workspaceId)).toBe(newSlug);
        expect(await aliasOf(owner.workspaceId)).toBe(oldSlug);
        // Already neutral: nothing renamed twice.
        expect(await neutraliseSlug(owner.workspaceId)).toBeNull();
        expect(await slugOf(owner.workspaceId)).toBe(newSlug);
        expect(await aliasOf(owner.workspaceId)).toBe(oldSlug);
    });

    it('leaves a neutral slug, and its workspace, alone', async () => {
        const owner = await createAccount();
        expect(owner.workspaceSlug).toMatch(NEUTRAL_WORKSPACE_SLUG);
        expect(await neutraliseSlug(owner.workspaceId)).toBeNull();
        expect(await slugOf(owner.workspaceId)).toBe(owner.workspaceSlug);
        expect(await aliasOf(owner.workspaceId)).toBeNull();
    });

    it('an alias is never neutral-shaped, so it can never name another workspace (CHECK)', async () => {
        const owner = await createAccount();
        await expect(prisma.workspaceSlugAlias.create({ data: { workspaceId: owner.workspaceId, slug: 'workspace-abcdef' } })).rejects.toThrow(/WorkspaceSlugAlias_not_neutral/);
    });

    it('the alias goes with its workspace', async () => {
        const { owner, oldSlug } = await renamedWorkspace();
        // As the purge deletes a workspace: the owning role.
        await prisma.workspace.delete({ where: { id: owner.workspaceId } });
        expect(await prisma.workspaceSlugAlias.findUnique({ where: { slug: oldSlug } })).toBeNull();
    });
});

describe('every slug stays neutral, whoever writes it (trigger workspace_slug_neutral)', () => {
    it('a name-derived slug given at creation, as a release from before A-118 still gives one during the roll, is replaced, and the writer is told the slug it got', async () => {
        const { workspace } = await runWithoutRls({ reason: 'test' }, (db) => createWorkspaceWithDek(db, { name: "Ada Quill's workspace", slug: `ada-quill-s-workspace-${Date.now()}` }));
        expect(workspace.slug).toMatch(NEUTRAL_WORKSPACE_SLUG);
        expect(await slugOf(workspace.id)).toBe(workspace.slug);
    });

    it('so is one written by an update', async () => {
        const owner = await createAccount();
        await prisma.$executeRaw`UPDATE "Workspace" SET "slug" = ${`ada-quill-${Date.now()}`} WHERE "id" = ${owner.workspaceId}`;
        expect(await slugOf(owner.workspaceId)).toMatch(NEUTRAL_WORKSPACE_SLUG);
    });
});

describe('an old link still reaches its workspace, for its members only', () => {
    it('the session\'s claim carries the alias, and the gate admits it', async () => {
        const { owner, oldSlug, newSlug } = await renamedWorkspace();
        const claims = await readMembershipClaims(owner.userId);
        expect(claims?.memberships).toEqual([expect.objectContaining({ slug: newSlug, previousSlug: oldSlug, workspaceId: owner.workspaceId })]);
        expect(checkWorkspaceAccess([oldSlug], claims?.memberships)).toBe('allow');
        expect(checkWorkspaceAccess([newSlug], claims?.memberships)).toBe('allow');
        // A workspace provisioned since carries no alias.
        const other = await createAccount();
        expect((await readMembershipClaims(other.userId))?.memberships[0]).not.toHaveProperty('previousSlug');
        expect(checkWorkspaceAccess([oldSlug], (await readMembershipClaims(other.userId))?.memberships)).toBe('cross_workspace');
    });

    it('the server resolves the alias to the workspace, and the context it builds carries the NEW slug', async () => {
        const { owner, oldSlug, newSlug } = await renamedWorkspace();
        expect(await resolveWorkspaceMembership(owner.userId, oldSlug)).toMatchObject({ workspaceId: owner.workspaceId, workspaceSlug: newSlug, role: 'OWNER' });
        session.userId = owner.userId;
        const ctx = await getWorkspaceCtx({ workspaceSlug: oldSlug });
        expect(ctx).toMatchObject({ workspaceId: owner.workspaceId, workspaceSlug: newSlug });
        // So the workspace's root sends a session whose claims name the new slug on to the new address (the entry
        // redirect), and so do claims that could not be read.
        const fresh = gateClaimsOf((await readMembershipClaims(owner.userId))!);
        expect(await entryRedirectPath({ kind: 'workspace', slug: oldSlug }, new URLSearchParams(), fresh)).toMatch(new RegExp(`^/w/${newSlug}/`));
        expect(await entryRedirectPath({ kind: 'workspace', slug: oldSlug }, new URLSearchParams(), null)).toMatch(new RegExp(`^/w/${newSlug}/`));
        expect(await entryRedirectPath({ kind: 'home', slug: null }, new URLSearchParams(), fresh)).toBe(`/w/${newSlug}`);
    });

    it('a session whose cookie was minted before the rename, claiming only the old slug, is sent to an address its own gate admits: the alias', async () => {
        const owner = await createAccount();
        const oldSlug = await givePreA118Slug(owner.workspaceId);
        // The claims as a cookie minted before the rename carries them: the old slug as the workspace's own, no alias.
        const stale = gateClaimsOf((await readMembershipClaims(owner.userId))!);
        expect(stale.memberships).toEqual([expect.not.objectContaining({ previousSlug: expect.anything() })]);
        const newSlug = await neutraliseSlug(owner.workspaceId);
        // The gate refuses the new slug for these claims, so no redirect may name it.
        expect(checkWorkspaceAccess([newSlug!], stale.memberships, stale.truncated)).toBe('cross_workspace');
        session.userId = owner.userId;
        for (const target of [
            { kind: 'home', slug: null },
            { kind: 'signup', slug: null },
            { kind: 'login', slug: null },
            { kind: 'workspace', slug: oldSlug },
        ] as const) {
            const to = await entryRedirectPath(target, new URLSearchParams(), stale);
            expect([target.kind, to]).toEqual([target.kind, expect.stringMatching(new RegExp(`^/w/${oldSlug}(/|$)`))]);
            const slug = new URL(to!, 'http://localhost').pathname.split('/')[2];
            expect([target.kind, checkWorkspaceAccess([slug], stale.memberships, stale.truncated)]).toEqual([target.kind, 'allow']);
        }
        // A capped claim list defers any slug to the server, so the new slug is the address there.
        expect(await homePathFor(owner.userId, { memberships: stale.memberships, truncated: true })).toBe(`/w/${newSlug}`);
    });

    it('a member added since reaches it at the alias too; a stranger is refused there exactly as at an unknown slug', async () => {
        const { owner, oldSlug } = await renamedWorkspace();
        const member = await createBareUser();
        await addMember(owner.workspaceId, member.id, 'EDITOR');
        expect(await resolveWorkspaceMembership(member.id, oldSlug)).toMatchObject({ workspaceId: owner.workspaceId, role: 'EDITOR' });
        const stranger = await createAccount();
        expect(await resolveWorkspaceMembership(stranger.userId, oldSlug)).toBeNull();
        session.userId = stranger.userId;
        await expect(getWorkspaceCtx({ workspaceSlug: oldSlug })).rejects.toMatchObject({ status: 404 });
        await expect(getWorkspaceCtx({ workspaceSlug: `unknown-${Date.now()}` })).rejects.toMatchObject({ status: 404 });
    });

    it('a deleted workspace is not reached at its alias, as it is not at its slug', async () => {
        const { owner, oldSlug, newSlug } = await renamedWorkspace();
        await prisma.$executeRaw`UPDATE "Workspace" SET "deletedAt" = now() AT TIME ZONE 'UTC' WHERE "id" = ${owner.workspaceId}`;
        expect(await resolveWorkspaceMembership(owner.userId, oldSlug)).toBeNull();
        expect(await resolveWorkspaceMembership(owner.userId, newSlug)).toBeNull();
    });
});
