/**
 * THE EMAILS, as pure functions (Phase 7.2, D44): given numbers, labels and links, each answers a subject, a plain
 * text body and an HTML body.
 *
 * WHAT AN EMAIL MAY CARRY (rule 4). An email leaves the deployment and sits in a mailbox we do not control, so no
 * template takes a word an author wrote: no book title, no element name, no concept, no answer, no workspace name and
 * no person's name. The inputs are typed to what is allowed — counts, a whole number of days, the bible's own kind
 * and field LABELS (the templates' words, `REMINDER_TOPIC_NAMES`), and links this deployment built. A link names no
 * workspace: `/` sends a signed-in person to their own.
 *
 * The wording is the catalogue's (`messages/en.json`, `emails`), filled by `fill` (a `{name}` placeholder each);
 * HTML is built from the same lines with every value escaped. English only (D12).
 */
import messages from '../../../messages/en.json';
import type { EmailMessage } from '@/lib/mailer';
import type { LifecycleEmailCategory } from './vocabulary';

type Catalogue = typeof messages.emails;
const T: Catalogue = messages.emails;

function fill(template: string, values: Readonly<Record<string, string | number>> = {}): string {
    return template.replace(/\{(\w+)\}/g, (whole, key: string) => (key in values ? String(values[key]) : whole));
}

export function escapeHtml(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

interface Link {
    label: string;
    url: string;
}

interface Parts {
    subject: string;
    /** Paragraphs, in order. */
    lines: readonly string[];
    link?: Link;
    after?: readonly string[];
    /** A lifecycle email's footer: how to stop it. */
    footer?: { line: string; link: Link };
    headers?: Record<string, string>;
}

function compose(to: string, p: Parts): EmailMessage {
    const text = [
        ...p.lines,
        ...(p.link ? [`${p.link.label}: ${p.link.url}`] : []),
        ...(p.after ?? []),
        ...(p.footer ? ['—', `${p.footer.line} ${p.footer.link.url}`] : []),
    ].join('\n\n');
    const para = (s: string) => `<p>${escapeHtml(s)}</p>`;
    const anchor = (l: Link) => `<a href="${escapeHtml(l.url)}">${escapeHtml(l.label)}</a>`;
    const html = [
        ...p.lines.map(para),
        ...(p.link ? [`<p>${anchor(p.link)}</p>`] : []),
        ...(p.after ?? []).map(para),
        ...(p.footer ? [`<hr /><p>${escapeHtml(p.footer.line)} ${anchor(p.footer.link)}</p>`] : []),
    ].join('');
    return { to, subject: p.subject, text, html, ...(p.headers ? { headers: p.headers } : {}) };
}

// ─── Account emails ────────────────────────────────────────────────

/** The welcome email. With `verifyUrl` it also asks the person to confirm their address (a password sign-up). */
export function welcomeEmail(to: string, input: { appUrl: string; verifyUrl: string | null; verifyHours: number }): EmailMessage {
    return compose(to, {
        subject: T.welcome.subject,
        lines: [T.welcome.intro, T.welcome.how, ...(input.verifyUrl ? [fill(T.welcome.verify, { hours: input.verifyHours })] : [])],
        link: input.verifyUrl ? { label: T.verify.action, url: input.verifyUrl } : { label: T.welcome.action, url: input.appUrl },
        after: [T.welcome.promise],
    });
}

export function verifyEmail(to: string, input: { verifyUrl: string; verifyHours: number }): EmailMessage {
    return compose(to, {
        subject: T.verify.subject,
        lines: [fill(T.verify.intro, { hours: input.verifyHours })],
        link: { label: T.verify.action, url: input.verifyUrl },
        after: [T.verify.ignore],
    });
}

export function passwordResetEmail(to: string, input: { resetUrl: string; minutes: number }): EmailMessage {
    return compose(to, {
        subject: T.reset.subject,
        lines: [T.reset.intro, fill(T.reset.expiry, { minutes: input.minutes })],
        link: { label: T.reset.action, url: input.resetUrl },
        after: [T.reset.ignore],
    });
}

// ─── Lifecycle emails ──────────────────────────────────────────────

export interface LifecycleLinks {
    appUrl: string;
    /** The page that turns this category off with one click (`/unsubscribe#…`). */
    unsubscribeUrl: string;
    /** The POST address of RFC 8058's one-click unsubscribe (the `List-Unsubscribe` header). */
    unsubscribePostUrl: string;
}

function lifecycleFooter(category: LifecycleEmailCategory, links: LifecycleLinks): Pick<Parts, 'footer' | 'headers'> {
    return {
        footer: { line: T.footer[category], link: { label: T.footer.action, url: links.unsubscribeUrl } },
        headers: { 'List-Unsubscribe': `<${links.unsubscribePostUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    };
}

/** The topic a reminder may name: the bible's own labels, never the author's words (`REMINDER_TOPIC_NAMES`). */
export interface ReminderTopic {
    kindLabel: string;
    fieldLabel: string;
}

export function sessionReminderEmail(to: string, input: { idleDays: number; topic: ReminderTopic | null; links: LifecycleLinks }): EmailMessage {
    return compose(to, {
        subject: T.reminder.subject,
        lines: [
            fill(T.reminder.intro, { days: input.idleDays }),
            input.topic ? fill(T.reminder.topic, { kind: input.topic.kindLabel, field: input.topic.fieldLabel }) : T.reminder.noTopic,
        ],
        link: { label: T.reminder.action, url: input.links.appUrl },
        ...lifecycleFooter('SESSION_REMINDER', input.links),
    });
}

/** A week's figures: counts only. A week with none of them is never sent (rule 6: nothing is not progress). */
export interface WeeklyProgress {
    questionsAnswered: number;
    bibleChanges: number;
    scenesSaved: number;
}

export function hasProgress(p: WeeklyProgress): boolean {
    return p.questionsAnswered + p.bibleChanges + p.scenesSaved > 0;
}

export function weeklyProgressEmail(to: string, input: { progress: WeeklyProgress; links: LifecycleLinks }): EmailMessage {
    const p = input.progress;
    const figures = [
        ...(p.questionsAnswered > 0 ? [fill(T.weekly.questions, { count: p.questionsAnswered })] : []),
        ...(p.bibleChanges > 0 ? [fill(T.weekly.bible, { count: p.bibleChanges })] : []),
        ...(p.scenesSaved > 0 ? [fill(T.weekly.scenes, { count: p.scenesSaved })] : []),
    ];
    return compose(to, {
        subject: T.weekly.subject,
        lines: [T.weekly.intro, ...figures],
        link: { label: T.weekly.action, url: input.links.appUrl },
        ...lifecycleFooter('WEEKLY_PROGRESS', input.links),
    });
}
