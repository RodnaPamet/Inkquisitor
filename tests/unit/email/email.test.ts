/**
 * Phase 7.2 (D44): the email vocabulary's dates, the templates (what an email may carry) and the unsubscribe token.
 */
import {
    EMAIL_CATEGORY_DEFAULTS,
    LIFECYCLE_EMAIL_CATEGORIES,
    REMINDER_GIVE_UP_DAYS,
    REMINDER_IDLE_DAYS,
    idlePeriodKey,
    isoWeek,
    lastFullWeek,
    reminderDue,
    weekRangeOf,
    weekStart,
    wholeDaysBetween,
} from '@/lib/email/vocabulary';
import { hasProgress, reminderElementName, sessionReminderEmail, weeklyProgressEmail, welcomeEmail } from '@/lib/email/templates';
import { EMAIL_PATHS, unsubscribeLinks } from '@/lib/email/links';
import { createHmac } from 'node:crypto';
import { checkUnsubscribe, signUnsubscribe, verifyUnsubscribe } from '@/lib/email/unsubscribe-token';
import { deriveSubkey } from '@/lib/security/encryption';
import { ACCOUNT_EMAIL_KINDS, REMINDER_ELEMENT_NAME_MAX, UNSUBSCRIBE_LINK_LIFETIME_DAYS } from '@/lib/email/vocabulary';

const DAY = 24 * 60 * 60 * 1000;
const at = (iso: string) => new Date(iso);

describe('lifecycle email periods', () => {
    it('names ISO weeks, across a year boundary too', () => {
        expect(isoWeek(at('2026-12-10T12:00:00Z'))).toBe('2026-W50');
        // 1 January 2027 is a Friday: it belongs to the last week of 2026.
        expect(isoWeek(at('2027-01-01T00:00:00Z'))).toBe('2026-W53');
        expect(isoWeek(at('2027-01-04T00:00:00Z'))).toBe('2027-W01');
    });

    it('starts a week on Monday 00:00 UTC, for a Sunday too', () => {
        expect(weekStart(at('2026-12-13T23:59:59Z')).toISOString()).toBe('2026-12-07T00:00:00.000Z');
        expect(weekStart(at('2026-12-07T00:00:00Z')).toISOString()).toBe('2026-12-07T00:00:00.000Z');
    });

    it('takes the last FULL week, and reads its bounds back from the period key', () => {
        const w = lastFullWeek(at('2026-12-10T12:00:00Z'));
        expect(w.periodKey).toBe('week:2026-W49');
        expect(w.from.toISOString()).toBe('2026-11-30T00:00:00.000Z');
        expect(w.to.toISOString()).toBe('2026-12-07T00:00:00.000Z');
        expect(weekRangeOf(w.periodKey)).toEqual({ from: w.from, to: w.to });
        expect(weekRangeOf('week:2026-W53')?.from.toISOString()).toBe('2026-12-28T00:00:00.000Z');
        expect(weekRangeOf('idle:2026-12-01')).toBeNull();
        expect(weekRangeOf('week:2026-W54')).toBeNull();
    });

    it('reminds only between the idle threshold and the give-up bound', () => {
        const now = at('2026-12-10T12:00:00Z');
        expect(reminderDue(new Date(now.getTime() - (REMINDER_IDLE_DAYS * DAY - 1)), now)).toBe(false);
        expect(reminderDue(new Date(now.getTime() - REMINDER_IDLE_DAYS * DAY), now)).toBe(true);
        expect(reminderDue(new Date(now.getTime() - REMINDER_GIVE_UP_DAYS * DAY), now)).toBe(true);
        expect(reminderDue(new Date(now.getTime() - (REMINDER_GIVE_UP_DAYS * DAY + 1)), now)).toBe(false);
    });

    it('keys one reminder to one idle stretch: the day the member was last active', () => {
        expect(idlePeriodKey(at('2026-12-01T23:59:59Z'))).toBe('idle:2026-12-01');
        expect(wholeDaysBetween(at('2026-12-01T12:00:00Z'), at('2026-12-05T11:00:00Z'))).toBe(3);
        expect(wholeDaysBetween(at('2026-12-05T00:00:00Z'), at('2026-12-01T00:00:00Z'))).toBe(0);
    });

    it('sends nothing recurring to a person who made no choice (opt-in, D44)', () => {
        for (const c of LIFECYCLE_EMAIL_CATEGORIES) expect(EMAIL_CATEGORY_DEFAULTS[c]).toBe(false);
    });
});

