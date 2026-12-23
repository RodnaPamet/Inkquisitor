/**
 * Issue #12 and the restore bug, through the real `jwt` callback and a real database: a session's membership claims
 * are read again once older than MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS on a pass that writes the cookie back (NextAuth's
 * route), and on an explicit update. A workspace joined after sign-in appears, a removed membership drops, a deleted
 * workspace drops and a restored one comes back — without signing in again. A session started after a deletion does
 * not list the workspace until the restore's update reads it.
 */
import type { JWT } from 'next-auth/jwt';
import type { Account, Session, User } from 'next-auth';
import { prisma } from '@/lib/db';
import { authOptions } from '@/auth';
import { MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS } from '@/lib/auth/claims-age';
import { runWritingSessionCookie } from '@/lib/auth/claims-refresh';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { restoreWorkspace } from '@/app-layer/usecases/workspace-deletion';
import { firstWorkspaceSlug, holdsAdmittedWorkspace } from '@/app-layer/context';
import { homePathFor, loginPathFor } from '@/app-layer/usecases/entry-redirect';
import { TEST_BILLING_ENV } from '../helpers/fake-stripe';
import { addMember, createAccount, createBareUser, providerAccountFor } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

type JwtCallback = (params: { token: JWT; user?: User; account?: Account | null; trigger?: 'signIn' | 'signUp' | 'update' }) => Promise<JWT>;
const jwt = authOptions.callbacks!.jwt as unknown as JwtCallback;

async function signIn(account: { userId: string; email: string }): Promise<JWT> {
    return jwt({
        token: { email: account.email, sub: account.userId },
        user: { id: account.userId, email: account.email },
        account: await providerAccountFor(account.userId),
        trigger: 'signIn',
    });
}

/** A later pass on NextAuth's own route (the cookie is written back). */
const routePass = (token: JWT) => runWritingSessionCookie(() => jwt({ token }));
/** A server read (`auth()` in a page or route handler): the cookie is never written back. */
const serverRead = (token: JWT) => jwt({ token });
const update = (token: JWT) => runWritingSessionCookie(() => jwt({ token, trigger: 'update' }));
/** The claims as they would be after one refresh age. */
const age = (token: JWT): JWT => ({ ...token, claimsReadAt: (token.claimsReadAt ?? 0) - MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS });
const slugs = (token: JWT) => (token.memberships ?? []).map((m) => m.slug).sort();

async function markDeleted(workspaceId: string) {
    await runWithoutRls({ reason: 'test' }, (db) => db.$executeRaw`UPDATE "Workspace" SET "deletedAt" = now() AT TIME ZONE 'UTC' WHERE "id" = ${workspaceId}`);
}

it('the session carries the account\'s STORED address, never the one the provider answered with (issue #106 item 6)', async () => {
    const me = await createAccount();
    // The provider's profile names another address (a linked identity, a relay address, one changed at the provider):
    // NextAuth copies it onto the token before the callback runs.
    const providerAddress = `provider-${me.userId}@relay.example.com`;
    let token = await jwt({
        token: { email: providerAddress, sub: me.userId },
        user: { id: me.userId, email: providerAddress },
        account: await providerAccountFor(me.userId),
        trigger: 'signIn',
    });
    expect(token.email).toBe(me.email);
    const session = await (authOptions.callbacks!.session as unknown as (p: { session: Session; token: JWT }) => Promise<Session>)({ session: { expires: '' } as Session, token });
    expect(session.user.email).toBe(me.email);
    expect(JSON.stringify(token)).not.toContain(providerAddress);

    // The stored address is read again with the claims (an update, or a stale pass on the session route).
    const stored = `stored-${me.userId}@example.com`;
    await runWithoutRls({ reason: 'test' }, (db) => db.user.update({ where: { id: me.userId }, data: { email: stored } }));
    token = await update(token);
    expect(token.email).toBe(stored);
});

it('a sign-in stamps the read time', async () => {
    const a = await createAccount();
    const before = Math.floor(Date.now() / 1000);
    const token = await signIn(a);
    expect(token.claimsReadAt).toBeGreaterThanOrEqual(before);
});

it('a workspace joined after sign-in reaches the claims once they are stale, on the session route only', async () => {
    const me = await createAccount();
    const other = await createAccount();
    let token = await signIn(me);
    await addMember(other.workspaceId, me.userId, 'EDITOR');

    // Fresh: nothing is read, on either kind of pass.
    token = await routePass(token);
    token = await serverRead(token);
    expect(slugs(token)).toEqual([me.workspaceSlug]);

    // Stale, but a server read (whose cookie is never written) reads nothing.
    token = await serverRead(age(token));
    expect(slugs(token)).toEqual([me.workspaceSlug]);

    // Stale on the session route: read again.
    token = await routePass(token);
    expect(slugs(token)).toEqual([me.workspaceSlug, other.workspaceSlug].sort());
});

