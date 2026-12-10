/**
 * Email verification, password reset, preferences and lifecycle emails (Phase 7.2, D44), against a real PostgreSQL.
 * No test sends mail: every send is a recorder, every queue a recorder.
 *
 *   forgot-password is enumeration-safe; a reset link is single-use, expiring, hashed at rest, held to the password
 *   policy and the breach check, and revokes every session
 *   a verification link counts only for the signed-in account it was sent to, once
 *   lifecycle emails are opt-in, need a verified address, are sent at most once a period, re-check at send, and carry
 *   no word an author wrote
 *   unsubscribe is one signed token, per category, no session
 */
import type { JWT } from 'next-auth/jwt';
import type { Account, User } from 'next-auth';
import { prisma } from '@/lib/db';
import { authOptions } from '@/auth';
import type { UserRequestContext } from '@/app-layer/context';
import {
    completePasswordReset,
    confirmEmailVerification,
    getAccountEmailStatus,
    requestPasswordReset,
    resendVerification,
    runAccountEmail,
} from '@/app-layer/usecases/account-email';
import { getEmailPreferences, setEmailPreference, setPreferenceByToken } from '@/app-layer/usecases/email-preferences';
import { LIFECYCLE_CURSOR, dispatchWorkspace, runLifecycleEmail, runLifecycleEmailDispatch } from '@/app-layer/usecases/lifecycle-email';
import { signUpWithPassword } from '@/app-layer/usecases/sign-up';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { authenticateWithPassword } from '@/lib/auth/credentials';
import { hashToken } from '@/lib/auth/account-tokens';
import { hashPassword } from '@/lib/auth/passwords';
import { SessionRevokedError } from '@/lib/auth/session-revoked';
import { signUnsubscribe } from '@/lib/email/unsubscribe-token';
import { REMINDER_IDLE_DAYS, type AccountEmailKind } from '@/lib/email/vocabulary';
import { ZodError } from 'zod';
import { AppError } from '@/lib/errors/types';
import type { EmailMessage } from '@/lib/mailer';
import { getTemplate } from '@/lib/bible/templates';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { createAccount, uniqueEmail, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());
jest.setTimeout(60_000);

const userCtx = (userId: string): UserRequestContext => ({ requestId: 'test', userId });
const DAY = 24 * 60 * 60 * 1000;
const notBreached = async () => ({ breached: false }) as const;
const OLD_PASSWORD = ['old', 'tide', 'table', 'lamplight'].join('-');
const NEW_PASSWORD = ['new', 'salt', 'clock', 'harbour'].join('-');

async function refusal(p: Promise<unknown>): Promise<{ status: number; details: Record<string, unknown> }> {
    try {
        await p;
    } catch (err) {
        if (err instanceof AppError) return { status: err.status, details: (err.details ?? {}) as Record<string, unknown> };
        throw err;
    }
    throw new Error('expected a refusal');
}

function recorder() {
    const sent: EmailMessage[] = [];
    return { sent, send: async (msg: EmailMessage) => (sent.push(msg), { delivered: true }) };
}

function queueRecorder() {
    const queued: Array<{ userId: string; kind: AccountEmailKind }> = [];
    return { queued, enqueue: async (p: { userId: string; kind: AccountEmailKind }) => void queued.push(p) };
}

/** The token a message's link carries in its fragment. */
function tokenIn(msg: EmailMessage, path: string): string {
    const m = new RegExp(`${path}#token=([0-9a-f]{64})`).exec(msg.text);
    if (!m) throw new Error(`no ${path} link in the message`);
    return m[1];
}

async function passwordAccount() {
    const account = await createAccount({ passwordHash: await hashPassword(OLD_PASSWORD) });
    return account;
}

type JwtCallback = (params: { token: JWT; user?: User; account?: Account | null; trigger?: 'signIn' | 'signUp' | 'update' }) => Promise<JWT>;
const jwt = authOptions.callbacks!.jwt as unknown as JwtCallback;
const signInToken = (a: { userId: string; email: string }) =>
    jwt({
        token: { email: a.email, sub: a.userId },
        user: { id: a.userId, email: a.email },
        account: { provider: 'credentials', type: 'credentials', providerAccountId: a.userId },
        trigger: 'signIn',
    });

