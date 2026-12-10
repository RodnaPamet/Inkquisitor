/**
 * The welcome email, email preferences and lifecycle emails (Phase 7.2, D44), against a real PostgreSQL.
 * No test sends mail: every send is a recorder, every queue a recorder.
 *
 *   a new account is sent the welcome email, once, with no link to confirm (its sign-in provider proved the address)
 *   lifecycle emails are opt-in (and need nothing else), are sent at most once a period, re-check at send, and carry
 *   no word an author wrote but the ELEMENT'S NAME in a reminder (owner decision 2026-12-10)
 *   unsubscribe is one signed token, per category, no session
 */
import { prisma } from '@/lib/db';
import type { UserRequestContext } from '@/app-layer/context';
import { getAccountEmailStatus, runAccountEmail } from '@/app-layer/usecases/account-email';
import { getEmailPreferences, setEmailPreference, setPreferenceByToken } from '@/app-layer/usecases/email-preferences';
import { LIFECYCLE_CURSOR, dispatchWorkspace, runLifecycleEmail, runLifecycleEmailDispatch } from '@/app-layer/usecases/lifecycle-email';
import { resolveSocialSignIn } from '@/app-layer/usecases/sign-up';
import { createBook } from '@/app-layer/usecases/books';
import { createSampleBook } from '@/app-layer/usecases/onboarding';
import { sampleBookBundle } from '@/lib/onboarding/sample-book';
import { createElement, updateElement } from '@/app-layer/usecases/bible-elements';
import { signUnsubscribe } from '@/lib/email/unsubscribe-token';
import { REMINDER_ELEMENT_NAME_MAX, REMINDER_IDLE_DAYS } from '@/lib/email/vocabulary';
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