describe('the unsubscribe token', () => {
    it('round-trips one person and one category, and refuses anything altered', () => {
        const token = signUnsubscribe({ userId: 'user_1', category: 'SESSION_REMINDER' });
        expect(verifyUnsubscribe(token)).toEqual({ userId: 'user_1', category: 'SESSION_REMINDER' });
        const [payload, sig] = token.split('.');
        const other = signUnsubscribe({ userId: 'user_2', category: 'SESSION_REMINDER' });
        // Another person's payload under this signature, a flipped signature, a missing part, extra parts.
        expect(verifyUnsubscribe(`${other.split('.')[0]}.${sig}`)).toBeNull();
        expect(verifyUnsubscribe(`${payload}.${sig.slice(0, -1)}${sig.endsWith('A') ? 'B' : 'A'}`)).toBeNull();
        expect(verifyUnsubscribe(payload)).toBeNull();
        expect(verifyUnsubscribe(`${token}.x`)).toBeNull();
        for (const bad of [undefined, null, 1, '', '.', 'a.b', 'x'.repeat(600)]) expect(verifyUnsubscribe(bad)).toBeNull();
    });

    it('works for a year from the email and is then refused as expired, never as forged (#106 item 3)', () => {
        const sentAt = new Date('2026-01-10T12:00:00Z');
        const token = signUnsubscribe({ userId: 'user_1', category: 'WEEKLY_PROGRESS' }, sentAt);
        const day = 24 * 60 * 60 * 1000;
        expect(UNSUBSCRIBE_LINK_LIFETIME_DAYS).toBe(365);
        expect(checkUnsubscribe(token, new Date(sentAt.getTime() + 364 * day))).toEqual({ ok: true, claims: { userId: 'user_1', category: 'WEEKLY_PROGRESS' } });
        expect(checkUnsubscribe(token, new Date(sentAt.getTime() + 365 * day - 1000))).toMatchObject({ ok: true });
        expect(checkUnsubscribe(token, new Date(sentAt.getTime() + 365 * day))).toEqual({ ok: false, reason: 'TOKEN_EXPIRED' });
        expect(verifyUnsubscribe(token, new Date(sentAt.getTime() + 400 * day))).toBeNull();
        // A forged token is invalid whatever the date: the expiry is only read once the signature holds.
        // Asked at a moment past the date the payload claims, too: a reader that took the date before the signature
        // would answer "expired" there, and an unsigned payload's date would choose the answer.
        const [payload, sig] = token.split('.');
        const forged = `${payload}.${sig.slice(0, -1)}${sig.endsWith('A') ? 'B' : 'A'}`;
        expect(checkUnsubscribe(forged, sentAt)).toEqual({ ok: false, reason: 'TOKEN_INVALID' });
        expect(checkUnsubscribe(forged, new Date(sentAt.getTime() + 400 * day))).toEqual({ ok: false, reason: 'TOKEN_INVALID' });
        // A payload claiming a date already gone, under a signature that is not its own: invalid, never expired.
        const pastPayload = Buffer.from(JSON.stringify(['user_1', 'WEEKLY_PROGRESS', Math.floor(sentAt.getTime() / 1000) - 1]), 'utf8').toString('base64url');
        expect(checkUnsubscribe(`${pastPayload}.${sig}`, sentAt)).toEqual({ ok: false, reason: 'TOKEN_INVALID' });
    });

    it('refuses a token signed under the old domain, which carried no expiry', () => {
        const payload = Buffer.from(JSON.stringify(['user_1', 'SESSION_REMINDER']), 'utf8').toString('base64url');
        const old = `${payload}.${createHmac('sha256', deriveSubkey('inkquisitor-email-unsubscribe/1')).update(payload, 'utf8').digest('base64url')}`;
        expect(checkUnsubscribe(old)).toEqual({ ok: false, reason: 'TOKEN_INVALID' });
    });

    it('names its category, so a reminder link never reaches the weekly note', () => {
        const reminder = verifyUnsubscribe(signUnsubscribe({ userId: 'u', category: 'SESSION_REMINDER' }));
        const weekly = verifyUnsubscribe(signUnsubscribe({ userId: 'u', category: 'WEEKLY_PROGRESS' }));
        expect(reminder?.category).toBe('SESSION_REMINDER');
        expect(weekly?.category).toBe('WEEKLY_PROGRESS');
    });
});