it('a removed membership and a deleted workspace drop from stale claims', async () => {
    const me = await createAccount();
    const other = await createAccount();
    const third = await createAccount();
    const membership = await addMember(other.workspaceId, me.userId, 'EDITOR');
    await addMember(third.workspaceId, me.userId, 'READER');
    let token = await signIn(me);
    expect(slugs(token)).toHaveLength(3);

    await prisma.workspaceMembership.delete({ where: { id: membership.id } });
    await markDeleted(third.workspaceId);
    token = await routePass(age(token));
    expect(slugs(token)).toEqual([me.workspaceSlug]);
});

it('the restore bug: a session started after the deletion lists the workspace once the restore updates it', async () => {
    const me = await createAccount();
    await markDeleted(me.workspaceId);
    // Signed out and in again after the deletion: the claims leave the deleted workspace out.
    let token = await signIn(me);
    expect(token.memberships).toEqual([]);

    const { slug } = await restoreWorkspace({ requestId: 'test', userId: me.userId }, me.workspaceId);
    expect(slug).toBe(me.workspaceSlug);
    // Without the update the fresh claims would still turn the author away at the gate…
    expect(slugs(await routePass({ ...token }))).toEqual([]);
    // …the restore's explicit update reads them at once.
    token = await update(token);
    expect(token.memberships).toEqual([{ slug: me.workspaceSlug, workspaceId: me.workspaceId, role: 'OWNER' }]);
});

it('a bumped sessionVersion still THROWS on a stale pass', async () => {
    const me = await createAccount();
    const token = await signIn(me);
    await prisma.user.update({ where: { id: me.userId }, data: { sessionVersion: { increment: 1 } } });
    await expect(routePass(age(token))).rejects.toMatchObject({ reason: 'session_version_bumped' });
});

describe('the no-workspace page refreshes only for a workspace the layout would admit', () => {
    const SAAS_KEYS = Object.keys(TEST_BILLING_ENV).filter((k) => k !== 'NODE_ENV') as Array<Exclude<keyof typeof TEST_BILLING_ENV, 'NODE_ENV'>>;
    beforeAll(() => {
        for (const k of SAAS_KEYS) process.env[k] = TEST_BILLING_ENV[k];
    });
    afterAll(() => {
        for (const k of SAAS_KEYS) delete process.env[k];
    });
    const setPlan = (workspaceId: string, plan: 'FREE' | 'PRO') =>
        runWithoutRls({ reason: 'test' }, (db) =>
            db.billingAccount.upsert({ where: { workspaceId }, create: { workspaceId, plan, status: plan === 'FREE' ? 'NONE' : 'ACTIVE' }, update: { plan } }),
        );

    it('a full member: yes; none at all, or only a deleted workspace: no', async () => {
        const me = await createAccount();
        expect(await holdsAdmittedWorkspace(me.userId)).toBe(true);
        expect(await holdsAdmittedWorkspace((await createBareUser()).id)).toBe(false);
        await markDeleted(me.workspaceId);
        expect(await holdsAdmittedWorkspace(me.userId)).toBe(false);
    });

    it('a collaborator past a downgrade: no, as the layout refuses it; on a plan with collaborators: yes', async () => {
        const owner = await createAccount();
        const editor = await createBareUser();
        await prisma.workspaceMembership.create({ data: { workspaceId: owner.workspaceId, userId: editor.id, role: 'READER', collaboratorKind: 'EDITOR' } });
        await setPlan(owner.workspaceId, 'FREE');
        expect(await holdsAdmittedWorkspace(editor.id)).toBe(false);
        await setPlan(owner.workspaceId, 'PRO');
        expect(await holdsAdmittedWorkspace(editor.id)).toBe(true);
    });

    it('home and the post-sign-in redirect go to the first workspace the layout admits, past an older refused seat (A-5)', async () => {
        const downgraded = await createAccount();
        const pro = await createAccount();
        const person = await createBareUser();
        // The older seat is in a workspace whose plan dropped collaborators; the later one is admitted.
        const joined = Date.now() - 60_000;
        await prisma.workspaceMembership.create({ data: { workspaceId: downgraded.workspaceId, userId: person.id, role: 'READER', collaboratorKind: 'EDITOR', createdAt: new Date(joined) } });
        await prisma.workspaceMembership.create({ data: { workspaceId: pro.workspaceId, userId: person.id, role: 'READER', collaboratorKind: 'EDITOR', createdAt: new Date(joined + 1_000) } });
        await setPlan(downgraded.workspaceId, 'FREE');
        await setPlan(pro.workspaceId, 'PRO');

        expect(await firstWorkspaceSlug(person.id)).toBe(pro.workspaceSlug);
        expect(await homePathFor(person.id, null)).toBe(`/w/${pro.workspaceSlug}`);
        expect(await loginPathFor(person.id, null, null)).toBe(`/w/${pro.workspaceSlug}`);

        // With no workspace left that admits them, home is /no-workspace, never a refused workspace.
        await setPlan(pro.workspaceId, 'FREE');
        expect(await firstWorkspaceSlug(person.id)).toBeNull();
        expect(await homePathFor(person.id, null)).toBe('/no-workspace');

        // A full membership is admitted whatever the plan, and the oldest admitted one wins.
        await setPlan(downgraded.workspaceId, 'PRO');
        expect(await firstWorkspaceSlug(person.id)).toBe(downgraded.workspaceSlug);
    });
});
