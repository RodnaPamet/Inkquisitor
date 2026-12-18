/**
 * In-app notifications (issue #110; owner decisions 2026-12-18): the kinds, the bounds and the wire types. Client-safe:
 * no imports.
 *
 *   COMMENT                   a new comment (a new thread or a reply) on a thread you wrote in, or on a book of a
 *                             workspace you own (a full OWNER membership).
 *   EDITOR_QUESTION_ANSWERED  the author answered a question you queued for their interview (an editor question).
 *   INVITE_ACCEPTED           an invited collaborator joined a workspace you own.
 *
 * In-app only: no email, no push. Each person turns a kind off per workspace; every kind is ON until they do. A
 * notification is ids and codes; what it shows (a name, a book's title) is read live by its reader's own context.
 */

export const NOTIFICATION_KINDS = ['COMMENT', 'EDITOR_QUESTION_ANSWERED', 'INVITE_ACCEPTED'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export function isNotificationKind(value: unknown): value is NotificationKind {
    return typeof value === 'string' && (NOTIFICATION_KINDS as readonly string[]).includes(value);
}

/** Notifications a list read returns (one more is read, to say it was cut). */
export const NOTIFICATIONS_LIST_MAX = 50;
/** The unread count is shown up to this and as "99+" past it; the count reads one more and stops. */
export const UNREAD_COUNT_CAP = 99;
/** People one act may notify (an OWNER or two and a thread's writers; a bound, never reached in practice). */
export const NOTIFICATION_RECIPIENTS_MAX = 60;
/** Ids one "mark read" names at most. */
export const MARK_READ_IDS_MAX = NOTIFICATIONS_LIST_MAX;
/**
 * The bell asks for the unread count when the page changes or the tab regains focus, at most this often (owner
 * decision 2026-12-18: poll, no websockets).
 */
export const UNREAD_POLL_MIN_INTERVAL_MS = 60_000;

export interface NotificationView {
    id: string;
    kind: NotificationKind;
    createdAt: string;
    read: boolean;
    /** The person who caused it, by name as their account holds it now; null when they have none or left. */
    actorName: string | null;
    /** The book it is about, by title as it stands now; null for an invitation or a book now deleted. */
    bookTitle: string | null;
    /** Where it opens; null when what it was about is no longer there. */
    href: string | null;
}

export interface NotificationPreferenceView {
    kind: NotificationKind;
    enabled: boolean;
}
