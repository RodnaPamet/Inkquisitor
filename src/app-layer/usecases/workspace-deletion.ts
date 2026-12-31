/**
 * Deleting a whole workspace (Phase 5.H-a, decision D36; roadmap 5.H item 4: "full deletion within 30 days").
 *
 *   requestWorkspaceDeletion   an OWNER (`workspace.delete`), naming the workspace by its exact name, asks for the
 *                              workspace — and, when it is their only one, their account — to be deleted. SOFT:
 *                              `Workspace.deletedAt` (the database's clock) closes it AT ONCE to every member (the
 *                              gate, the claims and every workspace route treat it as missing) and to every background
 *                              job (their discovery leaves it out); its queued jobs are removed. Nothing is deleted yet.
 *   listRestorableWorkspaces   the signed-in person's deleted workspaces they are an OWNER of and may still restore.
 *   restoreWorkspace           one of its OWNERs brings it back, whole, within `WORKSPACE_RESTORE_DAYS` (30), by the
 *                              database's clock; the account deletion asked with it is cancelled too.
 *   purgeDeletedWorkspaces     the daily `workspace-purge` job: every workspace deleted 30 or more days ago is deleted
 *                              for good — its stored objects (`workspaces/<id>/`), every job that names it, and then
 *                              its row, whose cascade takes EVERY workspace-scoped row (books, bibles and their
 *                              history, interviews, sources, facts, vectors, the manuscript and its versions, model
 *                              call records, memberships, settings) — and, when its requester asked and belongs to no
 *                              other workspace by then, their account. Within a day of the deadline: 31 days at most.
 *
 * NOTHING OF IT IS KEPT (the owner's addendum to D36, decision A, 2026-11-27: "full deletion is full"): its AUDIT TRAIL
 * goes too, in the purge's transaction — the append-only trigger admits that one delete, for a workspace whose row is
 * already gone and which the transaction names — and nothing can append to it afterwards (an audit row for a workspace
 * that does not exist is refused). What remains is ONE platform record, `PurgedWorkspace`: the workspace's id and the
 * date it was purged, no name, no text, no email, readable by no request (app_user holds no grant).
 *
 * MEMBERS STAY SIGNED IN during the 30 days (decision B): no session is revoked and no version bumped; the deleted
 * workspace is simply missing from every page but the restore list, and every other workspace and the account work on.
 *
 * THE SUBSCRIPTION (the 7.1 review, #98; owner decision 2026-12-05): a deletion request ends the workspace's Stripe
 * subscription at the close of the period already paid for; a restore OFFERS to keep it (the Billing page's "Keep my
 * subscription"), never renews it by itself; the purge deletes the workspace's Stripe customer. Each Stripe call is made
 * after the deletion, restore or purge has committed, and a failure never blocks one: it is recorded as a code, retried
 * by the next daily purge and shown on `/no-workspace` (`billing-deletion.ts`).
 *
 * Every write is audited (ids and counts); audit last.
 */
