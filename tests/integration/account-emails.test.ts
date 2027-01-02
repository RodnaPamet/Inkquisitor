/**
 * The welcome email, email preferences and lifecycle emails (Phase 7.2, D44), against a real PostgreSQL.
 * No test sends mail: every send is a recorder, every queue a recorder.
 *
 *   a new account is sent the welcome email, once, with no link to confirm (its sign-in provider proved the address)
 *   lifecycle emails are opt-in (and need nothing else), are sent at most once a period, re-check at send, and carry
 *   no word an author wrote but the ELEMENT'S NAME in a reminder (owner decision 2026-12-10)
 *   unsubscribe is one signed token, per category, no session
 */
import { createPlan } from '@/app-layer/usecases/recombination-plans';
import { prisma } from '@/lib/db';
import type { UserRequestContext } from '@/app-layer/context';
import { getAccountEmailStatus, runAccountEmail } from '@/app-layer/usecases/account-email';
import { getEmailPreferences, setEmailPreference, unsubscribeByToken } from '@/app-layer/usecases/email-preferences';
import { LIFECYCLE_CURSOR, LIFECYCLE_MEMBERS_PER_TICK, LIFECYCLE_WEEK_SETTLE_MS, dispatchWorkspace, runLifecycleEmail, runLifecycleEmailDispatch } from '@/app-layer/usecases/lifecycle-email';
import { LifecycleEmailRepository } from '@/app-layer/repositories/lifecycle-email.repository';
import { lifecycleMembersCursorName } from '@/app-layer/repositories/job-cursor.repository';
import { resolveSocialSignIn } from '@/app-layer/usecases/sign-up';
import { createBook } from '@/app-layer/usecases/books';
import { createSampleBook } from '@/app-layer/usecases/onboarding';
import { sampleBookBundle } from '@/lib/onboarding/sample-book';
import { createElement, updateElement } from '@/app-layer/usecases/bible-elements';
import { signUnsubscribe } from '@/lib/email/unsubscribe-token';
import { REMINDER_ELEMENT_NAME_MAX, REMINDER_IDLE_DAYS, lastFullWeek } from '@/lib/email/vocabulary';
import { ZodError } from 'zod';
import { NextRequest } from 'next/server';
import { GET as unsubscribeGet, POST as unsubscribePost } from '@/app/api/email/unsubscribe/route';
import { AppError } from '@/lib/errors/types';
import type { EmailMessage } from '@/lib/mailer';
import { getTemplate } from '@/lib/bible/templates';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { addRelation } from '@/app-layer/usecases/bible-relations';
import { saveMaterialAnswers } from '@/app-layer/usecases/materials';
import { createChapter, createScene } from '@/app-layer/usecases/manuscript';
import { saveSceneText } from '@/app-layer/usecases/manuscript-scenes';
import { createInvite, listCollaborators, redeemInvite, setCollaboratorBooks } from '@/app-layer/usecases/invites';
import { memberContext } from '@/app-layer/member-context';
import { answerQuestion } from '@/app-layer/usecases/interview-answers';
import { idlePeriodKey } from '@/lib/email/vocabulary';
import { seedInterview } from '../helpers/interview';
import { TEST_BILLING_ENV } from '../helpers/fake-stripe';
import { addMember, createAccount, createBareUser, uniqueEmail, workspaceCtx } from '../helpers/workspaces';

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

/** What the audit trail says about one lifecycle email, oldest first. */
async function trailOf(workspaceId: string, emailId: string): Promise<Array<{ action: string; details: Record<string, unknown> }>> {
    const rows = await prisma.auditLog.findMany({ where: { workspaceId, entityType: 'LifecycleEmail', entityId: emailId }, orderBy: { createdAt: 'asc' }, select: { action: true, detailsJson: true } });
    return rows.map((r) => ({ action: r.action, details: r.detailsJson as Record<string, unknown> }));
}

