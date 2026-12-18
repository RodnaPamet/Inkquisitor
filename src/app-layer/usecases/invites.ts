/**
 * INVITATIONS (Phase 7.3, decision D46): the OWNER invites a co-author, an editor or a beta reader by email, to some
 * of the workspace's books; the invited person redeems it signed in.
 *
 * THE TOKEN is 32 random bytes, handed out ONCE (in the email and in the create answer, for the OWNER to copy) and
 * stored only as its SHA-256 (`tokenHash`), so a read of the table redeems nothing. The link carries it in its
 * FRAGMENT (`/invite#t=…`): a fragment never reaches a server, an access log, a proxy or a `Referer`; the page POSTs
 * it in a request body.
 *
 * REDEMPTION (`redeemInvite`) is the inflect-compliance `redeemInvite` pattern, adapted (`docs/carve-manifest.md`):
 * the invitation's token is single-use, expiring and email-bound, and is claimed by ONE conditional update (open, not
 * revoked, not expired by the database's clock) in the same transaction as the membership and its grants. It is
 * redeemed only by a signed-in account whose address IS the invited address and whose address its sign-in provider
 * vouched for (`User.emailVerified`, set only by a vouched sign-in since 7.2): a leaked link is useless to any other
 * account. A mismatch is refused and the invitation stays usable by its own address (`INVITE_BURNS_ON_MISMATCH`
 * false: the owner kept it, 2026-12-10 — inflect burns it).
 *
 * THE PLAN: collaborators are the Pro plan's `COLLABORATORS` feature, asked at creation AND at redemption (a plan
 * that dropped since refuses the redemption), and at every request a collaborator makes (`getWorkspaceCtx`). No seat
 * price; a workspace holds at most `COLLABORATORS_MAX` collaborators and open invitations together (D46 answer 4).
 *
 * CONCURRENCY: creation and redemption take the workspace's collaborator lock FIRST
 * (`InviteRepository.lockCollaborators`), so their counts cannot move under them; expiry is judged by the DATABASE's
 * clock; a member is found by ONE exact lookup of the address; and a membership that already exists (a race with any
 * other path) answers 409 `ALREADY_MEMBER`, never a 500. ONE OPEN INVITATION AN ADDRESS: a new invitation to an
 * address REPLACES the open one (revoked in the same transaction, audited `INVITE_REVOKED` with reason `REPLACED`), and
 * the partial unique index `WorkspaceInvite_one_open_per_email` holds it under concurrency.
 *
 * THE EMAIL is sent in the request, after the invitation commits, never through a job: a job's payload is stored in
 * Redis and its token would then rest outside the database's hash. It names its inviter's display name (D46 answer
 * 6, cleaned by `inviterNameForEmail`) and nothing else anybody wrote — no book title, no workspace name. A send that
 * fails leaves the invitation standing; the OWNER copies the link.
 *
 * AUDIT: `INVITE_CREATED`, `INVITE_REVOKED`, `INVITE_ACCEPTED` and `COLLABORATOR_BOOKS_CHANGED`, ids, codes and
 * counts; never the address, never the token.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { UserRequestContext } from '@/app-layer/context';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { BookRepository } from '@/app-layer/repositories/book.repository';
import { BookGrantRepository, InviteRepository } from '@/app-layer/repositories/collaboration.repository';
import { notifyInviteAcceptedInTx } from './notifications';
import { MembershipRepository } from '@/app-layer/repositories/membership.repository';
import { UserRepository } from '@/app-layer/repositories/user.repository';
import { looksLikeEmail, normaliseEmail } from '@/lib/auth/email-address';
import {
    COLLABORATOR_KINDS,
    COLLABORATOR_ROLE,
    COLLABORATORS_MAX,
    INVITE_BOOKS_MAX,
    INVITE_TTL_DAYS_DEFAULT,
    INVITE_TTL_DAYS_MAX,
    INVITES_LIST_MAX,
    INVITES_PENDING_MAX,
    isCollaboratorKind,
    type CollaboratorKind,
} from '@/lib/collaboration/vocabulary';
import { runInWorkspaceContext, runWithoutRls, type PrismaTx, booksScope } from '@/lib/db/rls-middleware';
import { emailBaseUrl } from '@/lib/email/links';
import { inviteEmail } from '@/lib/email/templates';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors/types';
import { sendEmail } from '@/lib/mailer';
import { logger } from '@/lib/observability/logger';
import { assertFeature } from './entitlements';
import { emailsOn } from './account-email';

const DAY_MS = 24 * 60 * 60 * 1000;

/** A unique constraint refused the write (Prisma's P2002): answered as a 409 by name, never a 500. */
function isUniqueViolation(err: unknown): boolean {
    return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'P2002';
}