import { systemBookScope } from '@/lib/db/book-scope';
import { JobCursorRepository, sweepRing, workspaceJobCursorNames } from '@/app-layer/repositories/job-cursor.repository';
import type { UserRequestContext } from '@/app-layer/context';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission, denyPermission } from '@/app-layer/policies/permission.policy';
import { MembershipRepository } from '@/app-layer/repositories/membership.repository';
import { WorkspaceDeletionRepository } from '@/app-layer/repositories/workspace-deletion.repository';
import { workspaceKeys } from '@/lib/db';
import { jobScope, runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { ConflictError, NotFoundError } from '@/lib/errors/types';
import { logger } from '@/lib/observability/logger';
import { safeErrorMessage } from '@/lib/observability/safe-error';
import { getPermissionsForRole, hasPermission } from '@/lib/permissions';
import { deleteWorkspaceObjects } from '@/lib/storage';
import { removeEvidenceFolder } from '@/lib/game/evidence/folders';
import { appDataRoot, removeProjectData } from '@/lib/tools/app-data';
import { workspaceRestorableUntil, workspaceRestoreCutoff } from '@/lib/workspace/workspace-retention';
import { WorkspaceDeletionRequest } from '@/app-layer/schemas/your-data';
import { chosenCheckpointPlaces, clearChosenCheckpoints } from '@/app-layer/usecases/checkpoint-purge';
import { BillingRepository, StripeCustomerCleanupRepository } from '@/app-layer/repositories/billing.repository';
import { env } from '@/env';
import { billingMode } from '@/lib/billing/billing-config';
import {
    cancelSubscriptionForDeletion,
    deletePurgedCustomers,
    offerToKeepSubscription,
    retryDeletionCancellations,
    type BillingDeletionDeps,
    type DeletionSubscriptionState,
} from './billing-deletion';

/** How a deletion request, a restore and the purge reach the queue (tests pass their own). */
export interface WorkspaceJobRemover {
    (workspaceId: string): Promise<{ removed: number; active: number; cut: boolean }>;
}

const defaultJobRemover: WorkspaceJobRemover = async (workspaceId) => (await import('@/app-layer/jobs/queue')).removeWorkspaceJobs(workspaceId);

export interface WorkspaceDeletionView {
    workspaceId: string;
    deletedAt: string;
    restorableUntil: string;
    accountDeletionRequested: boolean;
    /** #98: what became of the subscription (none, ends at its period's close, or the cancellation is still to reach Stripe). */
    subscription: DeletionSubscriptionState;
}

/**
 * An OWNER asks for the whole workspace to be deleted (`workspace.delete`). `confirmName` must be the workspace's
 * name exactly (409 NAME_MISMATCH otherwise: a deletion is never one click). `deleteAccount` asks for the caller's
 * account to go with it, and is refused 409 ACCOUNT_HAS_OTHER_WORKSPACES when they belong to another workspace (their
 * account is still in use there). The OWNER's authority is read again under the workspace's owner lock (a demotion
 * that committed first refuses it, audited). Queued jobs of the workspace are removed after the commit; a queue that
 * cannot be reached does not undo the deletion (the purge removes them again), and a long or nightly job reached
 * meanwhile does nothing (it asks `WorkspaceRepository.isLive` first: jobs-1).
 */
export async function requestWorkspaceDeletion(
    ctx: WorkspaceRequestContext,
    input: unknown,
    deps: { removeJobs?: WorkspaceJobRemover; billing?: BillingDeletionDeps } = {},
): Promise<WorkspaceDeletionView> {
    await assertPermission(ctx, 'workspace.delete');
    const parsed = WorkspaceDeletionRequest.parse(input);
    if (parsed.deleteAccount) {
        const others = await runWithoutRls({ reason: 'workspace-deletion-discovery' }, (db) => WorkspaceDeletionRepository.countOtherMemberships(db, ctx.userId, ctx.workspaceId));
        if (others > 0) throw new ConflictError('Your account belongs to another workspace too.', { reason: 'ACCOUNT_HAS_OTHER_WORKSPACES', workspaces: others });
    }
    const outcome = await runInWorkspaceContext(ctx, async (db) => {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'workspace-owner:' + ctx.workspaceId}))`;
        const me = await MembershipRepository.findForUser(db, ctx.workspaceId, ctx.userId);
        if (!me || !hasPermission(getPermissionsForRole(me.role), 'workspace.delete')) return { denied: me?.role ?? null } as const;
        const ws = await WorkspaceDeletionRepository.findLive(db, ctx.workspaceId);
        if (!ws) throw new NotFoundError('Workspace not found or access not permitted.');
        if (ws.name.trim() !== parsed.confirmName.trim()) throw new ConflictError('That is not the workspace’s name.', { reason: 'NAME_MISMATCH' });
        const deleted = await WorkspaceDeletionRepository.markDeleted(db, ctx.workspaceId, { deletedById: ctx.userId, purgeAccountOfId: parsed.deleteAccount ? ctx.userId : null });
        if (!deleted) throw new NotFoundError('Workspace not found or access not permitted.');
        const counts = await WorkspaceDeletionRepository.contents(db, ctx.workspaceId);
        await logEvent(ctx, { action: 'WORKSPACE_DELETION_REQUESTED', entityType: 'Workspace', entityId: ctx.workspaceId, details: { ...counts, deleteAccount: parsed.deleteAccount } }, { db });
        return { deletedAt: deleted.deletedAt } as const;
    });
    if ('denied' in outcome) return denyPermission(ctx, 'workspace.delete', {}, { currentRole: outcome.denied ?? null });
    if (parsed.deleteAccount) {
        // 5.H-b (issue #77 item 2): the request is the ACCOUNT's too, so whichever purge removes its last membership
        // honours it. The workspace row (`purgeAccountOfId`) already carries it, so a failure here loses nothing that
        // workspace's own purge would not do.
        await runWithoutRls({ reason: 'account-deletion-request' }, (db) => WorkspaceDeletionRepository.requestAccountDeletion(db, ctx.userId));
    }
    try {
        await (deps.removeJobs ?? defaultJobRemover)(ctx.workspaceId);
    } catch (err) {
        logger.warn('workspace deletion: queued jobs not removed (the purge removes them)', { component: 'workspace-deletion', workspaceId: ctx.workspaceId, error: safeErrorMessage(err) });
    }
    // #98: the subscription ends at its period's close. After the commit, and never throwing: a Stripe failure is
    // recorded and retried by the daily purge, and the deletion stands.
    const subscription = await cancelSubscriptionForDeletion(ctx.workspaceId, deps.billing);
    return {
        workspaceId: ctx.workspaceId,
        deletedAt: outcome.deletedAt.toISOString(),
        restorableUntil: workspaceRestorableUntil(outcome.deletedAt).toISOString(),
        accountDeletionRequested: parsed.deleteAccount,
        subscription,
    };
}

export interface RestorableWorkspaceView {
    workspaceId: string;
    name: string;
    slug: string;
    deletedAt: string;
    restorableUntil: string;
    accountDeletionRequested: boolean;
    /** #98: the subscription's state as the deletion left it (`/no-workspace` says so). */
    subscription: DeletionSubscriptionState;
    /** ISO date-time the subscription ends, when it ends at its period's close and Stripe gave one. */
    subscriptionEndsAt: string | null;
}

/** The subscription state a deleted workspace's account shows (#98). */
function deletionSubscriptionOf(account: { stripeSubscriptionId: string | null; cancelAtPeriodEnd: boolean; deletionCancel: string | null } | undefined): DeletionSubscriptionState {
    if (!account?.stripeSubscriptionId) return 'NONE';
    if (account.cancelAtPeriodEnd) return 'ENDS_AT_PERIOD_END';
    // Asked and not yet taken (PENDING), or never marked (NULL): the daily purge asks Stripe again.
    return account.deletionCancel === 'DONE' ? 'NONE' : 'CANCELLATION_PENDING';
}

/** The signed-in person's deleted workspaces they hold OWNER in and may still restore (an account route: no workspace context exists for them). */
export async function listRestorableWorkspaces(ctx: UserRequestContext, deps: Pick<BillingDeletionDeps, 'env'> = {}): Promise<{ workspaces: RestorableWorkspaceView[] }> {
    const rows = await runWithoutRls({ reason: 'workspace-deletion-discovery' }, async (db) => {
        const cutoff = workspaceRestoreCutoff(await WorkspaceDeletionRepository.dbNow(db));
        return WorkspaceDeletionRepository.restorableForOwner(db, ctx.userId, cutoff);
    });
    // #98: each one's subscription, as the deletion left it (SaaS only; self-hosted has none).
    const accounts = new Map<string, Awaited<ReturnType<typeof BillingRepository.find>>>();
    if (billingMode(deps.env ?? env) === 'SAAS' && rows.length > 0) {
        await runWithoutRls({ reason: 'billing' }, async (db) => {
            for (const w of rows) accounts.set(w.id, await BillingRepository.find(db, w.id));
        });
    }
    return {
        workspaces: rows.map((w) => ({
            workspaceId: w.id,
            name: w.name,
            slug: w.slug,
            deletedAt: w.deletedAt!.toISOString(),
            restorableUntil: workspaceRestorableUntil(w.deletedAt!).toISOString(),
            accountDeletionRequested: w.purgeAccountOfId !== null,
            subscription: deletionSubscriptionOf(accounts.get(w.id) ?? undefined),
            subscriptionEndsAt: accounts.get(w.id)?.cancelAtPeriodEnd ? (accounts.get(w.id)?.currentPeriodEnd?.toISOString() ?? null) : null,
        })),
    };
}

/**
 * One of its OWNERs restores a deleted workspace, whole, within the window (by the database's clock). Anyone else, a
 * workspace that is not deleted, or one past the window, is the same 404 (a stranger cannot probe). The account
 * deletion asked with it is cancelled. Audited.
 */
export async function restoreWorkspace(ctx: UserRequestContext, workspaceId: unknown, deps: { billing?: BillingDeletionDeps } = {}): Promise<{ slug: string; offerToKeepSubscription: boolean }> {
    const id = typeof workspaceId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(workspaceId) ? workspaceId : null;
    if (!id) throw new NotFoundError('Workspace not found.');
    const ownerOf = await runWithoutRls({ reason: 'workspace-deletion-discovery' }, async (db) => {
        const cutoff = workspaceRestoreCutoff(await WorkspaceDeletionRepository.dbNow(db));
        return (await WorkspaceDeletionRepository.restorableForOwner(db, ctx.userId, cutoff)).some((w) => w.id === id);
    });
    if (!ownerOf) throw new NotFoundError('Workspace not found.');
    // An OWNER the discovery above verified (issue #111: `WORKSPACE_RESTORE`; the database holds it to the membership).
    const scope = { workspaceId: id, userId: ctx.userId, requestId: ctx.requestId, bookScope: systemBookScope('WORKSPACE_RESTORE') };
    const restored = await runInWorkspaceContext(scope, async (db) => {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'workspace-owner:' + id}))`;
        const me = await MembershipRepository.findForUser(db, id, ctx.userId);
        if (!me || me.role !== 'OWNER') throw new NotFoundError('Workspace not found.');
        const cutoff = workspaceRestoreCutoff(await WorkspaceDeletionRepository.dbNow(db));
        const asked = (await db.workspace.findFirst({ where: { id }, select: { purgeAccountOfId: true } }))?.purgeAccountOfId ?? null;
        const slug = await WorkspaceDeletionRepository.restore(db, id, cutoff);
        if (!slug) throw new NotFoundError('Workspace not found.');
        await logEvent(scope, { action: 'WORKSPACE_RESTORED', entityType: 'Workspace', entityId: id, details: {} }, { db });
        return { slug, asked };
    });
    // The account deletion asked with it is cancelled on the account too (unless another deleted workspace asks it).
    if (restored.asked) await runWithoutRls({ reason: 'account-deletion-request' }, (db) => WorkspaceDeletionRepository.cancelAccountDeletion(db, restored.asked!));
    // #98: the deletion's cancellation is forgotten; an ending subscription is OFFERED to be kept on the Billing page,
    // never renewed here.
    const offer = await offerToKeepSubscription(id, deps.billing);
    return { slug: restored.slug, offerToKeepSubscription: offer };
}