describe('the welcome email', () => {
    it('is queued once for a new account, and carries no link to confirm, no token and no name', async () => {
        const welcomed: string[] = [];
        const email = uniqueEmail('welcome');
        const identity = { provider: 'google' as const, providerAccountId: `g-${email}`, profile: { email, email_verified: true }, name: 'New Author' };
        const created = await resolveSocialSignIn(identity, { welcome: async (userId) => void welcomed.push(userId) });
        expect(created.outcome).toBe('created');
        // The second sign-in is the same account: no second welcome.
        await resolveSocialSignIn(identity, { welcome: async (userId) => void welcomed.push(userId) });
        expect(welcomed).toEqual([created.userId]);

        const mail = recorder();
        expect(await runAccountEmail({ userId: created.userId, kind: 'WELCOME' }, mail)).toBe('SENT');
        expect(mail.sent).toHaveLength(1);
        const msg = mail.sent[0];
        expect(msg.to).toBe(email);
        for (const text of [msg.subject, msg.text, msg.html ?? '']) {
            expect(text).not.toContain('New Author');
            expect(text).not.toMatch(/token|verify|confirm|password/i);
            expect(text).not.toMatch(/[0-9a-f]{32}/);
        }
        // The address is already proved: Settings has nothing to confirm.
        expect(await getAccountEmailStatus(userCtx(created.userId))).toEqual({ email, emailsOn: expect.any(Boolean) });
        expect((await prisma.user.findUniqueOrThrow({ where: { id: created.userId } })).emailVerified).not.toBeNull();
        // No token of any kind was minted for it.
        expect(await prisma.verificationToken.count({ where: { identifier: { contains: created.userId } } })).toBe(0);
    });

    it('answers NO_ACCOUNT for an account that is gone, and a failed send fails the job', async () => {
        const mail = recorder();
        expect(await runAccountEmail({ userId: 'user_that_never_was', kind: 'WELCOME' }, mail)).toBe('NO_ACCOUNT');
        expect(mail.sent).toEqual([]);
        const account = await createAccount();
        await expect(runAccountEmail({ userId: account.userId, kind: 'WELCOME' }, { send: async () => Promise.reject(new Error('smtp down')) })).rejects.toThrow('smtp down');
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

    /** An opted-in author with a book, idle long enough (their membership is backdated). */
    async function idleAuthor(options: { optIn?: boolean; characterName?: string } = {}) {
        const account = await createAccount();
        const ctx = workspaceCtx(account);
        const book = await createBook(ctx, { title: BOOK_TITLE, logline: `${CHARACTER} keeps the light.` });
        const element = await createElement(ctx, book.id, { kind: 'CHARACTER', name: options.characterName ?? CHARACTER, summary: `${CHARACTER} is the keeper.` });
        await runWithoutRls({ reason: 'test' }, async (db) => {
            await db.workspaceMembership.updateMany({ where: { workspaceId: account.workspaceId, userId: account.userId }, data: { createdAt: new Date(Date.now() - (REMINDER_IDLE_DAYS + 1) * DAY) } });
        });
        if (options.optIn !== false) {
            await setEmailPreference(userCtx(account.userId), { category: 'SESSION_REMINDER', subscribed: true });
            await setEmailPreference(userCtx(account.userId), { category: 'WEEKLY_PROGRESS', subscribed: true });
        }
        return { account, ctx, book, element };
    }

    const rowsOf = (workspaceId: string) => prisma.lifecycleEmail.findMany({ where: { workspaceId }, orderBy: { category: 'asc' } });

    it('sends nothing to someone who did not opt in; the opt-in alone is enough', async () => {
        const silent = await idleAuthor({ optIn: false });
        expect(await dispatchWorkspace(silent.account.workspaceId, new Date())).toEqual({ claimed: [], requeued: [] });
        expect(await rowsOf(silent.account.workspaceId)).toEqual([]);
        // Turning one on is all it takes: there is no confirmation step (the sign-in provider proved the address).
        await setEmailPreference(userCtx(silent.account.userId), { category: 'SESSION_REMINDER', subscribed: true });
        expect((await dispatchWorkspace(silent.account.workspaceId, new Date())).claimed).toHaveLength(1);
    });

    it('reminds an idle author once per idle stretch, naming the element to pick up and no other word of the book', async () => {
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
        // Rule 4, as the owner decided it (2026-12-10): counts, days, the templates' own labels AND the element's
        // name. No title, no summary, no logline, no workspace.
        for (const text of [msg.subject, msg.text, msg.html ?? '']) {
            expect(text).not.toContain('Zebraquartz');
            expect(text).not.toContain('keeper');
            expect(text).not.toContain('keeps the light');
            expect(text).not.toContain('Desk ');
            expect(text).not.toContain(account.workspaceSlug);
        }
        expect(msg.subject).not.toContain('Ysolde');
        expect(msg.text).toContain(`${getTemplate('CHARACTER').label} “${CHARACTER}”`);
        expect(msg.html).toContain(`“${CHARACTER}”`);
        expect(msg.text.split(CHARACTER)).toHaveLength(2); // once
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
        // The name is in the email and nowhere else: not the ledger row, not the audit trail.
        expect(JSON.stringify(audit)).not.toContain('Ysolde');
        expect(JSON.stringify(rows)).not.toContain('Ysolde');
    });

    it('the name is read when the email is sent, escaped for HTML, cut to its bound, and never a link', async () => {
        const now = new Date();
        // Renamed between the claim and the send: the email names it as it stands now.
        const renamed = await idleAuthor();
        const first = await dispatchWorkspace(renamed.account.workspaceId, now);
        await updateElement(renamed.ctx, renamed.book.id, renamed.element.id, { name: 'Tam <b>O\'Brine</b> & Sons', baseVersion: renamed.element.versionNumber });
        const mail = recorder();
        expect(await runLifecycleEmail({ workspaceId: renamed.account.workspaceId, emailId: first.claimed[0] }, { ...mail, now })).toBe('SENT');
        expect(mail.sent[0].text).not.toContain('Ysolde');
        expect(mail.sent[0].text).toContain('O\'Brine');
        expect(mail.sent[0].html).not.toMatch(/<b>|<\/b>/);
        expect(mail.sent[0].html).toContain('&amp; Sons');

        // A long name is cut between characters, to the bound.
        const long = await idleAuthor({ characterName: `${'Æthelwynn '.repeat(9)}the Unbounded` });
        const second = await dispatchWorkspace(long.account.workspaceId, now);
        const mail2 = recorder();
        expect(await runLifecycleEmail({ workspaceId: long.account.workspaceId, emailId: second.claimed[0] }, { ...mail2, now })).toBe('SENT');
        const shown = /“([^”]*)”/.exec(mail2.sent[0].text)![1];
        expect([...shown].length).toBeLessThanOrEqual(REMINDER_ELEMENT_NAME_MAX);
        expect(shown.startsWith('Æthelwynn Æthelwynn')).toBe(true);
        expect(mail2.sent[0].text).not.toContain('Unbounded');

        // A name that is an address is not printed at all: the labels alone.
        const link = await idleAuthor({ characterName: 'visit evil.example.com now' });
        const third = await dispatchWorkspace(link.account.workspaceId, now);
        const mail3 = recorder();
        expect(await runLifecycleEmail({ workspaceId: link.account.workspaceId, emailId: third.claimed[0] }, { ...mail3, now })).toBe('SENT');
        expect(mail3.sent[0].text).not.toContain('evil.example');
        expect(mail3.sent[0].html).not.toContain('evil.example');
        expect(mail3.sent[0].text).toContain(getTemplate('CHARACTER').label);
    });

    it('never names the sample book: the reminder is about the author\'s own book, or names no topic', async () => {
        const now = new Date();
        // The sample book is the most recently updated book here, and the author's own book is older.
        const own = await idleAuthor();
        const sample = await createSampleBook(own.ctx);
        expect((await prisma.book.findMany({ where: { workspaceId: own.account.workspaceId }, orderBy: { updatedAt: 'desc' }, select: { id: true } }))[0].id).toBe(sample.bookId);
        const first = await dispatchWorkspace(own.account.workspaceId, now);
        const mail = recorder();
        expect(await runLifecycleEmail({ workspaceId: own.account.workspaceId, emailId: first.claimed[0] }, { ...mail, now })).toBe('SENT');
        expect(mail.sent[0].text).toContain(`“${CHARACTER}”`);
        for (const sampleName of sampleBookBundle().elements.map((e) => e.name).filter((n) => n !== 'Premise')) expect(mail.sent[0].text).not.toContain(sampleName);

        // Only the sample book: there is nothing of the author's to pick up, so no topic is named.
        const only = await createAccount();
        await createSampleBook(workspaceCtx(only));
        await runWithoutRls({ reason: 'test' }, (db) =>
            db.workspaceMembership.updateMany({ where: { workspaceId: only.workspaceId, userId: only.userId }, data: { createdAt: new Date(Date.now() - (REMINDER_IDLE_DAYS + 1) * DAY) } }),
        );
        await setEmailPreference(userCtx(only.userId), { category: 'SESSION_REMINDER', subscribed: true });
        const second = await dispatchWorkspace(only.workspaceId, now);
        const mail2 = recorder();
        expect(await runLifecycleEmail({ workspaceId: only.workspaceId, emailId: second.claimed[0] }, { ...mail2, now })).toBe('SENT');
        for (const e of sampleBookBundle().elements) if (e.name !== 'Premise') expect(mail2.sent[0].text).not.toContain(e.name);
        expect(mail2.sent[0].text).not.toMatch(/“[^”]*”/);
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