/** A foreign key refused the write (Prisma's P2003): the account it names was deleted meanwhile (#79). */
function isForeignKeyViolation(err: unknown): boolean {
    return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'P2003';
}
const EMAIL_MAX = 320;

export type InviteStatus = 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';

export interface InviteView {
    id: string;
    email: string;
    kind: CollaboratorKind;
    bookIds: string[];
    status: InviteStatus;
    expiresAt: string;
    createdAt: string;
}

export interface CollaboratorView {
    membershipId: string;
    userId: string;
    name: string | null;
    email: string;
    kind: CollaboratorKind;
    bookIds: string[];
    joinedAt: string;
}

/** The SHA-256 a token is stored as (hex). */
export function inviteTokenHash(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** The link an invitation is opened by: the token in the fragment. */
export function inviteLink(token: string): string {
    return `${emailBaseUrl()}/invite#t=${token}`;
}

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

function statusOf(row: { acceptedAt: Date | null; revokedAt: Date | null; expiresAt: Date }, now: Date): InviteStatus {
    if (row.acceptedAt) return 'ACCEPTED';
    if (row.revokedAt) return 'REVOKED';
    return row.expiresAt.getTime() <= now.getTime() ? 'EXPIRED' : 'PENDING';
}

function toView(row: { id: string; email: string; collaboratorKind: string; bookIds: string[]; expiresAt: Date; acceptedAt: Date | null; revokedAt: Date | null; createdAt: Date }, now: Date): InviteView {
    return {
        id: row.id,
        email: row.email,
        kind: isCollaboratorKind(row.collaboratorKind) ? row.collaboratorKind : 'BETA_READER',
        bookIds: [...row.bookIds],
        status: statusOf(row, now),
        expiresAt: row.expiresAt.toISOString(),
        createdAt: row.createdAt.toISOString(),
    };
}

/** The books named, each live in the workspace (and not the read-only sample), in the order given; refused by name otherwise. */
async function requireInvitableBooks(db: PrismaTx, workspaceId: string, bookIds: readonly string[]): Promise<string[]> {
    const ids = [...new Set(bookIds)];
    if (ids.length === 0) throw new ValidationError('Choose at least one book.', { reason: 'BOOKS_REQUIRED' });
    if (ids.length > INVITE_BOOKS_MAX) throw new ValidationError('Too many books.', { reason: 'TOO_MANY_BOOKS', max: INVITE_BOOKS_MAX });
    // One read for every named book; the sample book is never offered to a collaborator (it is read-only for everyone).
    const found = await BookRepository.list(db, workspaceId, ids.length, ids);
    if (found.length !== ids.length || found.some((b) => b.sample)) throw new NotFoundError('Book not found.');
    return ids;
}

export interface CreateInviteInput {
    email: string;
    kind: string;
    bookIds: string[];
    days?: number;
}

export interface CreatedInvite {
    invite: InviteView;
    /** The link, shown to the OWNER once (it is never stored). */
    link: string;
    /** Whether an email reached a mail server (false: emails off, no mail server, or the send failed). */
    emailed: boolean;
}

export async function createInvite(ctx: WorkspaceRequestContext, input: CreateInviteInput, deps: { send?: typeof sendEmail } = {}): Promise<CreatedInvite> {
    await assertPermission(ctx, 'members.manage');
    const email = normaliseEmail(typeof input.email === 'string' ? input.email : '');
    if (!looksLikeEmail(email) || email.length > EMAIL_MAX) throw new ValidationError('Enter an email address.', { reason: 'EMAIL_INVALID' });
    if (!isCollaboratorKind(input.kind)) throw new ValidationError('Choose a role.', { reason: 'KIND_INVALID' });
    const kind = input.kind;
    const days = input.days ?? INVITE_TTL_DAYS_DEFAULT;
    if (!Number.isInteger(days) || days < 1 || days > INVITE_TTL_DAYS_MAX) throw new ValidationError('Choose how long the invitation lasts.', { reason: 'DAYS_INVALID', max: INVITE_TTL_DAYS_MAX });
    const token = randomBytes(32).toString('base64url');
    const { row, now, inviterName } = await runInWorkspaceContext(ctx, async (db) => {
        await InviteRepository.lockCollaborators(db, ctx.workspaceId);
        await assertFeature(db, ctx, 'COLLABORATORS');
        const bookIds = await requireInvitableBooks(db, ctx.workspaceId, input.bookIds ?? []);
        if (await MembershipRepository.hasMemberWithEmail(db, ctx.workspaceId, email)) throw new ConflictError('That address is already a member.', { reason: 'ALREADY_MEMBER' });
        const now = await InviteRepository.dbNow(db);
        // One open invitation an address: this one replaces any still open (expired or not).
        const replaced = await InviteRepository.listOpenForEmail(db, ctx.workspaceId, email);
        for (const old of replaced) await InviteRepository.revoke(db, ctx.workspaceId, old.id, now);
        const pending = await InviteRepository.countPending(db, ctx.workspaceId, now);
        if (pending >= INVITES_PENDING_MAX) {
            throw new ConflictError('Too many invitations are open.', { reason: 'INVITES_FULL', max: INVITES_PENDING_MAX });
        }
        if ((await MembershipRepository.countCollaborators(db, ctx.workspaceId)) + pending >= COLLABORATORS_MAX) {
            throw new ConflictError('This workspace has as many collaborators as it may.', { reason: 'COLLABORATORS_FULL', max: COLLABORATORS_MAX });
        }
        let row;
        try {
            row = await InviteRepository.create(db, {
                workspaceId: ctx.workspaceId,
                email,
                tokenHash: inviteTokenHash(token),
                collaboratorKind: kind,
                bookIds,
                invitedById: ctx.userId,
                expiresAt: new Date(now.getTime() + days * DAY_MS),
            });
        } catch (err) {
            if (isUniqueViolation(err)) throw new ConflictError('An invitation to that address is already open.', { reason: 'INVITE_OPEN' });
            throw err;
        }
        for (const old of replaced) {
            await logEvent(ctx, { action: 'INVITE_REVOKED', entityType: 'WorkspaceInvite', entityId: old.id, details: { kind: old.collaboratorKind, reason: 'REPLACED', by: row.id } }, { db });
        }
        await logEvent(ctx, { action: 'INVITE_CREATED', entityType: 'WorkspaceInvite', entityId: row.id, details: { kind, books: bookIds.length, days, replaced: replaced.length } }, { db });
        const inviter = await UserRepository.displayName(db, ctx.userId);
        return { row, now, inviterName: inviter };
    });
    const link = inviteLink(token);
    let emailed = false;
    if (deps.send || emailsOn()) {
        try {
            emailed = (await (deps.send ?? sendEmail)(inviteEmail(email, { inviteUrl: link, days, inviterName }))).delivered;
        } catch (err) {
            logger.warn('invite.email_failed', { inviteId: row.id, code: err instanceof Error ? err.name : 'unknown' });
        }
    }
    return { invite: toView(row, now), link, emailed };
}

export async function listInvites(ctx: WorkspaceRequestContext): Promise<{ invites: InviteView[]; truncated: boolean }> {
    await assertPermission(ctx, 'members.manage');
    const { rows, now } = await runInWorkspaceContext(ctx, async (db) => ({ rows: await InviteRepository.list(db, ctx.workspaceId), now: await InviteRepository.dbNow(db) }));
    return { invites: rows.slice(0, INVITES_LIST_MAX).map((r) => toView(r, now)), truncated: rows.length > INVITES_LIST_MAX };
}

export async function revokeInvite(ctx: WorkspaceRequestContext, inviteId: string): Promise<{ id: string; status: InviteStatus }> {
    await assertPermission(ctx, 'members.manage');
    return runInWorkspaceContext(ctx, async (db) => {
        const row = await InviteRepository.find(db, ctx.workspaceId, inviteId);
        if (!row) throw new NotFoundError('Invitation not found.');
        const now = await InviteRepository.dbNow(db);
        if ((await InviteRepository.revoke(db, ctx.workspaceId, inviteId, now)) === 0) {
            return { id: inviteId, status: statusOf(row, now) };
        }
        await logEvent(ctx, { action: 'INVITE_REVOKED', entityType: 'WorkspaceInvite', entityId: inviteId, details: { kind: row.collaboratorKind } }, { db });
        return { id: inviteId, status: 'REVOKED' };
    });
}

export async function listCollaborators(ctx: WorkspaceRequestContext): Promise<CollaboratorView[]> {
    await assertPermission(ctx, 'members.manage');
    const rows = await runInWorkspaceContext(ctx, (db) => MembershipRepository.listForWorkspace(db, ctx.workspaceId));
    return rows.flatMap((r) =>
        isCollaboratorKind(r.collaboratorKind)
            ? [{ membershipId: r.id, userId: r.user.id, name: r.user.name, email: r.user.email, kind: r.collaboratorKind, bookIds: r.bookGrants.map((g) => g.bookId), joinedAt: r.createdAt.toISOString() }]
            : [],
    );
}

/** Replace the books a collaborator reaches (the OWNER's; at least one: a collaborator with none is removed instead). */
export async function setCollaboratorBooks(ctx: WorkspaceRequestContext, membershipId: string, bookIds: string[]): Promise<{ membershipId: string; bookIds: string[] }> {
    await assertPermission(ctx, 'members.manage');
    return runInWorkspaceContext(ctx, async (db) => {
        await assertFeature(db, ctx, 'COLLABORATORS');
        const member = await MembershipRepository.find(db, ctx.workspaceId, membershipId);
        if (!member) throw new NotFoundError('Member not found.');
        if (!isCollaboratorKind(member.collaboratorKind)) throw new ConflictError('Only a collaborator has chosen books.', { reason: 'NOT_A_COLLABORATOR' });
        const ids = await requireInvitableBooks(db, ctx.workspaceId, bookIds);
        await BookGrantRepository.replace(db, ctx.workspaceId, membershipId, ids);
        await logEvent(ctx, { action: 'COLLABORATOR_BOOKS_CHANGED', entityType: 'WorkspaceMembership', entityId: membershipId, details: { books: ids.length } }, { db });
        return { membershipId, bookIds: ids };
    });
}

export const COLLABORATOR_KIND_LIST: readonly CollaboratorKind[] = COLLABORATOR_KINDS;

/** Refusals at redemption, each a `details.reason` the invitation page words. */
function refuse(reason: string, status: 'NOT_FOUND' | 'FORBIDDEN' | 'CONFLICT' = 'CONFLICT'): never {
    if (status === 'NOT_FOUND') throw new NotFoundError('Invitation not found.', { reason });
    if (status === 'FORBIDDEN') throw new ForbiddenError('This invitation is for another address.', { reason });
    throw new ConflictError('This invitation cannot be accepted.', { reason });
}

/**
 * Redeem an invitation as the signed-in account (`/api/account/invites/redeem`). Answers the workspace's slug; the
 * client then refreshes its session's workspace list (`trigger: 'update'`), which the proxy's pre-filter reads.
 */
export async function redeemInvite(ctx: UserRequestContext, token: string): Promise<{ workspaceSlug: string; bookIds: string[] }> {
    if (typeof token !== 'string' || !TOKEN_SHAPE.test(token)) refuse('INVITE_NOT_FOUND', 'NOT_FOUND');
    const tokenHash = inviteTokenHash(token);
    const found = await runWithoutRls({ reason: 'invite-redemption' }, async (db) => {
        const invite = await InviteRepository.findByTokenHash(db, tokenHash);
        if (!invite) return null;
        const user = await UserRepository.findContact(db, ctx.userId);
        const workspace = await db.workspace.findUnique({ where: { id: invite.workspaceId }, select: { slug: true, deletedAt: true } });
        return { invite, user, workspace };
    });
    if (!found) refuse('INVITE_NOT_FOUND', 'NOT_FOUND');
    const { invite, user, workspace } = found;
    // The account's address must be the invited one AND proved by its sign-in provider. Checked before anything else
    // about the invitation, so another account learns nothing of its state.
    // #79: the account itself is gone (its own deletion request was honoured since this session signed in).
    if (!user) refuse('ACCOUNT_GONE');
    if (user.emailVerified === null || user.email !== invite.email) refuse('INVITE_EMAIL_MISMATCH', 'FORBIDDEN');
    if (!workspace || workspace.deletedAt) refuse('WORKSPACE_GONE');
    if (invite.revokedAt) refuse('INVITE_REVOKED');
    if (invite.acceptedAt) refuse('INVITE_USED');
    if (!isCollaboratorKind(invite.collaboratorKind)) refuse('INVITE_NOT_FOUND', 'NOT_FOUND');
    const kind = invite.collaboratorKind;
    // Issue #111: redemption is the product acting on a verified invitation, not the redeemer acting in the workspace
    // (it is no member until the membership below is written). So its transaction binds NO person and reaches exactly
    // the invitation's books (read to see which are still live, and granted): the database admits a grant written for
    // a person only from such a context or a full member's, never from the collaborator's own. The audit rows still
    // name the redeemer (`scope`).
    const scope = { workspaceId: invite.workspaceId, requestId: ctx.requestId, userId: ctx.userId };
    return runInWorkspaceContext({ workspaceId: invite.workspaceId, requestId: ctx.requestId, bookScope: booksScope(invite.bookIds) }, async (db) => {
        await InviteRepository.lockCollaborators(db, invite.workspaceId);
        await assertFeature(db, scope, 'COLLABORATORS');
        if (await MembershipRepository.findForUser(db, invite.workspaceId, ctx.userId)) refuse('ALREADY_MEMBER');
        const live = invite.bookIds.length === 0 ? [] : (await BookRepository.list(db, invite.workspaceId, invite.bookIds.length, invite.bookIds)).filter((b) => !b.sample).map((b) => b.id);
        if (live.length === 0) refuse('INVITE_BOOKS_GONE');
        if ((await MembershipRepository.countCollaborators(db, invite.workspaceId)) >= COLLABORATORS_MAX) refuse('COLLABORATORS_FULL');
        const now = await InviteRepository.dbNow(db);
        if (invite.expiresAt.getTime() <= now.getTime()) refuse('INVITE_EXPIRED');
        // THE CLAIM: one conditional update; a second redemption racing this one finds nothing open. Its foreign key to
        // the account (and the membership's) waits on the data retention's row lock (#79): when the account's own
        // deletion wins, the write finds it gone and the redemption is refused ACCOUNT_GONE, rolled back whole, so the
        // invitation stays open.
        let membership: { id: string };
        try {
            if ((await InviteRepository.claim(db, invite.workspaceId, invite.id, ctx.userId, now)) === 0) refuse('INVITE_USED');
            membership = await MembershipRepository.create(db, { workspaceId: invite.workspaceId, userId: ctx.userId, role: COLLABORATOR_ROLE[kind], collaboratorKind: kind });
        } catch (err) {
            // A membership made by another path meanwhile (the lock serialises redemptions, not every writer): a 409.
            if (isUniqueViolation(err)) refuse('ALREADY_MEMBER');
            if (isForeignKeyViolation(err)) refuse('ACCOUNT_GONE');
            throw err;
        }
        await BookGrantRepository.replace(db, invite.workspaceId, membership.id, live);
        await notifyInviteAcceptedInTx(db, { workspaceId: invite.workspaceId, membershipId: membership.id, actorId: ctx.userId });
        await logEvent(scope, { action: 'INVITE_ACCEPTED', entityType: 'WorkspaceInvite', entityId: invite.id, details: { membershipId: membership.id, kind, books: live.length } }, { db });
        return { workspaceSlug: workspace.slug, bookIds: live };
    });
}