// ─── The purge ──────────────────────────────────────────────────────

/** Workspaces a page of the purge's sweep reads (A-65: a run goes on, page after page, while workspaces are due). */
export const WORKSPACE_PURGE_BATCH = 20;
/**
 * How long a run starts new workspaces (A-65): past it, the run stops before the next one and the next day's run
 * continues after the last workspace this one reached. A workspace already started finishes (its own transaction has
 * `PURGE_TX_TIMEOUT_MS`).
 */
export const WORKSPACE_PURGE_RUN_BUDGET_MS = 30 * 60 * 1000;
/** The purge's round-robin cursor (`JobCursor`, A-65): the last workspace a run reached. */
export const WORKSPACE_PURGE_CURSOR = 'workspace-purge';
/** A large workspace's cascade deletes hundreds of thousands of rows. */
const PURGE_TX_TIMEOUT_MS = 30 * 60 * 1000;

const BOOK_IDS_PAGE = 500;

export interface WorkspacePurgeResult {
    /** Workspaces this run reached (every one due, unless its budget ran out: then `more`). */
    due: number;
    purged: number;
    /** Due when found, but restored (or gone) by the time it was locked. */
    skipped: number;
    failed: number;
    /** True when the run's budget ran out with workspaces still due (the next run continues after the last reached). */
    more: boolean;
    accountsDeleted: number;
    /** #98: deleted workspaces' subscriptions whose cancellation reached Stripe this run, and those still pending. */
    subscriptionsCancelled: number;
    cancellationsPending: number;
    /** #98: purged workspaces' Stripe customers deleted this run, and those whose deletion failed (tried again tomorrow). */
    customersDeleted: number;
    customersFailed: number;
}

