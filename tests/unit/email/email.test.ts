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
import { hasProgress, passwordResetEmail, sessionReminderEmail, verifyEmail, weeklyProgressEmail, welcomeEmail } from '@/lib/email/templates';
import { resetPasswordUrl, unsubscribeLinks, verifyEmailUrl } from '@/lib/email/links';
import { signUnsubscribe, verifyUnsubscribe } from '@/lib/email/unsubscribe-token';
import { RAW_TOKEN_PATTERN, generateRawToken, hashToken, rawTokenOf } from '@/lib/auth/account-tokens';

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

describe('account tokens', () => {
    it('makes 256-bit hex tokens, stores only their SHA-256 and refuses any other shape before a lookup', () => {
        const raw = generateRawToken();
        expect(raw).toMatch(RAW_TOKEN_PATTERN);
        expect(generateRawToken()).not.toBe(raw);
        expect(hashToken(raw)).toMatch(/^[0-9a-f]{64}$/);
        expect(hashToken(raw)).not.toBe(raw);
        expect(rawTokenOf(` ${raw} `)).toBe(raw);
        for (const bad of [undefined, null, 7, '', 'abc', raw.slice(1), `${raw}0`, raw.toUpperCase(), { raw }]) expect(rawTokenOf(bad)).toBeNull();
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

    it('names its category, so a reminder link never reaches the weekly note', () => {
        const reminder = verifyUnsubscribe(signUnsubscribe({ userId: 'u', category: 'SESSION_REMINDER' }));
        const weekly = verifyUnsubscribe(signUnsubscribe({ userId: 'u', category: 'WEEKLY_PROGRESS' }));
        expect(reminder?.category).toBe('SESSION_REMINDER');
        expect(weekly?.category).toBe('WEEKLY_PROGRESS');
    });
});

describe('email links', () => {
    it('carries a link token in the URL fragment, never the path or query', () => {
        const raw = generateRawToken();
        for (const url of [verifyEmailUrl(raw), resetPasswordUrl(raw)]) {
            const u = new URL(url);
            expect(u.hash).toBe(`#token=${raw}`);
            expect(u.search).toBe('');
            expect(u.pathname).not.toContain(raw);
        }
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
        const account = [
            welcomeEmail('a@example.test', { appUrl: links.appUrl, verifyUrl: 'https://app.example/verify-email#token=x', verifyHours: 24 }),
            verifyEmail('a@example.test', { verifyUrl: 'https://app.example/verify-email#token=x', verifyHours: 24 }),
            passwordResetEmail('a@example.test', { resetUrl: 'https://app.example/reset-password#token=x', minutes: 60 }),
        ];
        for (const m of account) {
            expect(m.headers).toBeUndefined();
            expect(m.text).not.toContain('/unsubscribe');
        }
    });

    it('names a reminder topic by the labels it is given and nothing else; no topic says so plainly', () => {
        const withTopic = sessionReminderEmail('a@example.test', { idleDays: 5, topic: { kindLabel: 'Character', fieldLabel: 'Want' }, links });
        expect(withTopic.text).toContain('Character, Want');
        expect(withTopic.text).toContain('5 days');
        const none = sessionReminderEmail('a@example.test', { idleDays: 5, topic: null, links });
        expect(none.text).not.toContain('pick up:');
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
        const m = sessionReminderEmail('a@example.test', { idleDays: 3, topic: { kindLabel: '<b>Kind</b>', fieldLabel: '"Field" & more' }, links });
        expect(m.html).toContain('&lt;b&gt;Kind&lt;/b&gt;');
        expect(m.html).toContain('&quot;Field&quot; &amp; more');
        expect(m.html).not.toContain('<b>Kind</b>');
    });

    it('offers the welcome email without a confirmation link when there is none to send (a Google sign-up)', () => {
        const m = welcomeEmail('a@example.test', { appUrl: links.appUrl, verifyUrl: null, verifyHours: 24 });
        expect(m.text).toContain(links.appUrl);
        expect(m.text).not.toContain('confirm this email');
    });
});
