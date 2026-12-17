/**
 * THE DAILY DATA RETENTION (owner decisions 2026-12-12: #123, #115, #79), against a real database:
 *
 *   - an invitation is deleted 30 days after it ENDED (accepted, revoked or expired, whichever came first) and not a
 *     moment before; an open one never; one in a deleted workspace is left to that workspace's purge
 *   - a share link likewise, 30 days after it was revoked or expired
 *   - a session 90 days after it was revoked or expired; a live one never, and a deleted row reads as `missing` (the
 *     jwt callback's refusal), so no deletion signs anybody in or out
 *   - a processed Stripe event id 90 days after it was recorded; the webhook refuses, unrecorded, an event Stripe
 *     created more than 60 days ago, so no delivery outlives its id
 *   - #79: an account whose deletion request stands is KEPT while it holds any membership (an invitation accepted after
 *     the request delays the deletion and does not cancel it), and is deleted once its last membership ends without a
 *     purge; an account that never asked is never touched
 *   - an account holding an author's resolution of a contradiction (an AUTHOR_RESOLUTION fact it decided) in a live
 *     workspace is deleted all the same, by the job and by a workspace purge: the fact stays, its decider cleared
 *   - the purge's row lock on the account: a membership written while the purge decides waits for it, or is waited
 *     for, and is never deleted by the account's cascade; a redemption the deletion beats is refused ACCOUNT_GONE and
 *     leaves its invitation open
 *
 * Every age is the database's clock: rows are placed an hour inside and an hour outside each window from `now()`.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { prisma } from '@/lib/db';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { decideFactProposal } from '@/app-layer/usecases/fact-proposals';
import { createInvite, redeemInvite } from '@/app-layer/usecases/invites';
import { removeMember } from '@/app-layer/usecases/members';
import { accountDeletionPending, purgeAccountsAskingDeletion, runDataRetention } from '@/app-layer/usecases/data-retention';
import { purgeDeletedWorkspaces, requestWorkspaceDeletion } from '@/app-layer/usecases/workspace-deletion';
import { handleStripeWebhook } from '@/app-layer/usecases/stripe-webhook';
import { verifySession } from '@/lib/security/session-tracker';
import {
    ENDED_INVITE_RETENTION_DAYS,
    ENDED_SESSION_RETENTION_DAYS,
    ENDED_SHARE_LINK_RETENTION_DAYS,
    STRIPE_EVENT_MAX_AGE_DAYS,
    STRIPE_EVENT_RETENTION_DAYS,
} from '@/lib/data-retention';
import { FakeStripe, signedEvent, TEST_BILLING_ENV } from '../helpers/fake-stripe';
import { ageExtractor, extractPending } from '../helpers/facts';
import { addMember, createAccount, createBareUser, uniqueEmail, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());
jest.setTimeout(120_000);

const removeJobs = async () => ({ removed: 0, active: 0, cut: false });
const noObjects = async () => 0;
const HOUR = 60;

/** `minutes` minutes before the database's now, as UTC without a zone (how the columns store it). */
async function dbAgo(minutes: number): Promise<Date> {
    const [{ at }] = await prisma.$queryRaw<Array<{ at: Date }>>`SELECT ((now() AT TIME ZONE 'UTC') - make_interval(mins => ${minutes}::int)) AS "at"`;
    return at;
}
const days = (n: number) => n * 24 * 60;
const hex = () => randomBytes(32).toString('hex');

async function invite(workspaceId: string, bookId: string, at: { createdAt: Date; expiresAt: Date; acceptedAt?: Date; revokedAt?: Date }): Promise<string> {
    const row = await runWithoutRls({ reason: 'test' }, (db) =>
        db.workspaceInvite.create({
            data: { workspaceId, email: uniqueEmail('inv'), tokenHash: hex(), collaboratorKind: 'EDITOR', bookIds: [bookId], ...at },
            select: { id: true },
        }),
    );
    return row.id;
}

