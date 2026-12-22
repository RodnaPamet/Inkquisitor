/**
 * A WORKSPACE'S SUBSCRIPTION WHEN THE WORKSPACE IS DELETED (the 7.1 review, issue #98; owner decision 2026-12-05),
 * against a real database, through the product's own usecases and the real Stripe SDK over a scripted fetch
 * (`tests/helpers/fake-stripe.ts`; no test reaches Stripe):
 *
 *   - a deletion request ends the subscription at its period's close (`cancel_at_period_end`), and `/no-workspace`'s
 *     list says so; a restore OFFERS to keep it and renews nothing by itself; "Keep my subscription" renews it
 *   - Stripe failing never blocks the request: the deletion stands, the failure is recorded as a code, the list says the
 *     cancellation is still to reach Stripe, and the daily purge asks again
 *   - the purge deletes the workspace's Stripe customer after it commits; a failure keeps the customer recorded (with
 *     its code) without blocking the purge, and the next purge deletes it
 *   - self-hosted mode makes no call
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { prisma } from '@/lib/db';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { AppError } from '@/lib/errors/types';
import { keepSubscription } from '@/app-layer/usecases/billing-deletion';
import { getBillingPage } from '@/app-layer/usecases/billing';
import { handleStripeWebhook } from '@/app-layer/usecases/stripe-webhook';
import { listRestorableWorkspaces, purgeDeletedWorkspaces, requestWorkspaceDeletion, restoreWorkspace } from '@/app-layer/usecases/workspace-deletion';
import { FakeStripe, signedEvent, subscriptionObject, TEST_BILLING_ENV, TEST_PRICE_AUTHOR } from '../helpers/fake-stripe';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());
jest.setTimeout(120_000);

const noJobs = { removeJobs: async () => ({ removed: 0, active: 0, cut: false }) };
const noObjects = async () => 0;
const PERIOD_END = 1_900_000_000;

/** A workspace on the Author plan with a live subscription Stripe (the fake) holds. */
async function subscribed(fake: FakeStripe) {
    const owner = await createAccount();
    const tag = randomBytes(6).toString('hex');
    const customer = `cus_del${tag}`;
    const subscription = `sub_del${tag}`;
    await runWithoutRls({ reason: 'test' }, (db) =>
        db.billingAccount.create({
            data: {
                workspaceId: owner.workspaceId,
                plan: 'AUTHOR',
                status: 'ACTIVE',
                stripeCustomerId: customer,
                stripeSubscriptionId: subscription,
                aiCeilingMicroUsd: BigInt(25_000_000),
                currentPeriodEnd: new Date(PERIOD_END * 1000),
            },
        }),
    );
    fake.subscriptions.set(subscription, subscriptionObject({ id: subscription, customer, status: 'active', price: TEST_PRICE_AUTHOR, periodEnd: PERIOD_END }));
    const name = (await prisma.workspace.findUniqueOrThrow({ where: { id: owner.workspaceId } })).name;
    return { owner, ctx: workspaceCtx(owner), customer, subscription, name, userCtx: { requestId: randomUUID(), userId: owner.userId } };
}

function account(workspaceId: string) {
    return prisma.billingAccount.findUnique({
        where: { workspaceId },
        select: { cancelAtPeriodEnd: true, deletionCancel: true, deletionCancelAttempts: true, deletionCancelError: true, stripeSubscriptionId: true },
    });
}

async function backdate(workspaceId: string, days = 31) {
    await runWithoutRls({ reason: 'test' }, (db) => db.$executeRaw`UPDATE "Workspace" SET "deletedAt" = (now() AT TIME ZONE 'UTC') - make_interval(days => ${days}) WHERE "id" = ${workspaceId}`);
}

function subscriptionWrites(fake: FakeStripe, subscription: string) {
    return fake.requests.filter((r) => r.method === 'POST' && r.path === `/v1/subscriptions/${subscription}`).map((r) => new URLSearchParams(r.body).get('cancel_at_period_end'));
}

