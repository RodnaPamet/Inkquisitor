/**
 * Prisma ↔ PostgreSQL row-level security: the ONE way application code
 * reaches a workspace-scoped table.
 *
 *   runInWorkspaceContext(ctx, (db) => …)
 *       Opens a transaction, `SET LOCAL ROLE app_user`, and binds
 *       `app.workspace_id`, `app.book_scope` (issue #111: the context's
 *       REQUIRED book scope, `bookScopeSetting`), `app.user_id` (the acting
 *       person, which the database holds the scope to) and `app.request_id` with
 *       `set_config(…, true)`. Every policy (`workspace_isolation`, and the
 *       restrictive `book_scope` on every book-keyed table) then bites, for
 *       every query on `db`. It also turns JIT off for the transaction: a
 *       restrictive policy's subqueries multiply a scan's estimated cost by
 *       its rows (the planner counts every arm of an OR, the ones a full
 *       member's first term short-circuits included), and past
 *       `jit_above_cost` PostgreSQL spends seconds compiling a statement that
 *       runs in milliseconds (measured: 2.3 s for 11,000 facts). These are
 *       short OLTP statements JIT never speeds up. `SET LOCAL` /
 *       `set_config(…, true)` are transaction-scoped, so they reset at commit
 *       or rollback and are safe under PgBouncer's transaction pooling.
 *
 *   runWithoutRls({ reason }, (db) => …)
 *       The explicit, grep-able bypass, for code that must work before a
 *       workspace is known (sign-in, sign-up, the membership gate). The
 *       `superuser_bypass` policy admits any role but app_user, which is what
 *       the plain client connects as. Every call is logged with its reason;
 *       the reason is a closed union.
 *
 *   withRlsTripwire(client)  (./rls-tripwire.ts, re-exported here)
 *       A Prisma query extension that LOGS (never blocks) a query on a
 *       workspace-scoped model made outside both of the above — warn for a
 *       write, debug for a read. The database is the gate; the tripwire
 *       turns "why is this empty" into a log line naming the model.
 *
 * Lifted from inflect-compliance's `src/lib/db/rls-middleware.ts` and
 * `src/lib/db-context.ts` (see docs/carve-manifest.md): tenant → workspace,
 * `app.tenant_id` → `app.workspace_id`; the read-replica, job and global
 * variants and the audit-extension plumbing are not carried.
 *
 * See docs/rls-workspace-isolation.md.
 */