async function shareLink(workspaceId: string, bookId: string, at: { createdAt: Date; expiresAt: Date; revokedAt?: Date }): Promise<string> {
    const row = await runWithoutRls({ reason: 'test' }, (db) => db.shareLink.create({ data: { workspaceId, bookId, subject: 'BIBLE', tokenHash: hex(), ...at }, select: { id: true } }));
    return row.id;
}

async function session(userId: string, at: { createdAt: Date; expiresAt: Date; revokedAt?: Date }): Promise<string> {
    const sessionId = randomBytes(16).toString('hex');
    await prisma.userSession.create({ data: { sessionId, userId, lastActiveAt: at.createdAt, ...at } });
    return sessionId;
}

const exists = {
    invite: async (id: string) => (await runWithoutRls({ reason: 'test' }, (db) => db.workspaceInvite.count({ where: { id } }))) === 1,
    shareLink: async (id: string) => (await runWithoutRls({ reason: 'test' }, (db) => db.shareLink.count({ where: { id } }))) === 1,
    session: async (sessionId: string) => (await prisma.userSession.count({ where: { sessionId } })) === 1,
    stripeEvent: async (id: string) => (await prisma.stripeEvent.count({ where: { id } })) === 1,
    user: async (id: string) => (await prisma.user.count({ where: { id } })) === 1,
};

async function ownerWithBook() {
    const owner = await createAccount();
    const ctx = workspaceCtx(owner);
    const book = await createBook(ctx, { title: 'The Salt Roads' });
    return { owner, ctx, bookId: book.id };
}