/** SaaS billing for the body of `fn` alone (the rest of this file runs self-hosted, where every workspace is on the top plan). */
const SAAS_KEYS = Object.keys(TEST_BILLING_ENV).filter((k) => k !== 'NODE_ENV') as Array<Exclude<keyof typeof TEST_BILLING_ENV, 'NODE_ENV'>>;
async function inSaasMode(fn: () => Promise<void>): Promise<void> {
    for (const k of SAAS_KEYS) process.env[k] = TEST_BILLING_ENV[k];
    try {
        await fn();
    } finally {
        for (const k of SAAS_KEYS) delete process.env[k];
    }
}
const setPlan = (workspaceId: string, plan: 'FREE' | 'AUTHOR' | 'PRO') =>
    runWithoutRls({ reason: 'test' }, (db) => db.billingAccount.upsert({ where: { workspaceId }, create: { workspaceId, plan, status: plan === 'FREE' ? 'NONE' : 'ACTIVE' }, update: { plan } }));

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
        // No token of any kind was minted for it (the retired table stays empty until it is dropped, #106 item 7).
        expect(await prisma.$queryRaw<Array<{ n: bigint }>>`SELECT count(*) AS n FROM "VerificationToken"`).toEqual([{ n: BigInt(0) }]);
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
        expect(await unsubscribeByToken(token)).toEqual({ category: 'SESSION_REMINDER', subscribed: false });
        expect((await getEmailPreferences(ctx)).preferences).toEqual([
            { category: 'SESSION_REMINDER', subscribed: false, isDefault: false },
            { category: 'WEEKLY_PROGRESS', subscribed: true, isDefault: false },
        ]);
        // A second click changes nothing and answers the same; the link never turns the email back on (#106 item 3).
        expect(await unsubscribeByToken(token)).toEqual({ category: 'SESSION_REMINDER', subscribed: false });
        const res = await unsubscribePost(
            new NextRequest('https://app.example/api/email/unsubscribe', { method: 'POST', body: JSON.stringify({ token, subscribed: true }), headers: { 'content-type': 'application/json' } }),
            { params: Promise.resolve({}) },
        );
        expect(res.status).toBe(400);
        expect((await getEmailPreferences(ctx)).preferences[0]).toEqual({ category: 'SESSION_REMINDER', subscribed: false, isDefault: false });

        const audit = await prisma.auditLog.findMany({ where: { workspaceId: account.workspaceId, action: 'EMAIL_PREFERENCE_CHANGED' } });
        expect(audit.map((a) => (a.detailsJson as { via: string }).via).sort()).toEqual(['link', 'settings', 'settings']);
    });

    it('takes the one-click POST from another site, the route’s exemption from the cross-origin check (audit A-123, fs review tests-4)', async () => {
        const account = await createAccount();
        const ctx = userCtx(account.userId);
        await setEmailPreference(ctx, { category: 'WEEKLY_PROGRESS', subscribed: true });
        const token = signUnsubscribe({ userId: account.userId, category: 'WEEKLY_PROGRESS' });
        // a webmail page in a browser posts RFC 8058's one-click from its own origin
        const res = await unsubscribePost(
            new NextRequest(`https://app.example/api/email/unsubscribe?t=${encodeURIComponent(token)}`, {
                method: 'POST',
                body: 'List-Unsubscribe=One-Click',
                headers: { 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': 'cross-site', origin: 'https://webmail.example' },
            }),
            { params: Promise.resolve({}) },
        );
        expect([res.status, await res.json()]).toEqual([200, { category: 'WEEKLY_PROGRESS', subscribed: false }]);
        expect((await getEmailPreferences(ctx)).preferences[1]).toEqual({ category: 'WEEKLY_PROGRESS', subscribed: false, isDefault: false });
    });

    it('refuses a forged or malformed token, an unknown category, and writes nothing for an account that is gone', async () => {
        const account = await createAccount();
        const token = signUnsubscribe({ userId: account.userId, category: 'WEEKLY_PROGRESS' });
        for (const bad of [`${token}x`, 'a.b', '', 42, null]) {
            expect(await refusal(unsubscribeByToken(bad))).toMatchObject({ status: 400, details: { reason: 'TOKEN_INVALID' } });
        }
        await expect(setEmailPreference(userCtx(account.userId), { category: 'MARKETING', subscribed: true })).rejects.toBeInstanceOf(ZodError);
        const ghost = signUnsubscribe({ userId: 'user_that_never_was', category: 'WEEKLY_PROGRESS' });
        expect(await refusal(unsubscribeByToken(ghost))).toMatchObject({ status: 400, details: { reason: 'TOKEN_INVALID' } });
        expect(await prisma.emailPreference.count({ where: { userId: 'user_that_never_was' } })).toBe(0);
        // A genuine link past its year is refused by name and changes nothing.
        const old = signUnsubscribe({ userId: account.userId, category: 'WEEKLY_PROGRESS' }, new Date(Date.now() - 366 * 24 * 60 * 60 * 1000));
        expect(await refusal(unsubscribeByToken(old))).toMatchObject({ status: 400, details: { reason: 'TOKEN_EXPIRED' } });
        expect(await prisma.emailPreference.count({ where: { userId: account.userId } })).toBe(0);
    });
});

describe('the one-click unsubscribe address opened in a browser (GET)', () => {
    it('changes nothing and sends the browser to the unsubscribe page, the token in the fragment', async () => {
        const account = await createAccount();
        await setEmailPreference(userCtx(account.userId), { category: 'WEEKLY_PROGRESS', subscribed: true });
        const token = signUnsubscribe({ userId: account.userId, category: 'WEEKLY_PROGRESS' });
        const res = await unsubscribeGet(new NextRequest(`https://attacker.example/api/email/unsubscribe?t=${encodeURIComponent(token)}`), { params: Promise.resolve({}) });
        expect(res.status).toBe(303);
        const location = new URL(res.headers.get('location')!);
        // The deployment's own address, never the request's host; the token after the `#`, in no query string.
        expect(location.host).not.toBe('attacker.example');
        expect(location.pathname).toBe('/unsubscribe');
        expect(location.search).toBe('');
        expect(decodeURIComponent(location.hash)).toBe(`#t=${token}`);
        expect(res.headers.get('cache-control')).toBe('no-store');
        // A GET (a link scanner, a prefetch) unsubscribed nobody.
        expect((await getEmailPreferences(userCtx(account.userId))).preferences.find((p) => p.category === 'WEEKLY_PROGRESS')).toMatchObject({ subscribed: true });
        // No token, or an oversized one: the page, with nothing after it.
        for (const url of ['https://x.example/api/email/unsubscribe', `https://x.example/api/email/unsubscribe?t=${'a'.repeat(700)}`]) {
            const bare = await unsubscribeGet(new NextRequest(url), { params: Promise.resolve({}) });
            expect([bare.status, new URL(bare.headers.get('location')!).hash]).toEqual([303, '']);
        }
    });
});