describe('a deletion request ends the subscription at its period’s close (#98)', () => {
    it('cancels at the period’s end; the list says so; a restore offers to keep it and renews nothing; Keep renews it', async () => {
        const fake = new FakeStripe();
        const billing = { gateway: () => fake.gateway(), env: TEST_BILLING_ENV };
        const s = await subscribed(fake);

        const view = await requestWorkspaceDeletion(s.ctx, { confirmName: s.name }, { ...noJobs, billing });
        expect(view.subscription).toBe('ENDS_AT_PERIOD_END');
        expect(subscriptionWrites(fake, s.subscription)).toEqual(['true']);
        expect(await account(s.owner.workspaceId)).toMatchObject({ cancelAtPeriodEnd: true, deletionCancel: 'DONE', deletionCancelAttempts: 0, stripeSubscriptionId: s.subscription });
        expect((await listRestorableWorkspaces(s.userCtx, { env: TEST_BILLING_ENV })).workspaces).toEqual([
            expect.objectContaining({ workspaceId: s.owner.workspaceId, subscription: 'ENDS_AT_PERIOD_END', subscriptionEndsAt: new Date(PERIOD_END * 1000).toISOString() }),
        ]);

        // The restore OFFERS: nothing is sent to Stripe, the subscription still ends.
        const restored = await restoreWorkspace(s.userCtx, s.owner.workspaceId, { billing });
        expect(restored).toEqual({ slug: s.owner.workspaceSlug, offerToKeepSubscription: true });
        expect(subscriptionWrites(fake, s.subscription)).toEqual(['true']);
        expect(await account(s.owner.workspaceId)).toMatchObject({ cancelAtPeriodEnd: true, deletionCancel: null });

        // The OWNER keeps it.
        expect(await keepSubscription(s.ctx, billing)).toEqual({ cancelAtPeriodEnd: false });
        expect(subscriptionWrites(fake, s.subscription)).toEqual(['true', 'false']);
        expect(await account(s.owner.workspaceId)).toMatchObject({ cancelAtPeriodEnd: false, deletionCancel: null });
        expect(await prisma.auditLog.count({ where: { workspaceId: s.owner.workspaceId, action: 'BILLING_SUBSCRIPTION_KEPT' } })).toBe(1);
        // Nothing left to keep.
        await expect(keepSubscription(s.ctx, billing)).rejects.toMatchObject({ status: 409, details: { reason: 'NOT_ENDING' } });
    });

    it('a Stripe failure never blocks the request: recorded, said on the list, and the daily purge asks again', async () => {
        const fake = new FakeStripe();
        const billing = { gateway: () => fake.gateway(), env: TEST_BILLING_ENV };
        const s = await subscribed(fake);
        fake.failWith = 503;

        const view = await requestWorkspaceDeletion(s.ctx, { confirmName: s.name }, { ...noJobs, billing });
        expect(view.subscription).toBe('CANCELLATION_PENDING');
        // The deletion stands.
        expect((await prisma.workspace.findUniqueOrThrow({ where: { id: s.owner.workspaceId }, select: { deletedAt: true } })).deletedAt).not.toBeNull();
        expect(await account(s.owner.workspaceId)).toMatchObject({ cancelAtPeriodEnd: false, deletionCancel: 'PENDING', deletionCancelAttempts: 1, deletionCancelError: expect.stringMatching(/^[A-Za-z0-9_]{1,64}$/) });
        expect((await listRestorableWorkspaces(s.userCtx, { env: TEST_BILLING_ENV })).workspaces).toEqual([expect.objectContaining({ subscription: 'CANCELLATION_PENDING', subscriptionEndsAt: null })]);

        // Still down at the next purge: counted, never failing the purge.
        const down = await purgeDeletedWorkspaces({ ...noJobs, deleteObjects: noObjects, billing });
        expect(down.cancellationsPending).toBeGreaterThanOrEqual(1);
        expect(await account(s.owner.workspaceId)).toMatchObject({ deletionCancel: 'PENDING', deletionCancelAttempts: 2 });

        // Stripe answers again: the next purge's retry takes it.
        fake.failWith = null;
        const up = await purgeDeletedWorkspaces({ ...noJobs, deleteObjects: noObjects, billing });
        expect(up.subscriptionsCancelled).toBeGreaterThanOrEqual(1);
        expect(await account(s.owner.workspaceId)).toMatchObject({ cancelAtPeriodEnd: true, deletionCancel: 'DONE', deletionCancelError: null });
        expect(subscriptionWrites(fake, s.subscription).at(-1)).toBe('true');
    });

    it('a cancellation that never reached Stripe is forgotten on restore: no offer, nothing renewed or cancelled later', async () => {
        const fake = new FakeStripe();
        const billing = { gateway: () => fake.gateway(), env: TEST_BILLING_ENV };
        const s = await subscribed(fake);
        fake.failWith = 503;
        await requestWorkspaceDeletion(s.ctx, { confirmName: s.name }, { ...noJobs, billing });
        fake.failWith = null;
        const tried = subscriptionWrites(fake, s.subscription).length;
        expect(await restoreWorkspace(s.userCtx, s.owner.workspaceId, { billing })).toEqual({ slug: s.owner.workspaceSlug, offerToKeepSubscription: false });
        expect(await account(s.owner.workspaceId)).toMatchObject({ cancelAtPeriodEnd: false, deletionCancel: null, deletionCancelAttempts: 0 });
        // The workspace is live again: the purge's retry leaves its subscription alone.
        await purgeDeletedWorkspaces({ ...noJobs, deleteObjects: noObjects, billing });
        expect(subscriptionWrites(fake, s.subscription)).toHaveLength(tried);
    });
});