import type { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { RequestContext } from '@/app-layer/types';
import { bookScopeSetting, systemBookScope, type BookScope } from './book-scope';

export { bookScopeSetting, booksScope, NO_BOOKS, BookScopeError, ALL_BOOKS_SETTING } from './book-scope';
export type { BookScope } from './book-scope';
import { logger } from '@/lib/observability/logger';
import { runWithDbContext, type DbContextData } from './db-context';
import { workspaceKeysFor } from './key-registry';
import { prisma } from '@/lib/db';

/** The transaction client handed to a context callback. */
export type PrismaTx = Prisma.TransactionClient;

/**
 * Declared, not inherited: Prisma's defaults (2 s to get a connection, 5 s
 * to finish) are whatever the library version says. These are the product's.
 */
export const WORKSPACE_TX_OPTIONS = { maxWait: 5_000, timeout: 10_000 } as const;

/**
 * What a workspace context needs: an identified workspace (and, for the audit, a request and its user), and the books
 * it may reach (issue #111): a REQUIRED `BookScope` (`./book-scope.ts`), so a scope built without one fails `tsc`.
 * A context for a person is a `WorkspaceRequestContext` (`memberContext`); a job's is `jobScope(workspaceId)`.
 */
export type WorkspaceScope = Pick<RequestContext, 'requestId' | 'userId'> & { workspaceId: string; bookScope: BookScope };

/**
 * A background job's scope: one workspace, every book, and NO person (`systemBookScope('JOB')`; a job scope that names
 * a user is refused when it is bound). A job acting for a member builds `memberContext` from the membership row
 * instead, and so is held to that member's books.
 */
export function jobScope(workspaceId: string, requestId: string = randomUUID()): WorkspaceScope {
    return { workspaceId, requestId, bookScope: systemBookScope('JOB') };
}

/**
 * Run `callback` in a transaction under the workspace's row-level security.
 * Usecases call this with their `WorkspaceRequestContext`; repositories take
 * the `db` it hands them.
 */
export async function runInWorkspaceContext<T>(
    ctx: WorkspaceScope,
    callback: (db: PrismaTx) => Promise<T>,
    // `REPEATABLE READ`, for a long READ whose statements must all see one moment (12.4: a game's entries and their version
    // numbers). Never for a write, which would then fail on a race it wins under the default.
    options: { client?: PrismaClient; timeout?: number; isolationLevel?: 'RepeatableRead' } = {},
): Promise<T> {
    if (!ctx.workspaceId) {
        throw new Error('runInWorkspaceContext requires a workspaceId');
    }
    const client = options.client ?? prisma;
    // Before anything is read: an absent or malformed scope is refused, never bound as something wider.
    const bookScope = bookScopeSetting(ctx.bookScope, ctx);
    // The acting person, beside the scope: the policies narrow a '*' bound for a collaborator to its grants, and
    // refuse every book to a person who is not a member (`app_book_scope()`). '' is no person (a job, a share link).
    const actor = ctx.userId ?? '';
    // The workspace's data keys, resolved NOW, before the transaction holds a
    // connection: the key manager reads them on a pooled connection of its
    // own, and a lookup made from inside the transaction would wait for a
    // second connection while holding the first (a small pool deadlocks).
    // Only a client that encrypts is registered; a missing key fails here.
    const keys = workspaceKeysFor(client);
    let deks: DbContextData['deks'];
    if (keys) {
        const primary = await keys.getDek(ctx.workspaceId);
        const previous = await keys.getPreviousDek(ctx.workspaceId).catch(() => null);
        deks = { primary, previous };
    }
    return runWithDbContext(
        { workspaceId: ctx.workspaceId, actorUserId: ctx.userId, requestId: ctx.requestId, source: 'workspace', deks },
        () =>
            client.$transaction(
                async (tx) => {
                    await tx.$executeRaw`SET LOCAL ROLE app_user`;
                    await tx.$executeRaw`SELECT set_config('app.workspace_id', ${ctx.workspaceId}, true), set_config('app.book_scope', ${bookScope}, true), set_config('app.user_id', ${actor}, true), set_config('app.request_id', ${ctx.requestId}, true), set_config('jit', 'off', true)`;
                    return callback(tx);
                },
                { ...WORKSPACE_TX_OPTIONS, ...(options.timeout ? { timeout: options.timeout } : {}), ...(options.isolationLevel ? { isolationLevel: options.isolationLevel } : {}) },
            ),
    );
}

/**
 * Switch a transaction the caller already holds into a workspace's row-level
 * security: `SET LOCAL ROLE app_user` and the transaction-local
 * `app.workspace_id`, with every book in scope (`app.book_scope` '*': the
 * account is the new workspace's OWNER). For the one flow that must do work as the owning role
 * first and as the workspace after, in ONE transaction: sign-up creates the
 * user and the workspace (no workspace context can exist before the
 * workspace does), then switches here to write the membership and the audit
 * rows under the policies (`src/app-layer/usecases/sign-up.ts`). Everything
 * else uses `runInWorkspaceContext`.
 */
export async function bindWorkspaceInTransaction(tx: PrismaTx, ctx: { workspaceId: string; requestId: string }): Promise<void> {
    if (!ctx.workspaceId) throw new Error('bindWorkspaceInTransaction requires a workspaceId');
    await tx.$executeRaw`SET LOCAL ROLE app_user`;
    await tx.$executeRaw`SELECT set_config('app.workspace_id', ${ctx.workspaceId}, true), set_config('app.book_scope', ${bookScopeSetting(systemBookScope('WORKSPACE_PROVISIONING'))}, true), set_config('app.user_id', '', true), set_config('app.request_id', ${ctx.requestId}, true), set_config('jit', 'off', true)`;
}

/**
 * Why a caller may skip row-level security. Adding a reason is a review
 * decision, not a routine change; the runtime refuses any other string.
 */
export type RlsBypassReason =
    /** Sign-in and the JWT callback: who is this, and which workspaces are theirs? */
    | 'auth-identity'
    /** The membership gate resolving a workspace slug before a context exists. */
    | 'workspace-discovery'
    /** Sign-up creating a workspace, its key and its OWNER in one transaction. */
    | 'workspace-creation'
    /** Reading a workspace's whole audit chain to verify it. */
    | 'audit-verification'
    /**
     * The daily book purge (Phase 1.H) finding books deleted more than 30 days
     * ago, in every workspace: ids only; each is then purged inside its own
     * workspace's context.
     */
    | 'book-purge-discovery'
    /**
     * The daily call-log retention (Phase 2.H): deletes `AiCallLog` rows past
     * the retention, in every workspace. The append-only trigger admits that
     * delete only for a role other than app_user, and only for a row older
     * than its own floor.
     */
    | 'ai-call-log-retention'
    /**
     * The minutely fact-layer dispatcher (Phase 4.1, D27) finding due bible fact
     * extractions and embedding tasks in every workspace: ids only; each is then
     * marked, enqueued or embedded inside its own workspace's context.
     */
    | 'fact-layer-discovery'
    /**
     * The nightly continuity dispatcher (Phase 4.2, D28) finding the books changed
     * since their last deep check, in every workspace: ids only; each book's run is
     * then created and queued inside its own workspace's context.
     */
    | 'continuity-discovery'
    /**
     * The hourly fact backfill (Phase 4.H-b, D31, D32) finding the workspaces with bible entries never extracted (saved
     * before 4.1) or backfill rows due, in every workspace, and keeping its round-robin cursor (`JobCursor`): ids only;
     * each workspace's rows are then written and queued inside its own context.
     */
    | 'fact-backfill-discovery'
    /**
     * The nightly draft-reading dispatcher (Phase 5.3, D35) finding the books with a scene whose text changed since it
     * was last read, in every workspace: ids only; each book's run is then created and queued inside its own context.
     */
    | 'draft-discovery'
    /**
     * The daily scene purge (Phase 5.H-a, issue #71) finding scenes deleted more than 30 days ago, in every workspace:
     * ids only; each is then purged inside its own workspace's context.
     */
    | 'scene-purge-discovery'
    /**
     * The scene purge itself (Phase 5.H-a): deleting a scene due for purge and its book-keyed history (text, note and
     * card versions), on which app_user holds no DELETE, as the owning role, in one transaction after a re-check under
     * the scene row's lock; its audit row is then appended under the workspace's row-level security.
     */
    | 'scene-purge'
    /**
     * Whole-workspace deletion (Phase 5.H-a, D36): the account's list of the workspaces it may restore (a deleted
     * workspace has no context a request can enter), and the daily purge finding workspaces deleted more than 30 days
     * ago. Ids, names and dates only.
     */
    | 'workspace-deletion-discovery'
    /**
     * The workspace purge itself (Phase 5.H-a, D36): deleting a due workspace row, whose cascade takes everything it
     * holds, and the account of an OWNER who asked for it with no other workspace. The `Workspace` delete is refused to
     * app_user by trigger, so it runs here, as the owning role, after a re-check under the row's lock.
     */
    | 'workspace-purge'
    /**
     * An account's own deletion request (Phase 5.H-b, issue #77 item 2): `User.deletionRequestedAt` of the requesting
     * OWNER, written when they ask for their account to go with a workspace and cleared when that workspace is
     * restored. Only that column of that user; app_user holds no grant on it. Since #79 also READ for the signed-in
     * person alone, so the invitation page can say that accepting does not cancel their request.
     */
    | 'account-deletion-request'
    /**
     * The daily data retention (owner decisions 2026-12-12, issues #123 and #115; `usecases/data-retention.ts`): as the
     * owning role (app_user holds no DELETE on these tables), bounded deletes of ENDED rows past their window, by the
     * database's clock — invitations and share links 30 days after they ended, sessions 90 days after they ended,
     * processed Stripe event ids 90 days after they were recorded. Ids and counts only leave it.
     */
    | 'data-retention'
    /**
     * #79 (owner decision 2026-12-12): deleting an account that asked for its deletion and holds no membership left —
     * its last one ended without a workspace purge (the member was removed). The account's row is locked, its memberships
     * counted under that lock, and only then deleted; ids only leave it.
     */
    | 'account-purge'
    /**
     * The daily export retention (Phase 6.2, D39) finding the ready exports past their expiry, in every workspace: ids
     * only; each file is then deleted and its row marked EXPIRED inside its own workspace's context.
     */
    | 'export-retention-discovery'
    /**
     * Plans and billing (Phase 7.1, D43): the billing usecases' writes of `BillingAccount` (app_user may only read it,
     * so no workspace-context path can change a plan) and the Stripe webhook, which learns the workspace from the
     * customer it names and records the event id (`StripeEvent`, global). Ids, codes and amounts only; the audit row is
     * then appended under the workspace's row-level security in the same transaction.
     */
    | 'billing'
    /**
     * A person's lifecycle email choices (Phase 7.2, D44): `EmailPreference` is the person's own, across workspaces,
     * and the one-click unsubscribe link writes it with no session (the signed token names the person and the
     * category). Also the send job's read of the recipient's address, whether it is verified and their choice, just
     * before it sends. A user id, a category code and a boolean; nothing of a workspace.
     */
    | 'email-preferences'
    /**
     * The hourly lifecycle email dispatcher (Phase 7.2, D44) walking the live workspaces from its round-robin cursor
     * (`JobCursor`): ids only; each workspace's reminders and progress notes are then decided, recorded and queued
     * inside its own context.
     */
    | 'lifecycle-email-discovery'
    /**
     * Phase 7.3 (D46): redeeming an invitation. Before the workspace is known, the invitation its token's SHA-256
     * names (ids, codes, dates and the invited address), the redeeming account's address and whether its provider
     * proved it, and whether the workspace still stands. The claim, the membership and the grants are then written
     * under the workspace's row-level security.
     */
    | 'invite-redemption'
    /**
     * Phase 7.3 (D46): opening a read-only share link with no session. The link its token's SHA-256 names (its
     * workspace, book, subject, expiry and revocation) and whether its book and workspace still stand: ids, codes and
     * dates only. The one book is then read under its workspace's row-level security.
     */
    | 'share-link-resolution'
    /**
     * Phase 7.3 (D46, the 7.3 review): whether a COLLABORATOR's workspace is on a plan that includes collaborators,
     * asked as the membership gate builds the context (before one exists): the workspace's billing account (plan and
     * status) and nothing else. A full member never asks it.
     */
    | 'collaborator-plan'
    /**
     * The restore drill (7.4, D47; scripts/restore-verify.ts): a database just restored from a backup into a scratch
     * instance, read whole to prove it is readable (migrations, row counts, every workspace's key and audit chain).
     * Counts and codes leave it; no row does.
     */
    | 'restore-verification'
    /**
     * The embedding backfill (7.4, D41, #89) finding live workspaces and keeping its cursors (`JobCursor`): ids only;
     * each workspace's rows are then read, embedded and written inside its own context.
     */
    | 'embedding-backfill-discovery'
    /**
     * The question dedupe rekey (#43 item 1) finding live workspaces and keeping its cursor (`JobCursor`): ids only;
     * each workspace's questions are then read and re-keyed inside its own context.
     */
    | 'question-rekey-discovery'
    /**
     * In-app notifications (#110): which collaborators hold a grant for an act's one book. A collaborator's own
     * transaction sees only its own book grants, so a comment it writes could not tell that another collaborator on
     * the thread was granted the book. Read BEFORE the act's transaction opens (never from inside it: that waited for
     * a second pooled connection while the transaction held the first), user ids only; the act then reads the people
     * it names, their memberships, and writes the notification in its own transaction (`readBookReach`).
     * Also (#122) a background pass's notice: the workspace's full OWNERs, user ids only; the notice is then written
     * in the pass's own workspace context.
     */
    | 'notification-recipients'
    /**
     * The deep check's pilot report (reasoning roadmap I5.1; `scripts/continuity-report.ts`, the operator's): finished
     * runs' counts, codes and cost, proposals counted by run and status, explanations dismissed counted by book.
     * Read-only; no encrypted column is selected, and no id or word leaves it.
     */
    | 'continuity-report'
    /**
     * The tool host, as it starts and then every few minutes (Phase 13.2): which live workspaces hold a run some worker
     * held, ids only. Each workspace's runs are then settled inside its own context (`settleLostRuns`).
     */
    | 'tool-run-discovery'
    /** Tests exercising the bypass path or seeding rows. */
    | 'test';

const KNOWN_REASONS: ReadonlySet<RlsBypassReason> = new Set<RlsBypassReason>([
    'auth-identity',
    'workspace-discovery',
    'workspace-creation',
    'audit-verification',
    'book-purge-discovery',
    'ai-call-log-retention',
    'fact-layer-discovery',
    'continuity-discovery',
    'fact-backfill-discovery',
    'draft-discovery',
    'scene-purge-discovery',
    'export-retention-discovery',
    'scene-purge',
    'workspace-deletion-discovery',
    'workspace-purge',
    'account-deletion-request',
    'data-retention',
    'account-purge',
    'billing',
    'email-preferences',
    'lifecycle-email-discovery',
    'invite-redemption',
    'share-link-resolution',
    'collaborator-plan',
    'restore-verification',
    'embedding-backfill-discovery',
    'question-rekey-discovery',
    'notification-recipients',
    'continuity-report',
    'tool-run-discovery',
    'test',
]);

/** Run `callback` with the plain client, outside row-level security. */
export async function runWithoutRls<T>(
    options: { reason: RlsBypassReason; client?: PrismaClient },
    callback: (db: PrismaClient) => Promise<T>,
): Promise<T> {
    if (!KNOWN_REASONS.has(options.reason)) {
        throw new Error(
            `runWithoutRls called with unknown reason '${String(options.reason)}'. Add it to RlsBypassReason ` +
                'after reviewing whether the bypass is required.',
        );
    }
    logger.debug('rls-middleware.bypass_invoked', { component: 'rls-middleware', reason: options.reason });
    return runWithDbContext({ source: `bypass:${options.reason}` }, () => callback(options.client ?? prisma));
}

export { GLOBAL_MODELS, WORKSPACE_SCOPED_MODELS, workspaceScopedModelNames, withRlsTripwire } from './rls-tripwire';