describe('password reset', () => {
    it('queues a link only for an account with a password, and says nothing either way', async () => {
        const withPassword = await passwordAccount();
        const google = await createAccount();
        const q = queueRecorder();
        await expect(requestPasswordReset(withPassword.email.toUpperCase(), q)).resolves.toBeUndefined();
        await expect(requestPasswordReset(google.email, q)).resolves.toBeUndefined();
        await expect(requestPasswordReset(uniqueEmail('nobody'), q)).resolves.toBeUndefined();
        await expect(requestPasswordReset('not an address', q)).resolves.toBeUndefined();
        expect(q.queued).toEqual([{ userId: withPassword.userId, kind: 'PASSWORD_RESET' }]);
    });

    it('sends a link whose token is stored only as its hash; the new password signs in and every session is revoked', async () => {
        const account = await passwordAccount();
        const session = await signInToken(account);
        const mail = recorder();
        expect(await runAccountEmail({ userId: account.userId, kind: 'PASSWORD_RESET' }, mail)).toBe('SENT');
        expect(mail.sent).toHaveLength(1);
        expect(mail.sent[0].to).toBe(account.email);
        const token = tokenIn(mail.sent[0], '/reset-password');
        const rows = await prisma.passwordResetToken.findMany({ where: { userId: account.userId } });
        expect(rows).toHaveLength(1);
        expect(rows[0].tokenHash).toBe(hashToken(token));
        expect(rows[0].tokenHash).not.toBe(token);
        expect(rows[0].expiresAt.getTime() - rows[0].createdAt.getTime()).toBe(60 * 60 * 1000);

        // A second request inside the reissue gap sends nothing and leaves the first link working.
        expect(await runAccountEmail({ userId: account.userId, kind: 'PASSWORD_RESET' }, mail)).toBe('NOTHING_TO_SEND');
        expect(mail.sent).toHaveLength(1);

        // The policy and the breach check bind; a refusal spends nothing.
        expect(await refusal(completePasswordReset({ token, password: 'short' }, { breachCheck: notBreached }))).toMatchObject({ status: 400, details: { reason: 'PASSWORD_TOO_SHORT' } });
        expect(await refusal(completePasswordReset({ token, password: NEW_PASSWORD }, { breachCheck: async () => ({ breached: true, occurrences: 9 }) as const }))).toMatchObject({
            details: { reason: 'PASSWORD_BREACHED' },
        });
        expect((await prisma.passwordResetToken.findFirstOrThrow({ where: { userId: account.userId } })).usedAt).toBeNull();

        await completePasswordReset({ token, password: NEW_PASSWORD }, { breachCheck: notBreached });

        expect((await authenticateWithPassword({ email: account.email, password: NEW_PASSWORD })).ok).toBe(true);
        expect((await authenticateWithPassword({ email: account.email, password: OLD_PASSWORD })).ok).toBe(false);
        // The session from before the reset is refused on its next pass.
        await expect(jwt({ token: { ...session } })).rejects.toBeInstanceOf(SessionRevokedError);
        // Holding the link proved the address.
        expect((await prisma.user.findUniqueOrThrow({ where: { id: account.userId } })).emailVerified).not.toBeNull();
        // Single use.
        expect(await refusal(completePasswordReset({ token, password: `${NEW_PASSWORD}-2` }, { breachCheck: notBreached }))).toMatchObject({ status: 400, details: { reason: 'TOKEN_INVALID' } });

        const audit = await prisma.auditLog.findMany({ where: { workspaceId: account.workspaceId, action: { in: ['PASSWORD_RESET_REQUESTED', 'PASSWORD_RESET_COMPLETED'] } } });
        expect(audit.map((a) => a.action).sort()).toEqual(['PASSWORD_RESET_COMPLETED', 'PASSWORD_RESET_REQUESTED']);
        expect(JSON.stringify(audit)).not.toContain(token);
        expect(JSON.stringify(audit)).not.toContain(account.email);
    });

    it('refuses an expired link, a made-up one and a malformed one alike, changing nothing', async () => {
        const account = await passwordAccount();
        const mail = recorder();
        await runAccountEmail({ userId: account.userId, kind: 'PASSWORD_RESET' }, { ...mail, now: new Date(Date.now() - 2 * 60 * 60 * 1000) });
        const expired = tokenIn(mail.sent[0], '/reset-password');
        expect(await refusal(completePasswordReset({ token: expired, password: NEW_PASSWORD }, { breachCheck: notBreached }))).toMatchObject({ details: { reason: 'TOKEN_EXPIRED' } });
        expect(await refusal(completePasswordReset({ token: 'f'.repeat(64), password: NEW_PASSWORD }, { breachCheck: notBreached }))).toMatchObject({ details: { reason: 'TOKEN_INVALID' } });
        expect(await refusal(completePasswordReset({ token: 'nope', password: NEW_PASSWORD }, { breachCheck: notBreached }))).toMatchObject({ details: { reason: 'TOKEN_INVALID' } });
        expect((await authenticateWithPassword({ email: account.email, password: OLD_PASSWORD })).ok).toBe(true);
    });

    it('withdraws a link whose send failed, so the retry sends a fresh one', async () => {
        const account = await passwordAccount();
        const failing = { send: async () => Promise.reject(new Error('smtp down')) };
        await expect(runAccountEmail({ userId: account.userId, kind: 'PASSWORD_RESET' }, failing)).rejects.toThrow('smtp down');
        expect(await prisma.passwordResetToken.count({ where: { userId: account.userId } })).toBe(0);
        const mail = recorder();
        expect(await runAccountEmail({ userId: account.userId, kind: 'PASSWORD_RESET' }, mail)).toBe('SENT');
    });
});