describe('A-12: the deletion’s cancellation asks whether the workspace is still deleted', () => {
    it('a restore before the Stripe step: Stripe is not asked, nothing is marked, the subscription renews as before', async () => {
        const fake = new FakeStripe();
        const billing = { gateway: () => fake.gateway(), env: TEST_BILLING_ENV };
        const s = await subscribed(fake);
        let offered: boolean | null = null;
        // The OWNER restores it from another tab while the request is still removing the workspace's jobs.
        const removeJobs = async () => {
            offered = (await restoreWorkspace(s.userCtx, s.owner.workspaceId, { billing })).offerToKeepSubscription;
            return { removed: 0, active: 0, cut: false };
        };
        const view = await requestWorkspaceDeletion(s.ctx, { confirmName: s.name }, { removeJobs, billing });
        expect(offered).toBe(false);
        expect(view.subscription).toBe('NONE');
        expect(subscriptionWrites(fake, s.subscription)).toEqual([]);
        expect(fake.subscriptions.get(s.subscription)!.cancel_at_period_end).toBe(false);
        expect(await account(s.owner.workspaceId)).toMatchObject({ cancelAtPeriodEnd: false, deletionCancel: null, stripeSubscriptionId: s.subscription });
    });

    it('a restore while Stripe is asked, its offer lost: the cancellation is forgotten, never left DONE on a live workspace', async () => {
        const fake = new FakeStripe();
        const base = fake.gateway();
        const s = await subscribed(fake);
        const billing = {
            env: TEST_BILLING_ENV,
            gateway: () => ({
                ...base,
                setCancelAtPeriodEnd: async (id: string, cancel: boolean) => {
                    // Restored (its offer never ran) before Stripe's answer is written.
                    await runWithoutRls({ reason: 'test' }, (db) => db.$executeRaw`UPDATE "Workspace" SET "deletedAt" = NULL, "deletedById" = NULL WHERE "id" = ${s.owner.workspaceId}`);
                    return base.setCancelAtPeriodEnd(id, cancel);
                },
            }),
        };
        expect((await requestWorkspaceDeletion(s.ctx, { confirmName: s.name }, { ...noJobs, billing })).subscription).toBe('ENDS_AT_PERIOD_END');
        // Stripe's answer is the subscription's state (the Billing page offers to keep it); the deletion's cancellation is gone.
        expect(await account(s.owner.workspaceId)).toMatchObject({ cancelAtPeriodEnd: true, deletionCancel: null, deletionCancelAttempts: 0 });
    });

    it('a DONE beside a subscription renewed since is asked again by the next deletion', async () => {
        const fake = new FakeStripe();
        const billing = { gateway: () => fake.gateway(), env: TEST_BILLING_ENV };
        const s = await subscribed(fake);
        // Left by an earlier deletion whose restore did not clear it, then renewed in the portal.
        await runWithoutRls({ reason: 'test' }, (db) => db.billingAccount.update({ where: { workspaceId: s.owner.workspaceId }, data: { deletionCancel: 'DONE', cancelAtPeriodEnd: false } }));
        const view = await requestWorkspaceDeletion(s.ctx, { confirmName: s.name }, { ...noJobs, billing });
        expect(view.subscription).toBe('ENDS_AT_PERIOD_END');
        expect(subscriptionWrites(fake, s.subscription)).toEqual(['true']);
        expect(await account(s.owner.workspaceId)).toMatchObject({ cancelAtPeriodEnd: true, deletionCancel: 'DONE' });
        expect((await listRestorableWorkspaces(s.userCtx, { env: TEST_BILLING_ENV })).workspaces).toEqual([expect.objectContaining({ workspaceId: s.owner.workspaceId, subscription: 'ENDS_AT_PERIOD_END' })]);
    });
});