describe('lifecycle emails', () => {
    const BOOK_TITLE = 'Zebraquartz Harbour';
    const CHARACTER = 'Ysolde Marrowick';

    /**
     * The moment an `idleAuthor` is idle at. Any save resets the idle clock (owner decision 2026-12-10), and the book
     * and the character made below are saves made now (a bible version is append-only: it cannot be backdated), so
     * the tests look from `REMINDER_IDLE_DAYS` + 1 days on.
     */
    const later = () => new Date(Date.now() + (REMINDER_IDLE_DAYS + 1) * DAY);

    /** An opted-in author with a book, idle long enough when seen from `later()`. */
    async function idleAuthor(options: { optIn?: boolean; weekly?: boolean; characterName?: string } = {}) {
        const account = await createAccount();
        const ctx = workspaceCtx(account);
        const book = await createBook(ctx, { title: BOOK_TITLE, logline: `${CHARACTER} keeps the light.` });
        const element = await createElement(ctx, book.id, { kind: 'CHARACTER', name: options.characterName ?? CHARACTER, summary: `${CHARACTER} is the keeper.` });
        await runWithoutRls({ reason: 'test' }, async (db) => {
            await db.workspaceMembership.updateMany({ where: { workspaceId: account.workspaceId, userId: account.userId }, data: { createdAt: new Date(Date.now() - (REMINDER_IDLE_DAYS + 1) * DAY) } });
        });
        if (options.optIn !== false) {
            await setEmailPreference(userCtx(account.userId), { category: 'SESSION_REMINDER', subscribed: true });
            // The weekly note only where a test is about it: seen from some days on, last week may hold today's saves.
            if (options.weekly) await setEmailPreference(userCtx(account.userId), { category: 'WEEKLY_PROGRESS', subscribed: true });
        }
        return { account, ctx, book, element };
    }

    const rowsOf = (workspaceId: string) => prisma.lifecycleEmail.findMany({ where: { workspaceId }, orderBy: { category: 'asc' } });

    it('sends nothing to someone who did not opt in; the opt-in alone is enough', async () => {
        const silent = await idleAuthor({ optIn: false });
        expect(await dispatchWorkspace(silent.account.workspaceId, later())).toEqual({ claimed: [], requeued: [], membersContinued: false });
        expect(await rowsOf(silent.account.workspaceId)).toEqual([]);
        // Turning one on is all it takes: there is no confirmation step (the sign-in provider proved the address).
        await setEmailPreference(userCtx(silent.account.userId), { category: 'SESSION_REMINDER', subscribed: true });
        expect((await dispatchWorkspace(silent.account.workspaceId, later())).claimed).toHaveLength(1);
    });

    it('reminds an idle author once per idle stretch, naming the element to pick up and no other word of the book', async () => {
        const { account } = await idleAuthor();
        const now = later();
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
        // The days are counted from their last save of any kind, and the email says so (never "answered a question":
        // this author has answered none).
        expect(msg.text).toContain('since you last saved anything');
        expect(msg.text).not.toMatch(/answered a question/);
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
        // The trail: the send started, then the provider took it — once each, the second run adding nothing.
        expect((await trailOf(account.workspaceId, first.claimed[0])).map((a) => a.action)).toEqual(['LIFECYCLE_EMAIL_SEND_STARTED', 'LIFECYCLE_EMAIL_SENT']);
        expect(JSON.stringify(audit)).not.toContain(account.email);
        // The name is in the email and nowhere else: not the ledger row, not the audit trail.
        expect(JSON.stringify(audit)).not.toContain('Ysolde');
        expect(JSON.stringify(rows)).not.toContain('Ysolde');
    });

    it('the name is read when the email is sent, escaped for HTML, cut to its bound, and never a link', async () => {
        const now = later();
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
        const now = later();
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
        // Seen from TODAY: the sample book was added a moment ago, and its versions are the product's, not a save of
        // theirs, so the clock still runs from the day they joined.
        const today = new Date();
        const second = await dispatchWorkspace(only.workspaceId, today);
        expect(second.claimed).toHaveLength(1);
        const mail2 = recorder();
        expect(await runLifecycleEmail({ workspaceId: only.workspaceId, emailId: second.claimed[0] }, { ...mail2, now: today })).toBe('SENT');
        // Someone who has saved nothing is never told about a "last time".
        expect(mail2.sent[0].text).toContain('You joined Inkquisitor');
        expect(mail2.sent[0].text).not.toMatch(/since you last/);
        for (const e of sampleBookBundle().elements) if (e.name !== 'Premise') expect(mail2.sent[0].text).not.toContain(e.name);
        expect(mail2.sent[0].text).not.toMatch(/“[^”]*”/);
    });

    it('re-checks at send: an unsubscribe between the claim and the send skips it', async () => {
        const { account } = await idleAuthor();
        const now = later();
        const { claimed } = await dispatchWorkspace(account.workspaceId, now);
        await unsubscribeByToken(signUnsubscribe({ userId: account.userId, category: 'SESSION_REMINDER' }));
        const mail = recorder();
        expect(await runLifecycleEmail({ workspaceId: account.workspaceId, emailId: claimed[0] }, { ...mail, now })).toBe('UNSUBSCRIBED');
        expect(mail.sent).toEqual([]);
        expect((await rowsOf(account.workspaceId))[0]).toMatchObject({ status: 'SKIPPED', reason: 'UNSUBSCRIBED' });
    });

    it('a collaborator\'s reminder and weekly note read only the books granted to them (D46 answer 10)', async () => {
        const owner = workspaceCtx(await createAccount());
        const granted = await createBook(owner, { title: 'Granted Book' });
        const hidden = await createBook(owner, { title: 'Hidden Book' });
        const email = uniqueEmail('collab-mail');
        const collab = await createAccount({ email });
        const { link } = await createInvite(owner, { email, kind: 'CO_AUTHOR', bookIds: [granted.id, hidden.id] }, { send: async () => ({ delivered: true }) });
        await redeemInvite(userCtx(collab.userId), link.split('#t=')[1]);
        const membership = await prisma.workspaceMembership.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, userId: collab.userId }, select: { id: true, role: true, collaboratorKind: true, bookGrants: { select: { bookId: true } } } });
        const ctx = memberContext({ requestId: 'test', userId: collab.userId, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, membership);
        // One save in each book; the HIDDEN book is the one most recently worked on, with a distinctive name to name.
        await createElement(ctx, granted.id, { kind: 'CHARACTER', name: 'Gwenllian Granted' });
        await createElement(ctx, hidden.id, { kind: 'CHARACTER', name: 'Fennimore Forbidden' });
        await setCollaboratorBooks(owner, (await listCollaborators(owner)).find((c) => c.userId === collab.userId)!.membershipId, [granted.id]);
        await runWithoutRls({ reason: 'test' }, (db) => db.workspaceMembership.updateMany({ where: { workspaceId: owner.workspaceId, userId: collab.userId }, data: { createdAt: new Date(Date.now() - (REMINDER_IDLE_DAYS + 1) * DAY) } }));
        await setEmailPreference(userCtx(collab.userId), { category: 'SESSION_REMINDER', subscribed: true });
        await setEmailPreference(userCtx(collab.userId), { category: 'WEEKLY_PROGRESS', subscribed: true });

        const mail = recorder();
        const reminderAt = later();
        for (const emailId of (await dispatchWorkspace(owner.workspaceId, reminderAt)).claimed) await runLifecycleEmail({ workspaceId: owner.workspaceId, emailId }, { ...mail, now: reminderAt });
        const reminder = mail.sent.find((m) => m.to === email && /since you last saved/.test(m.text));
        expect(reminder).toBeDefined();
        expect(reminder!.text).toContain('Gwenllian Granted');
        const nextWeek = new Date(Date.now() + 7 * DAY);
        for (const emailId of (await dispatchWorkspace(owner.workspaceId, nextWeek)).claimed) await runLifecycleEmail({ workspaceId: owner.workspaceId, emailId }, { ...mail, now: nextWeek });
        const weekly = mail.sent.find((m) => m.to === email && /Bible changes saved/.test(m.text));
        expect(weekly).toBeDefined();
        // Two saves were made; only the granted book's is counted.
        expect(weekly!.text).toMatch(/Bible changes saved: 1\b/);
        for (const m of mail.sent) for (const part of [m.subject, m.text, m.html ?? '']) expect(part).not.toContain('Fennimore');
    });

    it('a collaborator past a downgrade is read as and sent nothing: a row claimed before it is skipped, and none is claimed after (D46)', async () => {
        const owner = workspaceCtx(await createAccount());
        const granted = await createBook(owner, { title: 'Granted Book' });
        await createElement(owner, granted.id, { kind: 'CHARACTER', name: 'Verity Ashcombe' });
        const email = uniqueEmail('collab-downgraded');
        const collab = await createAccount({ email });
        const { link } = await createInvite(owner, { email, kind: 'BETA_READER', bookIds: [granted.id] }, { send: async () => ({ delivered: true }) });
        await redeemInvite(userCtx(collab.userId), link.split('#t=')[1]);
        await runWithoutRls({ reason: 'test' }, (db) => db.workspaceMembership.updateMany({ where: { workspaceId: owner.workspaceId, userId: collab.userId }, data: { createdAt: new Date(Date.now() - (REMINDER_IDLE_DAYS + 1) * DAY) } }));
        await setEmailPreference(userCtx(collab.userId), { category: 'SESSION_REMINDER', subscribed: true });
        const now = later();
        // Claimed while the workspace still admits collaborators (self-hosted: the top plan).
        const before = await dispatchWorkspace(owner.workspaceId, now);
        expect(before.claimed).toHaveLength(1);

        await inSaasMode(async () => {
            // The owner downgrades to a plan without collaborators: the grants are kept, every request of theirs refused.
            await setPlan(owner.workspaceId, 'AUTHOR');
            const mail = recorder();
            expect(await runLifecycleEmail({ workspaceId: owner.workspaceId, emailId: before.claimed[0] }, { ...mail, now })).toBe('NOT_A_MEMBER');
            expect(mail.sent).toEqual([]);
            expect(await rowsOf(owner.workspaceId)).toMatchObject([{ userId: collab.userId, status: 'SKIPPED', reason: 'NOT_A_MEMBER' }]);
            expect(await trailOf(owner.workspaceId, before.claimed[0])).toEqual([]);

            // While the plan holds no collaborators, the dispatcher claims nothing for them.
            await prisma.lifecycleEmail.deleteMany({ where: { workspaceId: owner.workspaceId } });
            expect((await dispatchWorkspace(owner.workspaceId, now)).claimed).toEqual([]);
            expect(await rowsOf(owner.workspaceId)).toEqual([]);

            // On a plan with collaborators again, they are reminded, of the book granted to them.
            await setPlan(owner.workspaceId, 'PRO');
            const after = await dispatchWorkspace(owner.workspaceId, now);
            expect(after.claimed).toHaveLength(1);
            expect(await runLifecycleEmail({ workspaceId: owner.workspaceId, emailId: after.claimed[0] }, { ...mail, now })).toBe('SENT');
            expect(mail.sent.map((m) => m.to)).toEqual([email]);
        });
    });

    it('dates an idle stretch at the send as the claim did, counting a collaborator\'s saves in a book no longer granted', async () => {
        const owner = workspaceCtx(await createAccount());
        const kept = await createBook(owner, { title: 'Kept Book' });
        const removed = await createBook(owner, { title: 'Removed Book' });
        const email = uniqueEmail('collab-clock');
        const collab = await createAccount({ email });
        const { link } = await createInvite(owner, { email, kind: 'CO_AUTHOR', bookIds: [kept.id, removed.id] }, { send: async () => ({ delivered: true }) });
        await redeemInvite(userCtx(collab.userId), link.split('#t=')[1]);
        const membership = await prisma.workspaceMembership.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, userId: collab.userId }, select: { id: true, role: true, collaboratorKind: true, bookGrants: { select: { bookId: true } } } });
        const ctx = memberContext({ requestId: 'test', userId: collab.userId, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, membership);
        await createElement(ctx, kept.id, { kind: 'CHARACTER', name: 'Bronwen Kept' });
        await createElement(ctx, removed.id, { kind: 'CHARACTER', name: 'Aldous Removed' });
        // The kept book's save six days ago, the removed book's (their newest) five: a day apart, so the two dates differ.
        // A version is append-only: moved as the superuser with the triggers off.
        const at = (days: number) => new Date(Date.now() - days * DAY);
        await prisma.$transaction(async (tx) => {
            await tx.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`);
            await tx.bibleEntryVersion.updateMany({ where: { workspaceId: owner.workspaceId, authorId: collab.userId, bookId: kept.id }, data: { createdAt: at(6) } });
            await tx.bibleEntryVersion.updateMany({ where: { workspaceId: owner.workspaceId, authorId: collab.userId, bookId: removed.id }, data: { createdAt: at(5) } });
        });
        await setCollaboratorBooks(owner, membership.id, [kept.id]);
        await setEmailPreference(userCtx(collab.userId), { category: 'SESSION_REMINDER', subscribed: true });

        const now = new Date();
        const { claimed } = await dispatchWorkspace(owner.workspaceId, now);
        expect(claimed).toHaveLength(1);
        const newest = await prisma.bibleEntryVersion.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, authorId: collab.userId, bookId: removed.id }, select: { createdAt: true } });
        expect((await rowsOf(owner.workspaceId))[0].periodKey).toBe(idlePeriodKey(newest.createdAt));
        const mail = recorder();
        // The send dates the stretch by the same saves, so the reminder is sent, not skipped as active again.
        expect(await runLifecycleEmail({ workspaceId: owner.workspaceId, emailId: claimed[0] }, { ...mail, now })).toBe('SENT');
        expect(mail.sent).toHaveLength(1);
        expect(mail.sent[0].text).toContain('5 days since you last saved anything');
        // What it names still comes only from the book granted to them.
        expect(mail.sent[0].text).toContain('Bronwen Kept');
        for (const part of [mail.sent[0].subject, mail.sent[0].text, mail.sent[0].html ?? '']) expect(part).not.toContain('Aldous');
    });

    it('the weekly note counts the questions answered, not the revisions of one answer', async () => {
        const { account, ctx, book, element } = await idleAuthor({ weekly: true });
        await unsubscribeByToken(signUnsubscribe({ userId: account.userId, category: 'SESSION_REMINDER' }));
        // One question answered, then answered again twice while its round is open: three ANSWERED revisions of it.
        const { sessionId, questionId } = await seedInterview(ctx, book.id, element.id, 'weekly');
        await answerQuestion(ctx, book.id, sessionId, questionId, { text: 'Second thoughts' });
        await answerQuestion(ctx, book.id, sessionId, questionId, { text: 'Third thoughts' });
        expect(await prisma.answer.count({ where: { questionId, status: 'ANSWERED' } })).toBe(3);

        const nextWeek = new Date(Date.now() + 7 * DAY);
        const { claimed } = await dispatchWorkspace(account.workspaceId, nextWeek);
        expect(claimed).toHaveLength(1);
        const mail = recorder();
        expect(await runLifecycleEmail({ workspaceId: account.workspaceId, emailId: claimed[0] }, { ...mail, now: nextWeek })).toBe('SENT');
        expect(mail.sent[0].text).toMatch(/Questions answered: 1\b/);

        // A collaborator's count reads only its granted books: the same window, through a book scope.
        const week = lastFullWeek(nextWeek);
        const count = (scope: string[] | null) => runWithoutRls({ reason: 'test' }, (db) => LifecycleEmailRepository.questionsAnswered(db, account.workspaceId, account.userId, week.from, week.to, scope));
        expect(await count(null)).toBe(1);
        expect(await count([book.id])).toBe(1);
        expect(await count([])).toBe(0);
        expect(await count(['another-book'])).toBe(0);
    });

    it('sends a weekly note of counts for a week with activity, and none for a week without', async () => {
        const { account } = await idleAuthor({ weekly: true });
        await unsubscribeByToken(signUnsubscribe({ userId: account.userId, category: 'SESSION_REMINDER' }));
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

    it('checks the ledger first: a member\'s week is counted once, and a week with nothing to report is recorded so (issue #106 item 1)', async () => {
        const { account } = await idleAuthor({ weekly: true });
        await unsubscribeByToken(signUnsubscribe({ userId: account.userId, category: 'SESSION_REMINDER' }));
        // Two weeks on, last week held nothing of theirs (everything above was saved this week). Seen an hour past its
        // end, the week can no longer change.
        const week = lastFullWeek(new Date(Date.now() + 14 * DAY));
        const at = (offsetMs: number) => new Date(week.to.getTime() + offsetMs);
        const progress = jest.spyOn(LifecycleEmailRepository, 'progress');
        try {
            // Within the settle margin it is counted, and NOT recorded: a save begun before the week ended may still land in it.
            expect((await dispatchWorkspace(account.workspaceId, at(LIFECYCLE_WEEK_SETTLE_MS - 60_000))).claimed).toEqual([]);
            expect(progress).toHaveBeenCalledTimes(1);
            expect(await rowsOf(account.workspaceId)).toEqual([]);

            // Past it: counted once more, found empty, recorded as such — settled, never queued, never sent.
            expect((await dispatchWorkspace(account.workspaceId, at(60 * 60 * 1000))).claimed).toEqual([]);
            expect(progress).toHaveBeenCalledTimes(2);
            expect(await rowsOf(account.workspaceId)).toMatchObject([{ category: 'WEEKLY_PROGRESS', periodKey: week.periodKey, status: 'SKIPPED', reason: 'NO_ACTIVITY' }]);

            // Every later tick of the week finds the period in the ledger and counts nothing.
            for (const hours of [2, 3, 30, 160]) expect((await dispatchWorkspace(account.workspaceId, at(hours * 60 * 60 * 1000))).claimed).toEqual([]);
            expect(progress).toHaveBeenCalledTimes(2);
            expect(await rowsOf(account.workspaceId)).toHaveLength(1);
        } finally {
            progress.mockRestore();
        }

        // A week WITH something to report is claimed once and not counted again either (the ledger first).
        const busy = await idleAuthor({ weekly: true });
        await unsubscribeByToken(signUnsubscribe({ userId: busy.account.userId, category: 'SESSION_REMINDER' }));
        const busyWeek = lastFullWeek(new Date(Date.now() + 7 * DAY));
        const counted = jest.spyOn(LifecycleEmailRepository, 'progress');
        try {
            expect((await dispatchWorkspace(busy.account.workspaceId, new Date(busyWeek.to.getTime() + 60 * 60 * 1000))).claimed).toHaveLength(1);
            expect((await dispatchWorkspace(busy.account.workspaceId, new Date(busyWeek.to.getTime() + 2 * 60 * 60 * 1000))).claimed).toEqual([]);
            expect(counted).toHaveBeenCalledTimes(1);
        } finally {
            counted.mockRestore();
        }
    });

    it('pages through every member, a bounded page a tick, and says when it cut (issue #106 item 2)', async () => {
        const owner = await createAccount();
        const extra = 3;
        const joined = new Date(Date.now() - (REMINDER_IDLE_DAYS + 1) * DAY);
        const memberIds: string[] = [];
        for (let i = 0; i < LIFECYCLE_MEMBERS_PER_TICK + extra; i++) {
            const user = await createBareUser(uniqueEmail(`page-${i}`));
            await addMember(owner.workspaceId, user.id, 'READER');
            await setEmailPreference(userCtx(user.id), { category: 'SESSION_REMINDER', subscribed: true });
            memberIds.push(user.id);
        }
        await runWithoutRls({ reason: 'test' }, (db) => db.workspaceMembership.updateMany({ where: { workspaceId: owner.workspaceId }, data: { createdAt: joined } }));
        const cursorOf = () => runWithoutRls({ reason: 'test' }, (db) => db.jobCursor.findUnique({ where: { name: lifecycleMembersCursorName(owner.workspaceId) } }));
        const remindedUsers = async () => (await rowsOf(owner.workspaceId)).filter((r) => r.category === 'SESSION_REMINDER').map((r) => r.userId).sort();
        const now = new Date();

        // The first tick takes a page (the owner's membership, the oldest id, is in it and receives nothing) and says it
        // cut: the rest are its cursor's.
        const first = await dispatchWorkspace(owner.workspaceId, now);
        expect(first.membersContinued).toBe(true);
        expect(first.claimed).toHaveLength(LIFECYCLE_MEMBERS_PER_TICK - 1);
        expect(await cursorOf()).not.toBeNull();

        // The next tick serves the members past the cursor — nobody beyond the first page is skipped — and wraps.
        const second = await dispatchWorkspace(owner.workspaceId, now);
        expect(second.membersContinued).toBe(false);
        expect(second.claimed).toHaveLength(extra + 1);
        expect(await remindedUsers()).toEqual([...memberIds].sort());
        expect(await cursorOf()).toBeNull();

        // Wrapped to the start: the first page again, its reminders already in the ledger.
        const third = await dispatchWorkspace(owner.workspaceId, now);
        expect(third).toMatchObject({ claimed: [], membersContinued: true });

        // The dispatcher counts the workspace it cut: never silent. Its own cursor may stand anywhere among however many
        // workspaces the database holds, so each tick starts right before this one: the workspace whose id comes just
        // before it is the last one "reached" (none before it is the start), and the tick's first is ours.
        const before = await runWithoutRls({ reason: 'test' }, (db) => db.workspace.findFirst({ where: { id: { lt: owner.workspaceId } }, orderBy: { id: 'desc' }, select: { id: true } }));
        const tick = async () => {
            await runWithoutRls({ reason: 'test' }, (db) => db.jobCursor.upsert({ where: { name: LIFECYCLE_CURSOR }, create: { name: LIFECYCLE_CURSOR, cursor: before?.id ?? '' }, update: { cursor: before?.id ?? '' } }));
            const queued: unknown[] = [];
            const { workspaces, failedWorkspaces, membersContinued, claimed } = await runLifecycleEmailDispatch({ enqueue: async (p) => void queued.push(p), onlyWorkspaces: new Set([owner.workspaceId]), now });
            return { workspaces, failedWorkspaces, membersContinued, claimed, queued: queued.length };
        };
        // The third tick above left the members' cursor after the first page: this one serves the rest, and cuts nothing.
        expect(await tick()).toEqual({ workspaces: 1, failedWorkspaces: 0, membersContinued: 0, claimed: 0, queued: 0 });
        // And this one the first page again, which it cut: counted, once.
        expect(await tick()).toEqual({ workspaces: 1, failedWorkspaces: 0, membersContinued: 1, claimed: 0, queued: 0 });
    });

    it('records a failed send and never retries it', async () => {
        const { account } = await idleAuthor();
        const now = later();
        const { claimed } = await dispatchWorkspace(account.workspaceId, now);
        const failing = { send: async () => Promise.reject(new Error('smtp down')) };
        expect(await runLifecycleEmail({ workspaceId: account.workspaceId, emailId: claimed[0] }, { ...failing, now })).toBe('SEND_FAILED');
        expect((await rowsOf(account.workspaceId))[0]).toMatchObject({ status: 'FAILED', reason: 'SEND_FAILED' });
        const mail = recorder();
        expect(await runLifecycleEmail({ workspaceId: account.workspaceId, emailId: claimed[0] }, { ...mail, now })).toBe('ALREADY_SETTLED');
        expect((await dispatchWorkspace(account.workspaceId, now)).claimed).toEqual([]);
        expect(mail.sent).toEqual([]);
        // The immutable trail never says SENT for it: the send started, and was not delivered, for the ledger's reason.
        expect(await trailOf(account.workspaceId, claimed[0])).toMatchObject([
            { action: 'LIFECYCLE_EMAIL_SEND_STARTED', details: { category: 'SESSION_REMINDER' } },
            { action: 'LIFECYCLE_EMAIL_NOT_DELIVERED', details: { category: 'SESSION_REMINDER', reason: 'SEND_FAILED' } },
        ]);
    });

    it('a send that reached nobody (the console sink) is recorded so, on the ledger and the audit trail alike', async () => {
        const { account } = await idleAuthor();
        const now = later();
        const { claimed } = await dispatchWorkspace(account.workspaceId, now);
        expect(await runLifecycleEmail({ workspaceId: account.workspaceId, emailId: claimed[0] }, { send: async () => ({ delivered: false }), now })).toBe('NOT_DELIVERED');
        expect((await rowsOf(account.workspaceId))[0]).toMatchObject({ status: 'SKIPPED', reason: 'NOT_DELIVERED' });
        const trail = await trailOf(account.workspaceId, claimed[0]);
        expect(trail.map((a) => a.action)).toEqual(['LIFECYCLE_EMAIL_SEND_STARTED', 'LIFECYCLE_EMAIL_NOT_DELIVERED']);
        expect(trail[1].details).toMatchObject({ reason: 'NOT_DELIVERED', periodKey: (await rowsOf(account.workspaceId))[0].periodKey });
        expect(JSON.stringify(trail)).not.toContain(account.email);
    });

    /** Stand the dispatcher's cursor right before `workspaceId`, so the next tick's first workspace is that one. */
    async function cursorJustBefore(workspaceId: string): Promise<void> {
        const before = await runWithoutRls({ reason: 'test' }, (db) => db.workspace.findFirst({ where: { id: { lt: workspaceId } }, orderBy: { id: 'desc' }, select: { id: true } }));
        await runWithoutRls({ reason: 'test' }, (db) => db.jobCursor.upsert({ where: { name: LIFECYCLE_CURSOR }, create: { name: LIFECYCLE_CURSOR, cursor: before?.id ?? '' }, update: { cursor: before?.id ?? '' } }));
    }

    it('the dispatcher queues ids only, serves each workspace on its own, and moves its cursor', async () => {
        const a = await idleAuthor();
        const b = await idleAuthor();
        const queued: Array<{ workspaceId: string; emailId: string }> = [];
        const only = new Set([a.account.workspaceId, b.account.workspaceId]);
        // The cursor may stand anywhere among however many workspaces the database holds, so each workspace's tick
        // starts right before it (see 'pages through every member'): one tick a workspace, whatever else is there.
        let claimed = 0;
        for (const workspaceId of [a.account.workspaceId, b.account.workspaceId]) {
            await cursorJustBefore(workspaceId);
            const result = await runLifecycleEmailDispatch({ enqueue: async (p) => void queued.push(p), onlyWorkspaces: only, now: later() });
            claimed += result.claimed;
            expect(result.failedWorkspaces).toBe(0);
        }
        expect(claimed).toBe(2);
        expect([...new Set(queued.map((q) => q.emailId))]).toHaveLength(2);
        expect([...new Set(queued.map((q) => q.workspaceId))].sort()).toEqual([a.account.workspaceId, b.account.workspaceId].sort());
        for (const q of queued) expect(Object.keys(q).sort()).toEqual(['emailId', 'workspaceId']);
        expect(await runWithoutRls({ reason: 'test' }, (db) => db.jobCursor.findUnique({ where: { name: LIFECYCLE_CURSOR } }))).not.toBeNull();
    });

    it('leaves a deleted workspace alone', async () => {
        const { account } = await idleAuthor();
        await runWithoutRls({ reason: 'test' }, (db) => db.$executeRaw`UPDATE "Workspace" SET "deletedAt" = now(), "deletedById" = ${account.userId} WHERE "id" = ${account.workspaceId}`);
        // The tick starts right before it, so it is the one the tick reaches, whatever else the database holds.
        const queued: unknown[] = [];
        await cursorJustBefore(account.workspaceId);
        await runLifecycleEmailDispatch({ enqueue: async (p) => void queued.push(p), onlyWorkspaces: new Set([account.workspaceId]), now: later() });
        expect(queued).toEqual([]);
    });

    it('sends nothing for a workspace deleted between the claim and the send', async () => {
        const { account } = await idleAuthor();
        const now = later();
        const { claimed } = await dispatchWorkspace(account.workspaceId, now);
        expect(claimed).toHaveLength(1);
        await runWithoutRls({ reason: 'test' }, (db) => db.$executeRaw`UPDATE "Workspace" SET "deletedAt" = now(), "deletedById" = ${account.userId} WHERE "id" = ${account.workspaceId}`);
        const mail = recorder();
        expect(await runLifecycleEmail({ workspaceId: account.workspaceId, emailId: claimed[0] }, { ...mail, now })).toBe('GONE');
        expect(mail.sent).toEqual([]);
        expect(await prisma.auditLog.count({ where: { workspaceId: account.workspaceId, action: 'LIFECYCLE_EMAIL_SENT' } })).toBe(0);
    });

    describe('the idle clock counts any save (owner decision 2026-12-10)', () => {
        /** Joined long ago, opted in to the reminder, and has saved nothing. */
        async function joinedLongAgo() {
            const account = await createAccount();
            await runWithoutRls({ reason: 'test' }, (db) =>
                db.workspaceMembership.updateMany({ where: { workspaceId: account.workspaceId, userId: account.userId }, data: { createdAt: new Date(Date.now() - (REMINDER_IDLE_DAYS + 1) * DAY) } }),
            );
            await setEmailPreference(userCtx(account.userId), { category: 'SESSION_REMINDER', subscribed: true });
            return { account, ctx: workspaceCtx(account) };
        }
        const dueToday = async (workspaceId: string) => (await dispatchWorkspace(workspaceId, new Date())).claimed.length;

        it('with no save at all, the clock runs from the day they joined', async () => {
            const { account } = await joinedLongAgo();
            expect(await dueToday(account.workspaceId)).toBe(1);
        });

        it.each([
            ['a bible entry', async (ctx: ReturnType<typeof workspaceCtx>, bookId: string) => void (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Ada Vell' }))],
            [
                'a relation',
                async (ctx: ReturnType<typeof workspaceCtx>, bookId: string) => {
                    // Two entries written by someone else (no author), then the member's own relation between them.
                    const ids = await runWithoutRls({ reason: 'test' }, async (db) => {
                        const make = (name: string, slug: string) => db.bibleElement.create({ data: { workspaceId: ctx.workspaceId, bookId, kind: 'CHARACTER', name, slug }, select: { id: true } });
                        return [(await make('Ada Vell', 'ada-vell')).id, (await make('Bram Vell', 'bram-vell')).id];
                    });
                    await addRelation(ctx, bookId, { fromElementId: ids[0], toElementId: ids[1], type: 'related_to' });
                },
            ],
            ['a material answer', async (ctx: ReturnType<typeof workspaceCtx>, bookId: string) => void (await saveMaterialAnswers(ctx, bookId, 'LOGLINE', { answers: [{ key: 'stakes', text: 'The village goes under.' }] }))],
            [
                'a scene',
                async (ctx: ReturnType<typeof workspaceCtx>, bookId: string) => {
                    const chapter = await createChapter(ctx, bookId, { title: 'One' });
                    const scene = await createScene(ctx, bookId, { chapterId: chapter.id, title: 'The quay' });
                    await saveSceneText(ctx, bookId, scene.id, { html: '<p>The ferry crossed at dusk.</p>', baseRevision: 0, checkpoint: true });
                    expect(await prisma.sceneVersion.count({ where: { bookId, authorId: ctx.userId } })).toBe(1);
                },
            ],
            // 8.3: a story plan the member made is a save (its title and its editor, `editedById`).
            ['a story plan', async (ctx: ReturnType<typeof workspaceCtx>, bookId: string) => void (await createPlan(ctx, bookId, { title: 'The crossing' }))],
        ])('%s saved today means no reminder today', async (_what, save) => {
            const { account, ctx } = await joinedLongAgo();
            // The book row itself is made outside the member's saves, so only the save under test moves the clock.
            const book = await runWithoutRls({ reason: 'test' }, (db) => db.book.create({ data: { workspaceId: account.workspaceId, title: 'Mine' }, select: { id: true } }));
            expect(await dueToday(account.workspaceId)).toBe(1);
            await prisma.lifecycleEmail.deleteMany({ where: { workspaceId: account.workspaceId } });
            await save(ctx, book.id);
            expect(await dueToday(account.workspaceId)).toBe(0);
        });

        it('the sample book is no save of theirs: adding it neither resets the clock nor counts in the weekly note', async () => {
            const { account, ctx } = await joinedLongAgo();
            await setEmailPreference(userCtx(account.userId), { category: 'WEEKLY_PROGRESS', subscribed: true });
            await createSampleBook(ctx);
            // Its entries' versions name the member as author (they added it), and still count for nothing.
            expect(await prisma.bibleEntryVersion.count({ where: { workspaceId: account.workspaceId, authorId: account.userId } })).toBeGreaterThan(0);
            expect(await dueToday(account.workspaceId)).toBe(1);
            // Next week, last week is this one: the sample's versions are its only "changes", so no weekly note.
            const nextWeek = await dispatchWorkspace(account.workspaceId, new Date(Date.now() + 7 * DAY));
            const rows = await prisma.lifecycleEmail.findMany({ where: { workspaceId: account.workspaceId, id: { in: nextWeek.claimed } } });
            expect(rows.filter((r) => r.category === 'WEEKLY_PROGRESS')).toEqual([]);
        });
    });
});