export interface WorkspacePurgeDeps {
    removeJobs?: WorkspaceJobRemover;
    deleteObjects?: (workspaceId: string) => Promise<number>;
    /** Tests: the app data its games' engine files are removed from (default the configured one; null: there is none). */
    appData?: string | null;
    batch?: number;
    billing?: BillingDeletionDeps;
    /** Tests: the cursor's name (a suite's own), the workspaces discovery may read, the run's clock and budget. */
    cursorName?: string;
    workspaceIds?: readonly string[];
    clock?: () => number;
    budgetMs?: number;
}

/**
 * The daily purge. For EVERY workspace deleted 30 days ago or more (A-65: a sweep round the workspaces in id order from
 * the purge's `JobCursor`, page after page, until none is left or `WORKSPACE_PURGE_RUN_BUDGET_MS` is spent; then the
 * next run continues after the last one reached, so a backlog drains and a workspace that fails every day is tried once
 * a run and passed): (1) its stored objects are deleted
 * (with what the app keeps on this computer for its games' engine work, 13.2)
 * and (2) every job naming it removed — either failing stops THAT workspace's purge (logged, counted, due again
 * tomorrow); doing these first is retry-safe, because a workspace past its window can no longer be restored, so
 * objects and jobs gone before rows that a failed transaction left behind lose nothing anyone could get back, while a
 * row deleted first would leave objects or jobs nothing could find again; then (3) one transaction, outside row-level
 * security as the owning role (app_user may never delete a workspace row): the row is locked only while still due,
 * its contents counted, the row deleted (the cascade takes every workspace-scoped row), the requesting OWNER's account
 * deleted when they asked and hold no other membership — and since 5.H-b (issue #77 item 2) every former member's
 * account that asked for its deletion with ANY workspace (`User.deletionRequestedAt`) and has no membership left,
 * so a request made while the account still belonged to another deleted workspace is honoured by whichever purge
 * comes last, the workspace's whole AUDIT TRAIL deleted (decision A), and
 * the platform's `PurgedWorkspace` record written. The counts go to the job's result and the log (ids and counts).
 */