describe('email verification', () => {
    it('sign-up queues the welcome email, which carries the confirmation link', async () => {
        const welcomed: string[] = [];
        const created = await signUpWithPassword(
            { email: uniqueEmail('signup'), password: NEW_PASSWORD, name: 'New Author' },
            { breachCheck: notBreached, welcome: async (userId) => void welcomed.push(userId) },
        );
        expect(welcomed).toEqual([created.userId]);
        const mail = recorder();
        expect(await runAccountEmail({ userId: created.userId, kind: 'WELCOME' }, mail)).toBe('SENT');
        expect(mail.sent[0].text).toMatch(/\/verify-email#token=[0-9a-f]{64}/);
        // The welcome email names nobody and no workspace.
        expect(mail.sent[0].text).not.toContain('New Author');
    });

    it('confirms only the signed-in account the link was sent to, once', async () => {
        const account = await passwordAccount();
        const other = await passwordAccount();
        const mail = recorder();
        expect(await runAccountEmail({ userId: account.userId, kind: 'VERIFY' }, mail)).toBe('SENT');
        const token = tokenIn(mail.sent[0], '/verify-email');
        expect((await prisma.verificationToken.findFirstOrThrow({ where: { identifier: `email-verify:${account.userId}` } })).token).toBe(hashToken(token));
        expect(await getAccountEmailStatus(userCtx(account.userId))).toMatchObject({ email: account.email, verified: false });

        // Opened while signed in to another account: refused, and NOT spent.
        expect(await refusal(confirmEmailVerification(userCtx(other.userId), token))).toMatchObject({ status: 400, details: { reason: 'OTHER_ACCOUNT' } });
        expect((await prisma.user.findUniqueOrThrow({ where: { id: other.userId } })).emailVerified).toBeNull();

        expect(await confirmEmailVerification(userCtx(account.userId), token)).toEqual({ verified: true });
        expect(await getAccountEmailStatus(userCtx(account.userId))).toMatchObject({ verified: true });
        expect(await refusal(confirmEmailVerification(userCtx(account.userId), token))).toMatchObject({ details: { reason: 'INVALID' } });
        expect(await prisma.auditLog.count({ where: { workspaceId: account.workspaceId, action: 'EMAIL_VERIFIED' } })).toBe(1);

        // Nothing more to send to a verified address.
        const q = queueRecorder();
        expect(await resendVerification(userCtx(account.userId), q)).toEqual({ queued: false, verified: true });
        expect(q.queued).toEqual([]);
        expect(await runAccountEmail({ userId: account.userId, kind: 'VERIFY' }, mail)).toBe('NOTHING_TO_SEND');
    });

    it('refuses an expired link and removes it; a resend inside the gap sends one email', async () => {
        const account = await passwordAccount();
        const mail = recorder();
        await runAccountEmail({ userId: account.userId, kind: 'VERIFY' }, { ...mail, now: new Date(Date.now() - 25 * 60 * 60 * 1000) });
        const expired = tokenIn(mail.sent[0], '/verify-email');
        expect(await refusal(confirmEmailVerification(userCtx(account.userId), expired))).toMatchObject({ details: { reason: 'EXPIRED' } });
        expect(await prisma.verificationToken.count({ where: { identifier: `email-verify:${account.userId}` } })).toBe(0);

        const q = queueRecorder();
        expect(await resendVerification(userCtx(account.userId), q)).toEqual({ queued: true, verified: false });
        expect(q.queued).toEqual([{ userId: account.userId, kind: 'VERIFY' }]);
        expect(await runAccountEmail({ userId: account.userId, kind: 'VERIFY' }, mail)).toBe('SENT');
        expect(await runAccountEmail({ userId: account.userId, kind: 'VERIFY' }, mail)).toBe('NOTHING_TO_SEND');
        expect(mail.sent).toHaveLength(2);
    });
});

describe('email preferences and unsubscribe', () => {
    it('is opt-in, changed in Settings and by a signed link, per category', async () => {
        const account = await createAccount();
        const ctx = userCtx(account.userId);
        expect((await getEmailPreferences(ctx)).preferences).toEqual([
            { category: 'SESSION_REMINDER', subscribed: false, isDefault: true },
            { category: 'WEEKLY_PROGRESS', subscribed: false, isDefault: true },
        ]);
        await setEmailPreference(ctx, { category: 'SESSION_REMINDER', subscribed: true });
        await setEmailPreference(ctx, { category: 'WEEKLY_PROGRESS', subscribed: true });

        const token = signUnsubscribe({ userId: account.userId, category: 'SESSION_REMINDER' });
        expect(await setPreferenceByToken(token, false)).toEqual({ category: 'SESSION_REMINDER', subscribed: false });
        expect((await getEmailPreferences(ctx)).preferences).toEqual([
            { category: 'SESSION_REMINDER', subscribed: false, isDefault: false },
            { category: 'WEEKLY_PROGRESS', subscribed: true, isDefault: false },
        ]);
        // The same link undoes it.
        expect(await setPreferenceByToken(token, true)).toEqual({ category: 'SESSION_REMINDER', subscribed: true });

        const audit = await prisma.auditLog.findMany({ where: { workspaceId: account.workspaceId, action: 'EMAIL_PREFERENCE_CHANGED' } });
        expect(audit.map((a) => (a.detailsJson as { via: string }).via).sort()).toEqual(['link', 'link', 'settings', 'settings']);
    });

    it('refuses a forged or malformed token, an unknown category, and writes nothing for an account that is gone', async () => {
        const account = await createAccount();
        const token = signUnsubscribe({ userId: account.userId, category: 'WEEKLY_PROGRESS' });
        for (const bad of [`${token}x`, 'a.b', '', 42, null]) {
            expect(await refusal(setPreferenceByToken(bad, false))).toMatchObject({ status: 400, details: { reason: 'TOKEN_INVALID' } });
        }
        await expect(setEmailPreference(userCtx(account.userId), { category: 'MARKETING', subscribed: true })).rejects.toBeInstanceOf(ZodError);
        const ghost = signUnsubscribe({ userId: 'user_that_never_was', category: 'WEEKLY_PROGRESS' });
        expect(await refusal(setPreferenceByToken(ghost, false))).toMatchObject({ status: 400, details: { reason: 'TOKEN_INVALID' } });
        expect(await prisma.emailPreference.count({ where: { userId: 'user_that_never_was' } })).toBe(0);
    });
});

describe('lifecycle emails', () => {
    const BOOK_TITLE = 'Zebraquartz Harbour';
    const CHARACTER = 'Ysolde Marrowick';

    /** A verified, opted-in author with a book, idle long enough (their membership is backdated). */
    async function idleAuthor(options: { verified?: boolean; optIn?: boolean } = {}) {
        const account = await createAccount();
        const ctx = workspaceCtx(account);
        const book = await createBook(ctx, { title: BOOK_TITLE, logline: `${CHARACTER} keeps the light.` });
        await createElement(ctx, book.id, { kind: 'CHARACTER', name: CHARACTER, summary: `${CHARACTER} is the keeper.` });
        await runWithoutRls({ reason: 'test' }, async (db) => {
            if (options.verified !== false) await db.user.update({ where: { id: account.userId }, data: { emailVerified: new Date() } });
            await db.workspaceMembership.updateMany({ where: { workspaceId: account.workspaceId, userId: account.userId }, data: { createdAt: new Date(Date.now() - (REMINDER_IDLE_DAYS + 1) * DAY) } });
        });
        if (options.optIn !== false) {
            await setEmailPreference(userCtx(account.userId), { category: 'SESSION_REMINDER', subscribed: true });
            await setEmailPreference(userCtx(account.userId), { category: 'WEEKLY_PROGRESS', subscribed: true });
        }
        return { account, ctx, book };
    }

    const rowsOf = (workspaceId: string) => prisma.lifecycleEmail.findMany({ where: { workspaceId }, orderBy: { category: 'asc' } });

    it('sends nothing to someone who did not opt in, or whose address is unverified', async () => {
        const silent = await idleAuthor({ optIn: false });
        expect(await dispatchWorkspace(silent.account.workspaceId, new Date())).toEqual({ claimed: [], requeued: [] });
        const unverified = await idleAuthor({ verified: false });
        expect(await dispatchWorkspace(unverified.account.workspaceId, new Date())).toEqual({ claimed: [], requeued: [] });
        expect(await rowsOf(unverified.account.workspaceId)).toEqual([]);
    });

    it('reminds an idle author once per idle stretch, naming the bible’s labels and no word of the book', async () => {
        const { account } = await idleAuthor();
        const now = new Date();
        const first = await dispatchWorkspace(account.workspaceId, now);
        expect(first.claimed).toHaveLength(1);
        // The same tick again, and the next hour: nothing new.
        expect((await dispatchWorkspace(account.workspaceId, now)).claimed).toEqual([]);
        expect((await dispatchWorkspace(account.workspaceId, new Date(now.getTime() + 60 * 60 * 1000))).claimed).toEqual([]);

        const mail = recorder();
        expect(await runLifecycleEmail({ workspaceId: account.workspaceId, emailId: first.claimed[0] }, { ...mail, now })).toBe('SENT');
        expect(mail.sent).toHaveLength(1);
        const msg = mail.sent[0];
        expect(msg.to).toBe(account.email);
        // Rule 4: counts, days and the templates' own labels. No title, no name, no workspace.
        for (const text of [msg.subject, msg.text, msg.html ?? '']) {
            expect(text).not.toContain('Zebraquartz');
            expect(text).not.toContain('Ysolde');
            expect(text).not.toContain('Marrowick');
            expect(text).not.toContain('Desk ');
            expect(text).not.toContain(account.workspaceSlug);
        }
        expect(msg.text).toContain(getTemplate('CHARACTER').label);
        expect(msg.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
        expect(msg.text).toMatch(/\/unsubscribe#t=/);

        const rows = await rowsOf(account.workspaceId);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ category: 'SESSION_REMINDER', status: 'SENT', reason: null });
        expect(rows[0].periodKey).toMatch(/^idle:\d{4}-\d{2}-\d{2}$/);
        // The job run twice sends once.
        expect(await runLifecycleEmail({ workspaceId: account.workspaceId, emailId: first.claimed[0] }, { ...mail, now })).toBe('ALREADY_SETTLED');
        expect(mail.sent).toHaveLength(1);
        const audit = await prisma.auditLog.findMany({ where: { workspaceId: account.workspaceId, action: 'LIFECYCLE_EMAIL_SENT' } });
        expect(audit).toHaveLength(1);
        expect(JSON.stringify(audit)).not.toContain(account.email);
    });

    it('re-checks at send: an unsubscribe between the claim and the send skips it', async () => {
        const { account } = await idleAuthor();
        const now = new Date();
        const { claimed } = await dispatchWorkspace(account.workspaceId, now);
        await setPreferenceByToken(signUnsubscribe({ userId: account.userId, category: 'SESSION_REMINDER' }), false);
        const mail = recorder();
        expect(await runLifecycleEmail({ workspaceId: account.workspaceId, emailId: claimed[0] }, { ...mail, now })).toBe('UNSUBSCRIBED');
        expect(mail.sent).toEqual([]);
        expect((await rowsOf(account.workspaceId))[0]).toMatchObject({ status: 'SKIPPED', reason: 'UNSUBSCRIBED' });
    });

    it('sends a weekly note of counts for a week with activity, and none for a week without', async () => {
        const { account } = await idleAuthor();
        await setPreferenceByToken(signUnsubscribe({ userId: account.userId, category: 'SESSION_REMINDER' }), false);
        // Next week, last week is this one: the book and the character made above are its activity.
        const nextWeek = new Date(Date.now() + 7 * DAY);
        const { claimed } = await dispatchWorkspace(account.workspaceId, nextWeek);
        expect(claimed).toHaveLength(1);
        const mail = recorder();
        expect(await runLifecycleEmail({ workspaceId: account.workspaceId, emailId: claimed[0] }, { ...mail, now: nextWeek })).toBe('SENT');
        expect(mail.sent[0].text).toMatch(/Bible changes saved: \d+/);
        expect(mail.sent[0].text).not.toContain('Zebraquartz');
        expect(mail.sent[0].text).not.toContain('Ysolde');
        expect((await rowsOf(account.workspaceId))[0].periodKey).toMatch(/^week:\d{4}-W\d{2}$/);

        // Three weeks on, the week before held nothing: no row, no email (rule 6).
        expect((await dispatchWorkspace(account.workspaceId, new Date(Date.now() + 21 * DAY))).claimed).toEqual([]);
    });

    it('records a failed send and never retries it', async () => {
        const { account } = await idleAuthor();
        const now = new Date();
        const { claimed } = await dispatchWorkspace(account.workspaceId, now);
        const failing = { send: async () => Promise.reject(new Error('smtp down')) };
        expect(await runLifecycleEmail({ workspaceId: account.workspaceId, emailId: claimed[0] }, { ...failing, now })).toBe('SEND_FAILED');
        expect((await rowsOf(account.workspaceId))[0]).toMatchObject({ status: 'FAILED', reason: 'SEND_FAILED' });
        const mail = recorder();
        expect(await runLifecycleEmail({ workspaceId: account.workspaceId, emailId: claimed[0] }, { ...mail, now })).toBe('ALREADY_SETTLED');
        expect((await dispatchWorkspace(account.workspaceId, now)).claimed).toEqual([]);
        expect(mail.sent).toEqual([]);
    });

    it('the dispatcher queues ids only, serves each workspace on its own, and moves its cursor', async () => {
        const a = await idleAuthor();
        const b = await idleAuthor();
        const queued: Array<{ workspaceId: string; emailId: string }> = [];
        const only = new Set([a.account.workspaceId, b.account.workspaceId]);
        // The cursor may stand anywhere in a shared database: two ticks reach every workspace at most once each way round.
        let claimed = 0;
        for (let tick = 0; tick < 50 && claimed < 2; tick++) {
            const result = await runLifecycleEmailDispatch({ enqueue: async (p) => void queued.push(p), onlyWorkspaces: only });
            claimed += result.claimed;
            expect(result.failedWorkspaces).toBe(0);
        }
        expect(queued.map((q) => q.workspaceId).sort()).toEqual([a.account.workspaceId, b.account.workspaceId].sort());
        for (const q of queued) expect(Object.keys(q).sort()).toEqual(['emailId', 'workspaceId']);
        expect(await runWithoutRls({ reason: 'test' }, (db) => db.jobCursor.findUnique({ where: { name: LIFECYCLE_CURSOR } }))).not.toBeNull();
    });

    it('leaves a deleted workspace alone', async () => {
        const { account } = await idleAuthor();
        await runWithoutRls({ reason: 'test' }, (db) => db.$executeRaw`UPDATE "Workspace" SET "deletedAt" = now(), "deletedById" = ${account.userId} WHERE "id" = ${account.workspaceId}`);
        const queued: unknown[] = [];
        for (let tick = 0; tick < 50; tick++) {
            await runLifecycleEmailDispatch({ enqueue: async (p) => void queued.push(p), onlyWorkspaces: new Set([account.workspaceId]) });
        }
        expect(queued).toEqual([]);
    });
});
