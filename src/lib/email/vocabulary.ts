/**
 * EMAIL VOCABULARY (Phase 7.2, decision D44). Client-safe: no imports.
 *
 * Two kinds of email:
 *
 *   ACCOUNT emails     the welcome email, sent once to a new account; it carries no unsubscribe link. (Sign-in is
 *                      social only, owner decision 2026-12-10: the provider proves the address, so there is no
 *                      confirmation email and no password reset.)
 *   LIFECYCLE emails   the session reminder and the weekly progress note. Each is a CATEGORY a person turns on or off
 *                      (Settings, or the one-click link in every such email), and each is recorded once per period in
 *                      `LifecycleEmail`.
 *
 * Every product choice the roadmap's brief left open is a named constant here, so changing the owner's answer is one
 * line (D44 lists them).
 */

export const LIFECYCLE_EMAIL_CATEGORIES = ['SESSION_REMINDER', 'WEEKLY_PROGRESS'] as const;
export type LifecycleEmailCategory = (typeof LIFECYCLE_EMAIL_CATEGORIES)[number];

export function isLifecycleEmailCategory(value: unknown): value is LifecycleEmailCategory {
    return typeof value === 'string' && (LIFECYCLE_EMAIL_CATEGORIES as readonly string[]).includes(value);
}

/**
 * Whether a person who has made no choice receives a category (D44: OPT-IN — nothing recurring is sent until they
 * turn it on; the welcome page and Settings both offer it).
 */
export const EMAIL_CATEGORY_DEFAULTS: Readonly<Record<LifecycleEmailCategory, boolean>> = Object.freeze({
    SESSION_REMINDER: false,
    WEEKLY_PROGRESS: false,
});

/**
 * What the session reminder may name of "the next suggested topic" (owner decision 2026-12-10, D44): the bible KIND's
 * and FIELD's labels (the templates' words) AND THE ELEMENT'S NAME. The name is the ONLY author text any email
 * carries (rule 4): read by id when the email is sent, never put in a job payload or a log line, cleaned to one line
 * and cut to `REMINDER_ELEMENT_NAME_MAX` user-perceived characters (`reminderElementName`), HTML-escaped in the HTML
 * part. Never a book's title, a summary, a field's value or an answer.
 */
/**
 * How long an emailed unsubscribe link works (issue #106 item 3, owner decision 2026-12-18): a year from the email.
 * Past it the link refuses `TOKEN_EXPIRED` and the person changes the setting signed in. A link only ever
 * unsubscribes; turning an email back on is Settings → Email, signed in.
 */
export const UNSUBSCRIBE_LINK_LIFETIME_DAYS = 365;

export const REMINDER_TOPIC_NAMES = 'KIND_FIELD_AND_ELEMENT_NAME' as const;
/** The longest element name a reminder prints, in user-perceived characters (the ellipsis included). */
export const REMINDER_ELEMENT_NAME_MAX = 60;

/** The reminder: a member idle this long is reminded once per idle stretch; one idle longer than the second is left alone. */
export const REMINDER_IDLE_DAYS = 3;
export const REMINDER_GIVE_UP_DAYS = 30;

export const LIFECYCLE_EMAIL_STATUSES = ['QUEUED', 'SENT', 'SKIPPED', 'FAILED'] as const;
export type LifecycleEmailStatus = (typeof LIFECYCLE_EMAIL_STATUSES)[number];

/** Why a lifecycle email was not sent (the migration's CHECK names the same). */
export const LIFECYCLE_EMAIL_REASONS = [
    'UNSUBSCRIBED',
    'NOT_A_MEMBER',
    'NO_ACTIVITY',
    'ACTIVE_AGAIN',
    'NOT_DELIVERED',
    'SEND_FAILED',
    'EMAILS_OFF',
] as const;
export type LifecycleEmailReason = (typeof LIFECYCLE_EMAIL_REASONS)[number];

export const ACCOUNT_EMAIL_KINDS = ['WELCOME'] as const;
export type AccountEmailKind = (typeof ACCOUNT_EMAIL_KINDS)[number];

const DAY_MS = 24 * 60 * 60 * 1000;

/** `YYYY-MM-DD` in UTC. */
export function utcDate(d: Date): string {
    return d.toISOString().slice(0, 10);
}

/** A reminder's period: the idle stretch that began on `lastActive`'s UTC date. */
export function idlePeriodKey(lastActive: Date): string {
    return `idle:${utcDate(lastActive)}`;
}

/** The ISO-8601 week (UTC) `d` falls in, as `YYYY-Www`. */
export function isoWeek(d: Date): string {
    const day = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    // Thursday of this week decides the ISO year.
    day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
    const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
    const week = Math.ceil(((day.getTime() - yearStart) / DAY_MS + 1) / 7);
    return `${day.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** The Monday 00:00 UTC that starts the week `d` falls in. */
export function weekStart(d: Date): Date {
    const day = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() || 7) - 1));
    return day;
}

/** The week that ended before `now`: its period key and its [from, to) bounds. */
export function lastFullWeek(now: Date): { periodKey: string; from: Date; to: Date } {
    const to = weekStart(now);
    const from = new Date(to.getTime() - 7 * DAY_MS);
    return { periodKey: `week:${isoWeek(from)}`, from, to };
}

/** Whether a member last active at `lastActive` is due a reminder at `now`. */
export function reminderDue(lastActive: Date, now: Date): boolean {
    const idleMs = now.getTime() - lastActive.getTime();
    return idleMs >= REMINDER_IDLE_DAYS * DAY_MS && idleMs <= REMINDER_GIVE_UP_DAYS * DAY_MS;
}

/** The [from, to) bounds of a `week:YYYY-Www` period, or null for any other key. */
export function weekRangeOf(periodKey: string): { from: Date; to: Date } | null {
    const m = /^week:(\d{4})-W(\d{2})$/.exec(periodKey);
    if (!m) return null;
    const week = Number(m[2]);
    if (week < 1 || week > 53) return null;
    // ISO week 1 is the week that holds 4 January.
    const from = new Date(weekStart(new Date(Date.UTC(Number(m[1]), 0, 4))).getTime() + (week - 1) * 7 * DAY_MS);
    return { from, to: new Date(from.getTime() + 7 * DAY_MS) };
}

/** Whole days between two moments, never negative. */
export function wholeDaysBetween(from: Date, to: Date): number {
    return Math.max(0, Math.floor((to.getTime() - from.getTime()) / DAY_MS));
}