export async function purgeDeletedWorkspaces(deps: WorkspacePurgeDeps = {}): Promise<WorkspacePurgeResult> {
    const batch = deps.batch ?? WORKSPACE_PURGE_BATCH;
    const removeJobs = deps.removeJobs ?? defaultJobRemover;
    const deleteObjects = deps.deleteObjects ?? ((workspaceId: string) => deleteWorkspaceObjects(workspaceId));
    // #98: first, the deleted workspaces whose subscription's cancellation has not reached Stripe (never throws).
    const cancels = await retryDeletionCancellations(deps.billing);
    const cursorName = deps.cursorName ?? WORKSPACE_PURGE_CURSOR;
    const clock = deps.clock ?? (() => Date.now());
    const budgetMs = deps.budgetMs ?? WORKSPACE_PURGE_RUN_BUDGET_MS;
    const discovery = { reason: 'workspace-deletion-discovery' } as const;
    const { cutoff, cursor } = await runWithoutRls(discovery, async (db) => ({
        cutoff: workspaceRestoreCutoff(await WorkspaceDeletionRepository.dbNow(db)),
        cursor: await JobCursorRepository.read(db, cursorName),
    }));
    const result: WorkspacePurgeResult = {
        due: 0,
        purged: 0,
        skipped: 0,
        failed: 0,
        more: false,
        accountsDeleted: 0,
        subscriptionsCancelled: cancels.cancelled,
        cancellationsPending: cancels.pending,
        customersDeleted: 0,
        customersFailed: 0,
    };
    const startedAt = clock();
    // A-65: every workspace due, page after page round the ring from the cursor, until the budget runs out — never a
    // fixed few a day, and a workspace whose purge fails every day is tried once a run and passed, not first in line.
    const sweep = await sweepRing({
        cursor,
        page: batch,
        read: (bound, take) => runWithoutRls(discovery, (db) => WorkspaceDeletionRepository.listPurgeDue(db, cutoff, { ...bound, workspaceIds: deps.workspaceIds }, take)),
        handle: (ws) => purgeOneWorkspace(ws.id),
        save: (c) => runWithoutRls(discovery, (db) => JobCursorRepository.save(db, cursorName, c)),
        inBudget: () => clock() - startedAt < budgetMs,
    });
    result.due = sweep.reached;
    result.more = sweep.more;
    // #98: the purged workspaces' Stripe customers (this run's and any a previous run could not delete; never throws).
    const customers = await deletePurgedCustomers(deps.billing);
    result.customersDeleted = customers.deleted;
    result.customersFailed = customers.failed;
    return result;

    /** 13.2: each book's folder under the app data (no cascade takes a file), a page of ids at a time. 13.3: and the copies in a folder the author chose. */
    async function removeEngineFiles(workspaceId: string): Promise<void> {
        const appData = deps.appData === undefined ? appDataRoot() : deps.appData;
        if (appData === null) return;
        for (let after = ''; ; ) {
            const page = await runWithoutRls({ reason: 'workspace-purge' }, (db) => WorkspaceDeletionRepository.bookIds(db, workspaceId, after, BOOK_IDS_PAGE));
            for (const id of page) {
                await removeProjectData(id, appData);
                await clearChosenCheckpoints(await runInWorkspaceContext(jobScope(workspaceId), (db) => chosenCheckpointPlaces(db, workspaceId, id)), { workspaceId, bookId: id });
            }
            if (page.length < BOOK_IDS_PAGE) return;
            after = page[page.length - 1];
        }
    }

    /** 17.1: each study's folder of evidence (no cascade takes a file), a page of ids at a time; the rows go with the workspace. */
    async function removeEvidenceFiles(workspaceId: string): Promise<void> {
        const appData = deps.appData === undefined ? appDataRoot() : deps.appData;
        if (appData === null) return;
        for (let after = ''; ; ) {
            const page = await runWithoutRls({ reason: 'workspace-purge' }, (db) => WorkspaceDeletionRepository.evidenceFolders(db, workspaceId, after, BOOK_IDS_PAGE));
            for (const study of page) await removeEvidenceFolder(study.folderId, appData);
            if (page.length < BOOK_IDS_PAGE) return;
            after = page[page.length - 1].id;
        }
    }

    async function purgeOneWorkspace(id: string): Promise<void> {
        const ws = { id };
        try {
            const objects = await deleteObjects(ws.id);
            await removeEngineFiles(ws.id);
            await removeEvidenceFiles(ws.id);
            const jobs = await removeJobs(ws.id);
            const purged = await runWithoutRls({ reason: 'workspace-purge' }, (db) =>
                db.$transaction(
                    async (tx) => {
                        const cutoff = workspaceRestoreCutoff(await WorkspaceDeletionRepository.dbNow(tx));
                        const locked = await WorkspaceDeletionRepository.lockPurgeDue(tx, ws.id, cutoff);
                        if (!locked) return null;
                        const counts = await WorkspaceDeletionRepository.contents(tx, ws.id);
                        // 5.H-b (issue #77 item 2): every member whose account asked to be deleted, with whichever workspace.
                        const asking = await WorkspaceDeletionRepository.membersAskingDeletion(tx, ws.id);
                        // #98: the workspace's Stripe customer goes too — recorded here (its account row goes with the
                        // workspace) and deleted at Stripe after the commit; a failure stays recorded for the next run.
                        const customer = (await BillingRepository.find(tx, ws.id))?.stripeCustomerId ?? null;
                        if (customer) await StripeCustomerCleanupRepository.add(tx, customer);
                        if ((await WorkspaceDeletionRepository.purge(tx, ws.id, cutoff)) !== 1) return null;
                        let accountsDeleted = 0;
                        for (const userId of [...new Set([...(locked.purgeAccountOfId ? [locked.purgeAccountOfId] : []), ...asking])]) {
                            // A workspace has few members: each is locked, then checked, under the purge's transaction (#79).
                            if (await WorkspaceDeletionRepository.deleteAccountIfUnheld(tx, userId, { requireRequest: false })) accountsDeleted++;
                        }
                        const accountDeleted = accountsDeleted > 0;
                        // Full deletion is full (decision A): the trail goes too, and the platform keeps only that it was purged.
                        const auditRows = await WorkspaceDeletionRepository.deleteAuditTrail(tx, ws.id);
                        // The workspace's own job cursors (7.4 review): global rows, so no cascade takes them.
                        await JobCursorRepository.deleteNamed(tx, workspaceJobCursorNames(ws.id));
                        await WorkspaceDeletionRepository.recordPurged(tx, ws.id);
                        logger.info('workspace purged', {
                            component: 'workspace-purge',
                            workspaceId: ws.id,
                            ...counts,
                            auditRows,
                            objectsDeleted: objects,
                            jobsRemoved: jobs.removed,
                            jobsActive: jobs.active,
                            accountDeleted,
                        });
                        return { accountDeleted, accountsDeleted };
                    },
                    { maxWait: 10_000, timeout: PURGE_TX_TIMEOUT_MS },
                ),
            );
            if (purged) {
                result.purged++;
                result.accountsDeleted += purged.accountsDeleted;
                workspaceKeys.clear(ws.id);
            } else {
                result.skipped++;
            }
        } catch (err) {
            result.failed++;
            logger.error('workspace purge failed for one workspace', { component: 'workspace-purge', workspaceId: ws.id, error: safeErrorMessage(err) });
        }
    }
}
