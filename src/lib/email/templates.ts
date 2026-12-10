/**
 * THE EMAILS, as pure functions (Phase 7.2, D44): given numbers, labels and links, each answers a subject, a plain
 * text body and an HTML body.
 *
 * WHAT AN EMAIL MAY CARRY (rule 4). An email leaves the deployment and sits in a mailbox we do not control, so no
 * template takes a word an author wrote beyond the two the owner decided: the reminder's one element NAME
 * (`REMINDER_TOPIC_NAMES`, 7.2) and the invitation's INVITER's display name (D46 answer 6), each cleaned to one line
 * by `emailNameLine` and left out whole when it would read as a link. Never a book title, concept, answer or workspace
 * name. The other inputs are counts, a whole number of days, the bible's own kind and field LABELS, and links this
 * deployment built. A link names no workspace: `/` sends a signed-in person to their own.
 *
 * The wording is the catalogue's (`messages/en.json`, `emails`), filled by `fill` (a `{name}` placeholder each);
 * HTML is built from the same lines with every value escaped. English only (D12).
 */
import messages from '../../../messages/en.json';
import type { EmailMessage } from '@/lib/mailer';
import { addressesIn } from '@/lib/text/url-mentions';
import { truncateGraphemes } from '@/lib/text/truncate';
import { INVITE_INVITER_NAME_MAX } from '@/lib/collaboration/vocabulary';
import { REMINDER_ELEMENT_NAME_MAX, type LifecycleEmailCategory } from './vocabulary';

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

/** The welcome email: sent once to a new account. Its address is already proved (the sign-in provider vouched). */
export function welcomeEmail(to: string, input: { appUrl: string }): EmailMessage {
    return compose(to, {
        subject: T.welcome.subject,
        lines: [T.welcome.intro, T.welcome.how],
        link: { label: T.welcome.action, url: input.appUrl },
        after: [T.welcome.promise],
    });
}

/**
 * An invitation to collaborate (Phase 7.3, D46). It names its INVITER (answer 6: "<Name> invited you to collaborate on
 * Inkquisitor"), cleaned as a reminder's element name is (`inviterNameForEmail`), and nothing else anybody wrote: no
 * workspace name, no book title. With no printable name it says "An author". Its link's token rides in the URL's
 * fragment (`/invite#t=…`) so no server log, proxy or `Referer` ever carries it.
 */
export function inviteEmail(to: string, input: { inviteUrl: string; days: number; inviterName?: string | null }): EmailMessage {
    const name = inviterNameForEmail(input.inviterName);
    return compose(to, {
        // `fill` substitutes once and never re-reads its output, so a name holding "{days}" stays those characters.
        subject: name === null ? T.invite.subject : fill(T.invite.subjectNamed, { name }),
        lines: [name === null ? T.invite.intro : fill(T.invite.introNamed, { name }), fill(T.invite.how, { days: Math.max(1, Math.floor(input.days)) })],
        link: { label: T.invite.action, url: input.inviteUrl },
        after: [T.invite.ignore],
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

/**
 * The topic a reminder may name (`REMINDER_TOPIC_NAMES`): the bible's own labels and the element's NAME — the one
 * piece of author text an email carries (owner decision 2026-12-10). `elementName` is null when there is none to name.
 */
export interface ReminderTopic {
    kindLabel: string;
    fieldLabel: string;
    elementName: string | null;
}

/**
 * An element's name as a reminder prints it, or null when it is not printed. One line (control characters and line
 * breaks out, runs of white space one space), cut between grapheme clusters to `REMINDER_ELEMENT_NAME_MAX`. A name
 * that holds a web address is NOT printed (the reminder then names the labels alone): a mail app turns an address in
 * plain text into a link, and a link in the product's email that the product did not build is how a name written by
 * one member would become a link in another member's inbox.
 */
const DOTTED_WORD = /[\p{L}\p{N}][.。．｡]\p{L}{2,}/u;

export function reminderElementName(name: string | null | undefined): string | null {
    return emailNameLine(name, REMINDER_ELEMENT_NAME_MAX);
}

/** An inviter's display name as an invitation prints it (D46 answer 6): the reminder's cleaning, to `INVITE_INVITER_NAME_MAX`. */
export function inviterNameForEmail(name: string | null | undefined): string | null {
    return emailNameLine(name, INVITE_INVITER_NAME_MAX);
}

/** THE one cleaning of a name an email prints (see `reminderElementName`): one line, NFC, no control or direction characters, never a link, cut by graphemes. */
function emailNameLine(name: string | null | undefined, max: number): string | null {
    if (typeof name !== 'string') return null;
    const line = name
        .normalize('NFC')
        .replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g, ' ')
        // Direction overrides and isolates: a name must not reorder the sentence around it.
        .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (line.length === 0) return null;
    // Judged as a mail app would read it: compatibility forms folded (a full-width "ｅｖｉｌ．ｃｏｍ" is evil.com) and
    // invisible joiners out (they hide a dot's neighbours from a pattern, not from a linkifier).
    const read = line.normalize('NFKC').replace(/[­​-‍⁠﻿]/g, '');
    if (addressesIn(read).length > 0 || /[a-z][a-z0-9+.-]*:\/\//i.test(read) || /\bwww\./i.test(read) || read.includes('@')) return null;
    // ANY dotted word ending in two or more letters, not only the top-level domains `addressesIn` knows: a mail app
    // links "evil.zip" and "evil.finance" as readily as "evil.com". ("Dr. Marrow" and "J.R.R. Tolkien" are no such word.)
    if (DOTTED_WORD.test(read)) return null;
    return truncateGraphemes(line, max);
}

function reminderTopicLine(topic: ReminderTopic | null): string {
    if (!topic) return T.reminder.noTopic;
    const name = reminderElementName(topic.elementName);
    // `fill` substitutes once and never re-reads its output, so a name holding "{field}" stays those characters.
    return name === null
        ? fill(T.reminder.topic, { kind: topic.kindLabel, field: topic.fieldLabel })
        : fill(T.reminder.topicNamed, { kind: topic.kindLabel, field: topic.fieldLabel, name });
}

/**
 * `since` says what the idle days are counted from (owner decision 2026-12-10): the member's last SAVE of any kind,
 * or, for someone who has saved nothing yet, the day they joined — who is never told about a "last time".
 */
export function sessionReminderEmail(to: string, input: { idleDays: number; since?: 'SAVED' | 'JOINED'; topic: ReminderTopic | null; links: LifecycleLinks }): EmailMessage {
    return compose(to, {
        subject: T.reminder.subject,
        lines: [
            fill(input.since === 'JOINED' ? T.reminder.introJoined : T.reminder.intro, { days: input.idleDays }),
            reminderTopicLine(input.topic),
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