describe('the purge deletes the Stripe customer (#98)', () => {
    it('after the purge commits; a failure keeps it recorded without blocking the purge, and the next purge deletes it', async () => {
        const failing = new FakeStripe();
        failing.on((req) => (req.method === 'DELETE' && req.path.startsWith('/v1/customers/') ? { status: 500, body: { error: { type: 'api_error', message: 'down' } } } : null));
        const s = await subscribed(failing);
        await requestWorkspaceDeletion(s.ctx, { confirmName: s.name }, { ...noJobs, billing: { gateway: () => failing.gateway(), env: TEST_BILLING_ENV } });
        await backdate(s.owner.workspaceId);

        const first = await purgeDeletedWorkspaces({ ...noJobs, deleteObjects: noObjects, billing: { gateway: () => failing.gateway(), env: TEST_BILLING_ENV } });
        // The workspace is purged whatever Stripe answered.
        expect(await prisma.workspace.count({ where: { id: s.owner.workspaceId } })).toBe(0);
        expect(first.customersFailed).toBeGreaterThanOrEqual(1);
        const kept = await runWithoutRls({ reason: 'test' }, (db) => db.stripeCustomerCleanup.findUnique({ where: { stripeCustomerId: s.customer } }));
        expect(kept).toMatchObject({ attempts: 1, lastError: expect.stringMatching(/^[A-Za-z0-9_]{1,64}$/) });

        const working = new FakeStripe();
        const second = await purgeDeletedWorkspaces({ ...noJobs, deleteObjects: noObjects, billing: { gateway: () => working.gateway(), env: TEST_BILLING_ENV } });
        expect(second.customersDeleted).toBeGreaterThanOrEqual(1);
        expect(working.deletedCustomers.has(s.customer)).toBe(true);
        expect(await runWithoutRls({ reason: 'test' }, (db) => db.stripeCustomerCleanup.count({ where: { stripeCustomerId: s.customer } }))).toBe(0);
    });

    it('a customer Stripe no longer holds leaves the list too', async () => {
        const fake = new FakeStripe();
        const s = await subscribed(fake);
        fake.deletedCustomers.add(s.customer);
        await requestWorkspaceDeletion(s.ctx, { confirmName: s.name }, { ...noJobs, billing: { gateway: () => fake.gateway(), env: TEST_BILLING_ENV } });
        await backdate(s.owner.workspaceId);
        await purgeDeletedWorkspaces({ ...noJobs, deleteObjects: noObjects, billing: { gateway: () => fake.gateway(), env: TEST_BILLING_ENV } });
        expect(await runWithoutRls({ reason: 'test' }, (db) => db.stripeCustomerCleanup.count({ where: { stripeCustomerId: s.customer } }))).toBe(0);
    });

    it('app_user can read no cleanup row', async () => {
        const [{ allowed }] = await prisma.$queryRaw<Array<{ allowed: boolean }>>`SELECT has_table_privilege('app_user', '"StripeCustomerCleanup"', 'SELECT') AS "allowed"`;
        expect(allowed).toBe(false);
    });
});

describe('a subscription ended in the portal (#98)', () => {
    it('the webhook records that it ends at its period’s close, and Plan and billing offers to keep it', async () => {
        const fake = new FakeStripe();
        const s = await subscribed(fake);
        fake.subscriptions.set(s.subscription, { ...fake.subscriptions.get(s.subscription)!, cancel_at_period_end: true });
        const { payload, signature } = signedEvent({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'customer.subscription.updated', object: fake.subscriptions.get(s.subscription)! });
        expect(await handleStripeWebhook(payload, signature, { gateway: () => fake.gateway(), env: TEST_BILLING_ENV })).toEqual({ outcome: 'APPLIED' });
        expect(await account(s.owner.workspaceId)).toMatchObject({ cancelAtPeriodEnd: true });
        expect((await getBillingPage(s.ctx, { gateway: () => fake.gateway(), env: TEST_BILLING_ENV })).cancelAtPeriodEnd).toBe(true);
    });
});

describe('self-hosted mode (#98)', () => {
    it('makes no call to Stripe and reports no subscription', async () => {
        const fake = new FakeStripe();
        const s = await subscribed(fake);
        const selfHosted = { gateway: () => fake.gateway(), env: { NODE_ENV: 'test' } };
        const view = await requestWorkspaceDeletion(s.ctx, { confirmName: s.name }, { ...noJobs, billing: selfHosted });
        expect(view.subscription).toBe('NONE');
        expect(await restoreWorkspace(s.userCtx, s.owner.workspaceId, { billing: selfHosted })).toEqual({ slug: s.owner.workspaceSlug, offerToKeepSubscription: false });
        await expect(keepSubscription(s.ctx, selfHosted)).rejects.toBeInstanceOf(AppError);
        expect(fake.requests).toEqual([]);
    });
});