/** Wait until a statement matching `pattern` is waiting on a lock (another transaction holds the row it needs). */
async function waitForLockWait(pattern: string): Promise<void> {
    for (let i = 0; i < 200; i++) {
        const [{ n }] = await prisma.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS "n" FROM pg_stat_activity WHERE "wait_event_type" = 'Lock' AND "query" ILIKE ${pattern}`;
        if (n > 0) return;
        await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`no statement matching ${pattern} ever waited on a lock`);
}

/** A gate a held transaction waits on, opened by the test. */
function gate(): { open: () => void; wait: Promise<void> } {
    let open!: () => void;
    const wait = new Promise<void>((r) => (open = r));
    return { open, wait };
}

/**
 * `member` joins `b`'s workspace as an EDITOR and resolves a contradiction there with "both true": the explanation is
 * an AUTHOR_RESOLUTION fact naming `member` as its decider. Answers the fact's id and the membership's.
 */
async function resolutionBy(member: { userId: string }, b: Awaited<ReturnType<typeof ownerWithBook>>): Promise<{ factId: string; membershipId: string }> {
    const membership = await addMember(b.owner.workspaceId, member.userId, 'EDITOR');
    for (const name of ['Orrin', 'Pell']) {
        await createElement(b.ctx, b.bookId, { kind: 'CHARACTER', name, summary: `${name} is 30 years old.` });
        await extractPending(b.ctx, b.bookId, ageExtractor(name));
    }
    const [f1, f2] = await runWithoutRls({ reason: 'test' }, (db) =>
        db.storyFact.findMany({ where: { bookId: b.bookId, sourceKind: 'BIBLE_VERSION', predicate: 'AGE' }, orderBy: { createdAt: 'asc' }, select: { id: true } }),
    );
    const proposal = await runWithoutRls({ reason: 'test' }, (db) =>
        db.storyFactProposal.create({ data: { workspaceId: b.owner.workspaceId, bookId: b.bookId, factId: f1.id, newerFactId: f2.id, reason: 'CONTRADICTED', basis: 'RULE', kind: 'VALUE' }, select: { id: true } }),
    );
    const memberCtx = workspaceCtx({ userId: member.userId, workspaceId: b.owner.workspaceId, workspaceSlug: b.owner.workspaceSlug }, 'EDITOR');
    const kept = await decideFactProposal(memberCtx, b.bookId, proposal.id, { decision: 'KEEP_BOTH', explanation: 'Orrin counts his years by the old calendar.' });
    const fact = await runWithoutRls({ reason: 'test' }, (db) => db.storyFact.findUniqueOrThrow({ where: { id: kept.explanationFactId! }, select: { sourceKind: true, decidedById: true } }));
    expect(fact).toEqual({ sourceKind: 'AUTHOR_RESOLUTION', decidedById: member.userId });
    return { factId: kept.explanationFactId!, membershipId: membership.id };
}

async function decider(factId: string): Promise<string | null | undefined> {
    const row = await runWithoutRls({ reason: 'test' }, (db) => db.storyFact.findUnique({ where: { id: factId }, select: { decidedById: true } }));
    return row === null ? undefined : row.decidedById;
}

describe('ended invitations and share links (30 days after they end)', () => {
    it('deletes an invitation 30 days after it was accepted, revoked or expired, never earlier, and never an open one', async () => {
        const { owner, bookId } = await ownerWithBook();
        const ws = owner.workspaceId;
        const window = days(ENDED_INVITE_RETENTION_DAYS);
        const long = await dbAgo(days(200));
        const future = await dbAgo(-days(5));
        const ids = {
            expiredOutside: await invite(ws, bookId, { createdAt: long, expiresAt: await dbAgo(window + HOUR) }),
            expiredInside: await invite(ws, bookId, { createdAt: long, expiresAt: await dbAgo(window - HOUR) }),
            // The END is the earliest of the three: accepted long ago, with an expiry still ahead, has ended.
            acceptedOutside: await invite(ws, bookId, { createdAt: long, expiresAt: future, acceptedAt: await dbAgo(window + HOUR) }),
            acceptedInside: await invite(ws, bookId, { createdAt: long, expiresAt: future, acceptedAt: await dbAgo(window - HOUR) }),
            revokedOutside: await invite(ws, bookId, { createdAt: long, expiresAt: future, revokedAt: await dbAgo(window + HOUR) }),
            // Revoked yesterday but expired long before: it ended at its expiry.
            revokedAfterExpiry: await invite(ws, bookId, { createdAt: long, expiresAt: await dbAgo(window + HOUR), revokedAt: await dbAgo(days(1)) }),
            open: await invite(ws, bookId, { createdAt: long, expiresAt: future }),
        };
        await runDataRetention();
        expect({
            expiredOutside: await exists.invite(ids.expiredOutside),
            expiredInside: await exists.invite(ids.expiredInside),
            acceptedOutside: await exists.invite(ids.acceptedOutside),
            acceptedInside: await exists.invite(ids.acceptedInside),
            revokedOutside: await exists.invite(ids.revokedOutside),
            revokedAfterExpiry: await exists.invite(ids.revokedAfterExpiry),
            open: await exists.invite(ids.open),
        }).toEqual({ expiredOutside: false, expiredInside: true, acceptedOutside: false, acceptedInside: true, revokedOutside: false, revokedAfterExpiry: false, open: true });
    });

    it('deletes a share link 30 days after it was revoked or expired, never earlier, and never a live one', async () => {
        const { owner, bookId } = await ownerWithBook();
        const ws = owner.workspaceId;
        const window = days(ENDED_SHARE_LINK_RETENTION_DAYS);
        const long = await dbAgo(days(200));
        const future = await dbAgo(-days(5));
        const ids = {
            expiredOutside: await shareLink(ws, bookId, { createdAt: long, expiresAt: await dbAgo(window + HOUR) }),
            expiredInside: await shareLink(ws, bookId, { createdAt: long, expiresAt: await dbAgo(window - HOUR) }),
            revokedOutside: await shareLink(ws, bookId, { createdAt: long, expiresAt: future, revokedAt: await dbAgo(window + HOUR) }),
            revokedInside: await shareLink(ws, bookId, { createdAt: long, expiresAt: future, revokedAt: await dbAgo(window - HOUR) }),
            live: await shareLink(ws, bookId, { createdAt: long, expiresAt: future }),
        };
        await runDataRetention();
        expect({
            expiredOutside: await exists.shareLink(ids.expiredOutside),
            expiredInside: await exists.shareLink(ids.expiredInside),
            revokedOutside: await exists.shareLink(ids.revokedOutside),
            revokedInside: await exists.shareLink(ids.revokedInside),
            live: await exists.shareLink(ids.live),
        }).toEqual({ expiredOutside: false, expiredInside: true, revokedOutside: false, revokedInside: true, live: true });
    });

    it('leaves a deleted workspace’s rows to its purge (a deleted workspace is closed to every background job)', async () => {
        const { owner, ctx, bookId } = await ownerWithBook();
        const long = await dbAgo(days(200));
        const inv = await invite(owner.workspaceId, bookId, { createdAt: long, expiresAt: await dbAgo(days(ENDED_INVITE_RETENTION_DAYS) + HOUR) });
        const link = await shareLink(owner.workspaceId, bookId, { createdAt: long, expiresAt: await dbAgo(days(ENDED_SHARE_LINK_RETENTION_DAYS) + HOUR) });
        const name = (await prisma.workspace.findUniqueOrThrow({ where: { id: owner.workspaceId } })).name;
        await requestWorkspaceDeletion(ctx, { confirmName: name }, { removeJobs });
        await runDataRetention();
        expect([await exists.invite(inv), await exists.shareLink(link)]).toEqual([true, true]);
    });

    it('works through a backlog in bounded statements, and says when it stopped at its bound', async () => {
        const { owner, bookId } = await ownerWithBook();
        const long = await dbAgo(days(200));
        const old = await dbAgo(days(ENDED_INVITE_RETENTION_DAYS) + HOUR);
        const ids = [];
        for (let i = 0; i < 5; i++) ids.push(await invite(owner.workspaceId, bookId, { createdAt: long, expiresAt: old }));
        const first = await runDataRetention({ batch: 2, batches: 1 });
        expect(first.invitesDeleted).toBe(2);
        expect(first.more).toBe(true);
        await runDataRetention();
        for (const id of ids) expect(await exists.invite(id)).toBe(false);
    });
});

describe('ended sessions (90 days after they end)', () => {
    it('deletes a session 90 days after it was revoked or expired, never earlier, and never a live one; a deleted row reads as missing', async () => {
        const { owner } = await ownerWithBook();
        const window = days(ENDED_SESSION_RETENTION_DAYS);
        const long = await dbAgo(days(400));
        const future = new Date(Date.now() + 7 * 24 * 3600 * 1000);
        const ids = {
            revokedOutside: await session(owner.userId, { createdAt: long, expiresAt: future, revokedAt: await dbAgo(window + HOUR) }),
            revokedInside: await session(owner.userId, { createdAt: long, expiresAt: future, revokedAt: await dbAgo(window - HOUR) }),
            // Expired with no request ever stamping it revoked: it ended at its expiry.
            expiredOutside: await session(owner.userId, { createdAt: long, expiresAt: await dbAgo(window + HOUR) }),
            expiredInside: await session(owner.userId, { createdAt: long, expiresAt: await dbAgo(window - HOUR) }),
            // Created long ago and still live: never a candidate, whatever its age.
            live: await session(owner.userId, { createdAt: long, expiresAt: future }),
        };
        await runDataRetention();
        expect({
            revokedOutside: await exists.session(ids.revokedOutside),
            revokedInside: await exists.session(ids.revokedInside),
            expiredOutside: await exists.session(ids.expiredOutside),
            expiredInside: await exists.session(ids.expiredInside),
            live: await exists.session(ids.live),
        }).toEqual({ revokedOutside: false, revokedInside: true, expiredOutside: false, expiredInside: true, live: true });
        // The jwt callback's reading: a deleted row is `missing` (refused, as a revoked one was); the live one still works.
        expect(await verifySession(ids.revokedOutside)).toEqual({ status: 'missing' });
        expect(await verifySession(ids.expiredOutside)).toEqual({ status: 'missing' });
        expect(await verifySession(ids.revokedInside)).toEqual({ status: 'revoked' });
        expect(await verifySession(ids.live)).toMatchObject({ status: 'active', userId: owner.userId });
    });
});

describe('processed Stripe event ids (90 days)', () => {
    it('deletes an id 90 days after it was recorded, never earlier', async () => {
        const outside = `evt_retout${randomBytes(6).toString('hex')}`;
        const inside = `evt_retin${randomBytes(6).toString('hex')}`;
        const window = days(STRIPE_EVENT_RETENTION_DAYS);
        await prisma.stripeEvent.create({ data: { id: outside, type: 'invoice.paid', processedAt: await dbAgo(window + HOUR) } });
        await prisma.stripeEvent.create({ data: { id: inside, type: 'invoice.paid', processedAt: await dbAgo(window - HOUR) } });
        await runDataRetention();
        expect([await exists.stripeEvent(outside), await exists.stripeEvent(inside)]).toEqual([false, true]);
    });

    it('the webhook acknowledges an event Stripe created over 60 days ago and neither records nor applies it', async () => {
        const fake = new FakeStripe();
        const gateway = () => fake.gateway();
        const id = `evt_old${randomBytes(6).toString('hex')}`;
        const created = Math.floor(Date.now() / 1000) - (STRIPE_EVENT_MAX_AGE_DAYS * 24 * 3600 + 3600);
        const old = signedEvent({ id, type: 'customer.subscription.updated', object: { id: 'sub_old', customer: 'cus_old' }, created });
        expect(await handleStripeWebhook(old.payload, old.signature, { gateway, env: TEST_BILLING_ENV })).toEqual({ outcome: 'TOO_OLD' });
        expect(await exists.stripeEvent(id)).toBe(false);
        // A fresh event is recorded as before.
        const freshId = `evt_new${randomBytes(6).toString('hex')}`;
        const fresh = signedEvent({ id: freshId, type: 'customer.created', object: { id: 'cus_new' } });
        expect(await handleStripeWebhook(fresh.payload, fresh.signature, { gateway, env: TEST_BILLING_ENV })).toEqual({ outcome: 'IGNORED_TYPE' });
        expect(await exists.stripeEvent(freshId)).toBe(true);
    });
});

describe('an account that asked to be deleted (#79)', () => {
    it('stands through an accepted invitation: kept while it holds a membership, deleted once the last one ends without a purge', async () => {
        // A asks for their workspace and their account to be deleted.
        const a = await createAccount();
        const aName = (await prisma.workspace.findUniqueOrThrow({ where: { id: a.workspaceId } })).name;
        await requestWorkspaceDeletion(workspaceCtx(a), { confirmName: aName, deleteAccount: true }, { removeJobs });
        const userCtx = { requestId: randomUUID(), userId: a.userId };
        expect(await accountDeletionPending(userCtx)).toBe(true);

        // Then accepts an invitation to B's workspace: the request STANDS (delayed, not cancelled).
        const b = await ownerWithBook();
        const { link } = await createInvite(b.ctx, { email: a.email, kind: 'EDITOR', bookIds: [b.bookId] }, { send: async () => ({ delivered: true }) });
        await redeemInvite(userCtx, link.split('#t=')[1]);
        expect(await accountDeletionPending(userCtx)).toBe(true);

        // A's own workspace is purged: A still belongs to B's, so the purge keeps the account (the request still stands).
        await runWithoutRls({ reason: 'test' }, (db) => db.$executeRaw`UPDATE "Workspace" SET "deletedAt" = (now() AT TIME ZONE 'UTC') - make_interval(days => 31) WHERE "id" = ${a.workspaceId}`);
        await purgeDeletedWorkspaces({ removeJobs, deleteObjects: noObjects });
        expect(await prisma.workspace.count({ where: { id: a.workspaceId } })).toBe(0);
        expect(await exists.user(a.userId)).toBe(true);
        await runDataRetention();
        expect(await exists.user(a.userId)).toBe(true);

        // B removes A: the last membership ends with no purge to see it. The daily job honours the request.
        const signedIn = await session(a.userId, { createdAt: await dbAgo(10), expiresAt: new Date(Date.now() + 3600_000) });
        const membership = await prisma.workspaceMembership.findFirstOrThrow({ where: { workspaceId: b.owner.workspaceId, userId: a.userId }, select: { id: true } });
        await removeMember(b.ctx, membership.id);
        const result = await runDataRetention();
        expect(result.accountsDeleted).toBeGreaterThanOrEqual(1);
        expect(await exists.user(a.userId)).toBe(false);
        // Its sessions went with it: the next request of that session is refused.
        expect(await verifySession(signedIn)).toEqual({ status: 'missing' });
        // B's workspace and its invitation record are untouched (the invite's accepter link is cleared, not the row).
        expect(await prisma.workspace.count({ where: { id: b.owner.workspaceId } })).toBe(1);
    });

    it('keeps the account while a deleted workspace in its restore window still holds its membership', async () => {
        const a = await createAccount();
        const name = (await prisma.workspace.findUniqueOrThrow({ where: { id: a.workspaceId } })).name;
        await requestWorkspaceDeletion(workspaceCtx(a), { confirmName: name, deleteAccount: true }, { removeJobs });
        await purgeAccountsAskingDeletion();
        expect(await exists.user(a.userId)).toBe(true);
    });

    it('deletes an account that resolved a contradiction in a live workspace, by the job: the resolution stays, its decider cleared', async () => {
        const a = await createAccount();
        const name = (await prisma.workspace.findUniqueOrThrow({ where: { id: a.workspaceId } })).name;
        await requestWorkspaceDeletion(workspaceCtx(a), { confirmName: name, deleteAccount: true }, { removeJobs });
        const b = await ownerWithBook();
        const { factId, membershipId } = await resolutionBy(a, b);

        // A's own workspace is purged; A still belongs to B's, so the account is kept.
        await runWithoutRls({ reason: 'test' }, (db) => db.$executeRaw`UPDATE "Workspace" SET "deletedAt" = (now() AT TIME ZONE 'UTC') - make_interval(days => 31) WHERE "id" = ${a.workspaceId}`);
        await purgeDeletedWorkspaces({ removeJobs, deleteObjects: noObjects });
        expect(await exists.user(a.userId)).toBe(true);

        await removeMember(b.ctx, membershipId);
        await purgeAccountsAskingDeletion();
        expect(await exists.user(a.userId)).toBe(false);
        expect(await decider(factId)).toBeNull();
    });

    it('deletes an account that resolved a contradiction in a live workspace, by a workspace purge: the resolution stays, its decider cleared', async () => {
        const a = await createAccount();
        const b = await ownerWithBook();
        const { factId, membershipId } = await resolutionBy(a, b);
        await removeMember(b.ctx, membershipId);

        const name = (await prisma.workspace.findUniqueOrThrow({ where: { id: a.workspaceId } })).name;
        await requestWorkspaceDeletion(workspaceCtx(a), { confirmName: name, deleteAccount: true }, { removeJobs });
        await runWithoutRls({ reason: 'test' }, (db) => db.$executeRaw`UPDATE "Workspace" SET "deletedAt" = (now() AT TIME ZONE 'UTC') - make_interval(days => 31) WHERE "id" = ${a.workspaceId}`);
        await purgeDeletedWorkspaces({ removeJobs, deleteObjects: noObjects });
        expect(await prisma.workspace.count({ where: { id: a.workspaceId } })).toBe(0);
        expect(await exists.user(a.userId)).toBe(false);
        expect(await decider(factId)).toBeNull();
        expect(await prisma.workspace.count({ where: { id: b.owner.workspaceId } })).toBe(1);
    });

    it('locks the account before it counts: a membership written while the purge decides is kept, and so is the account', async () => {
        // An account that asked and holds nothing: due. A membership is being written for it, not yet committed.
        const u = await prisma.user.create({ data: { email: uniqueEmail('racing'), name: 'Racer', deletionRequestedAt: await dbAgo(5) }, select: { id: true } });
        const b = await ownerWithBook();
        const held = gate();
        const inserted = gate();
        const writer = prisma.$transaction(
            async (tx) => {
                await tx.workspaceMembership.create({ data: { workspaceId: b.owner.workspaceId, userId: u.id, role: 'READER' } });
                inserted.open();
                await held.wait;
            },
            { timeout: 60_000 },
        );
        await inserted.wait;

        // The purge listed the account (the membership is not committed) and now waits on its row.
        const purge = purgeAccountsAskingDeletion();
        await waitForLockWait('%"User"%');
        held.open();
        await writer;
        await purge;

        // Without the lock, the count would miss the uncommitted membership and the delete would cascade it away.
        expect(await exists.user(u.id)).toBe(true);
        expect(await prisma.workspaceMembership.count({ where: { userId: u.id } })).toBe(1);
    });

    it('refuses a redemption the account’s deletion beats ACCOUNT_GONE, and the invitation stays open', async () => {
        const email = uniqueEmail('gone');
        const u = await prisma.user.create({ data: { email, name: 'Gone', emailVerified: new Date() }, select: { id: true } });
        const b = await ownerWithBook();
        const { link } = await createInvite(b.ctx, { email, kind: 'EDITOR', bookIds: [b.bookId] }, { send: async () => ({ delivered: true }) });
        const invite = await runWithoutRls({ reason: 'test' }, (db) => db.workspaceInvite.findFirstOrThrow({ where: { workspaceId: b.owner.workspaceId, email }, select: { id: true } }));

        // The deletion holds the account's row (as the purge does), then deletes it.
        const held = gate();
        const locked = gate();
        const deletion = prisma.$transaction(
            async (tx) => {
                await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${u.id} FOR UPDATE`;
                locked.open();
                await held.wait;
                await tx.$executeRaw`DELETE FROM "User" WHERE "id" = ${u.id}`;
            },
            { timeout: 60_000 },
        );
        await locked.wait;

        const redemption = redeemInvite({ requestId: randomUUID(), userId: u.id }, link.split('#t=')[1]).then(
            () => null,
            (err: unknown) => err,
        );
        // The claim's foreign key to the account waits on the deletion's row lock.
        await waitForLockWait('%WorkspaceInvite%');
        held.open();
        await deletion;
        const err = (await redemption) as { status?: number; details?: { reason?: unknown } } | null;
        expect(err).not.toBeNull();
        expect(err!.status).toBe(409);
        expect(err!.details?.reason).toBe('ACCOUNT_GONE');
        const after = await runWithoutRls({ reason: 'test' }, (db) => db.workspaceInvite.findUniqueOrThrow({ where: { id: invite.id }, select: { acceptedAt: true, acceptedById: true, revokedAt: true } }));
        expect(after).toEqual({ acceptedAt: null, acceptedById: null, revokedAt: null });
        expect(await prisma.workspaceMembership.count({ where: { workspaceId: b.owner.workspaceId, userId: u.id } })).toBe(0);
    });

    it('never deletes an account that did not ask, however few memberships it holds', async () => {
        const bare = await createBareUser();
        await runDataRetention();
        expect(await exists.user(bare.id)).toBe(true);
        expect(await accountDeletionPending({ userId: bare.id })).toBe(false);
    });
});