describe('email links', () => {
    it('builds no confirmation or reset link: sign-in is social only, so the one account email is the welcome', () => {
        expect(ACCOUNT_EMAIL_KINDS).toEqual(['WELCOME']);
        expect(Object.keys(EMAIL_PATHS).sort()).toEqual(['unsubscribe', 'unsubscribeApi']);
    });

    it('gives a lifecycle email a fragment link for people and a query link only for the one-click POST', () => {
        const links = unsubscribeLinks('user_1', 'WEEKLY_PROGRESS');
        const page = new URL(links.unsubscribeUrl);
        expect(page.pathname).toBe('/unsubscribe');
        expect(page.search).toBe('');
        expect(verifyUnsubscribe(page.hash.replace('#t=', ''))).toEqual({ userId: 'user_1', category: 'WEEKLY_PROGRESS' });
        const post = new URL(links.unsubscribePostUrl);
        expect(post.pathname).toBe('/api/email/unsubscribe');
        expect(verifyUnsubscribe(post.searchParams.get('t'))).toEqual({ userId: 'user_1', category: 'WEEKLY_PROGRESS' });
        // The app link names no workspace and no book.
        expect(new URL(links.appUrl).pathname).toBe('/');
    });
});

describe('email templates', () => {
    const links = { appUrl: 'https://app.example/', unsubscribeUrl: 'https://app.example/unsubscribe#t=tok', unsubscribePostUrl: 'https://app.example/api/email/unsubscribe?t=tok' };

    it('gives every lifecycle email the one-click unsubscribe headers and a footer link; account emails none', () => {
        const lifecycle = [
            sessionReminderEmail('a@example.test', { idleDays: 4, topic: null, links }),
            weeklyProgressEmail('a@example.test', { progress: { questionsAnswered: 3, bibleChanges: 0, scenesSaved: 0 }, links }),
        ];
        for (const m of lifecycle) {
            expect(m.headers).toEqual({ 'List-Unsubscribe': `<${links.unsubscribePostUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
            expect(m.text).toContain(links.unsubscribeUrl);
            expect(m.html).toContain('href="https://app.example/unsubscribe#t=tok"');
        }
        const welcome = welcomeEmail('a@example.test', { appUrl: links.appUrl });
        expect(welcome.headers).toBeUndefined();
        expect(welcome.text).not.toContain('/unsubscribe');
    });

    it('names a reminder topic by its labels, and by the element\'s name when there is one to print; no topic says so plainly', () => {
        const labels = sessionReminderEmail('a@example.test', { idleDays: 5, topic: { kindLabel: 'Character', fieldLabel: 'Want', elementName: null }, links });
        expect(labels.text).toContain('A good place to pick up: Character, Want.');
        expect(labels.text).toContain('5 days');
        const named = sessionReminderEmail('a@example.test', { idleDays: 5, topic: { kindLabel: 'Character', fieldLabel: 'Want', elementName: 'Ilse Varn' }, links });
        expect(named.text).toContain('A good place to pick up: Character “Ilse Varn”, Want.');
        expect(named.html).toContain('Character “Ilse Varn”, Want.');
        // The name is in the body only: never the subject or a header.
        expect(named.subject).toBe(labels.subject);
        expect(JSON.stringify(named.headers)).not.toContain('Ilse');
        const none = sessionReminderEmail('a@example.test', { idleDays: 5, topic: null, links });
        expect(none.text).not.toContain('pick up:');
    });

    it('counts the days from the last save of any kind, and tells someone who has saved nothing only when they joined', () => {
        const saved = sessionReminderEmail('a@example.test', { idleDays: 4, since: 'SAVED', topic: null, links });
        expect(saved.text).toContain('It has been 4 days since you last saved anything in Inkquisitor.');
        // The default is the same sentence; neither names answering a question (an author may never have answered one).
        expect(sessionReminderEmail('a@example.test', { idleDays: 4, topic: null, links }).text).toContain('since you last saved anything');
        const joined = sessionReminderEmail('a@example.test', { idleDays: 4, since: 'JOINED', topic: null, links });
        expect(joined.text).toContain('You joined Inkquisitor 4 days ago');
        for (const m of [saved, joined]) expect(`${m.text}${m.html}`).not.toMatch(/answered a question/);
        expect(joined.text).not.toMatch(/since you last/);
    });

    it('a name is one clean line, cut between characters to its bound', () => {
        expect(reminderElementName('  Ilse\n\tVarn\u0000 ')).toBe('Ilse Varn');
        expect(reminderElementName('Ilse\u202EnraV')).toBe('IlsenraV'); // no direction override survives
        expect(reminderElementName('e\u0301toile')).toBe('étoile'); // NFC
        for (const empty of [null, undefined, '', '   ', '\u0000\n']) expect(reminderElementName(empty)).toBeNull();
        const long = reminderElementName('👩‍👩‍👧‍👦'.repeat(100))!;
        const shown = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(long)].map((g) => g.segment);
        expect(shown.length).toBeLessThanOrEqual(REMINDER_ELEMENT_NAME_MAX);
        // Cut between families, never inside one.
        for (const g of shown.slice(0, -1)) expect(g).toBe('👩‍👩‍👧‍👦');
        expect(reminderElementName('x'.repeat(REMINDER_ELEMENT_NAME_MAX))).toBe('x'.repeat(REMINDER_ELEMENT_NAME_MAX));
    });

    it('a name a mail client would turn into a link is not printed: the labels alone', () => {
        for (const linky of [
            'visit evil.example.com',
            'https://evil.example/x',
            'www.evil.example',
            'me@evil.example',
            'Call @handle',
            'ftp://x',
            // A top-level domain outside the closed list the enrichment check knows: a mail app links these too.
            'Claim it at evil.zip',
            'evil.finance/login',
            'see evil.рф',
            // Compatibility forms and invisible joiners: the same address to a linkifier.
            'ｅｖｉｌ．ｃｏｍ',
            'evil​.com',
            'evil。com',
        ]) {
            expect([linky, reminderElementName(linky)]).toEqual([linky, null]);
            const m = sessionReminderEmail('a@example.test', { idleDays: 3, topic: { kindLabel: 'Character', fieldLabel: 'Want', elementName: linky }, links });
            expect(m.text).toContain('A good place to pick up: Character, Want.');
            expect(m.text).not.toContain('evil');
            expect(m.html).not.toContain('evil');
        }
        // An ordinary name with a full stop or an initial is still a name.
        expect(reminderElementName('Dr. J. Marrow')).toBe('Dr. J. Marrow');
        expect(reminderElementName('St. Aldric the Younger')).toBe('St. Aldric the Younger');
        expect(reminderElementName('J.R.R. Marrow, no. 3.14')).toBe('J.R.R. Marrow, no. 3.14');
    });

    it('a name is text: escaped in the HTML part, and a placeholder in it is never filled', () => {
        const m = sessionReminderEmail('a@example.test', { idleDays: 3, topic: { kindLabel: 'Character', fieldLabel: 'Want', elementName: '<img src=x onerror=alert(1)> & "Co" {field} {kind}' }, links });
        expect(m.html).toContain('&lt;img src=x onerror=alert(1)&gt; &amp; &quot;Co&quot; {field} {kind}');
        expect(m.html).not.toContain('<img');
        expect(m.text).toContain('“<img src=x onerror=alert(1)> & "Co" {field} {kind}”, Want.');
    });

    it('lists only the figures above zero in a weekly note, and nothing is not progress (rule 6)', () => {
        expect(hasProgress({ questionsAnswered: 0, bibleChanges: 0, scenesSaved: 0 })).toBe(false);
        expect(hasProgress({ questionsAnswered: 0, bibleChanges: 1, scenesSaved: 0 })).toBe(true);
        const m = weeklyProgressEmail('a@example.test', { progress: { questionsAnswered: 0, bibleChanges: 2, scenesSaved: 7 }, links });
        expect(m.text).toContain('Bible changes saved: 2');
        expect(m.text).toContain('Scene versions saved: 7');
        expect(m.text).not.toContain('Questions answered');
    });

    it('escapes every value in the HTML body', () => {
        const m = sessionReminderEmail('a@example.test', { idleDays: 3, topic: { kindLabel: '<b>Kind</b>', fieldLabel: '"Field" & more', elementName: null }, links });
        expect(m.html).toContain('&lt;b&gt;Kind&lt;/b&gt;');
        expect(m.html).toContain('&quot;Field&quot; &amp; more');
        expect(m.html).not.toContain('<b>Kind</b>');
    });

    it('the welcome email links to the product and asks for nothing: no confirmation, no token, no password', () => {
        const m = welcomeEmail('a@example.test', { appUrl: links.appUrl });
        expect(m.text).toContain(links.appUrl);
        for (const text of [m.subject, m.text, m.html ?? '']) expect(text).not.toMatch(/confirm|verify|password|token/i);
        expect((m.html ?? '').match(/href="/g)).toHaveLength(1);
    });
});
