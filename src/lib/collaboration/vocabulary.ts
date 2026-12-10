/**
 * Collaboration and sharing (Phase 7.3, decision D46): the codes, bounds and owner-decision constants. CLIENT-SAFE
 * (no server import), so pages and components read the same values the usecases enforce.
 *
 * Every OWNER QUESTION D46 left open is a named constant here, set to the conservative answer, so changing one is a
 * reviewed one-line diff (the implementation note lists each with its options).
 */

/** A collaborator's kind (TEXT under a CHECK, never an enum value: 7.H item 10). */
export const COLLABORATOR_KINDS = ['CO_AUTHOR', 'EDITOR', 'BETA_READER'] as const;
export type CollaboratorKind = (typeof COLLABORATOR_KINDS)[number];

export function isCollaboratorKind(value: unknown): value is CollaboratorKind {
    return typeof value === 'string' && (COLLABORATOR_KINDS as readonly string[]).includes(value);
}

/** The role each kind holds (CHECK `WorkspaceMembership_collaborator_role`): a co-author writes, the others read. */
export const COLLABORATOR_ROLE: Readonly<Record<CollaboratorKind, 'EDITOR' | 'READER'>> = {
    CO_AUTHOR: 'EDITOR',
    EDITOR: 'READER',
    BETA_READER: 'READER',
};

// ─── Owner questions (D46), the conservative answer built ─────────────────

/** A beta reader reads its books; it neither reads nor writes comments. */
export const BETA_READER_MAY_COMMENT = false;
/** A co-author builds and downloads no export (the OWNER and full EDITORs do). */
export const CO_AUTHOR_MAY_EXPORT = false;
/** An editor question counts against the plan's monthly question meter, as every question an interview asks. */
export const EDITOR_QUESTIONS_COUNT_AGAINST_PLAN = true;
/** An invite redeemed by the wrong account is refused and stays usable by its own address (not burnt). */
export const INVITE_BURNS_ON_MISMATCH = false;
/** Share links, like collaborators, are the Pro plan's (`COLLABORATORS` feature). */
export const SHARE_LINKS_NEED_COLLABORATORS = true;
/** The read-only sample book cannot be shared. */
export const SAMPLE_BOOK_SHAREABLE = false;
/** No seat limit is enforced; the number of collaborators a workspace holds is bounded only by `COLLABORATORS_MAX`. */
export const COLLABORATORS_MAX = 50;
/** An invitation email carries no workspace name, book title or inviter's name (7.2's rule on author text in email). */
export const INVITE_EMAIL_NAMES_NOTHING = true;
/** What a shared bible shows: element names, kinds, summaries and fields; never relation notes or the map's sticky notes. */
export const SHARE_SHOWS_RELATION_NOTES = false;
export const SHARE_SHOWS_STICKY_NOTES = false;

// ─── Invitations ───────────────────────────────────────────────────────────

export const INVITE_TTL_DAYS_DEFAULT = 7;
export const INVITE_TTL_DAYS_MAX = 14;
export const INVITE_BOOKS_MAX = 20;
/** Pending invitations a workspace holds at once. */
export const INVITES_PENDING_MAX = 50;
export const INVITES_LIST_MAX = 100;

export const INVITE_REFUSALS = [
    'INVITE_NOT_FOUND',
    'INVITE_EXPIRED',
    'INVITE_REVOKED',
    'INVITE_USED',
    'INVITE_EMAIL_MISMATCH',
    'INVITE_BOOKS_GONE',
    'ALREADY_MEMBER',
    'WORKSPACE_GONE',
    'COLLABORATORS_FULL',
] as const;
export type InviteRefusal = (typeof INVITE_REFUSALS)[number];

// ─── Comments ──────────────────────────────────────────────────────────────

export const COMMENT_SUBJECT_TYPES = ['ELEMENT', 'RELATION', 'SCENE', 'PROPOSAL'] as const;
export type CommentSubjectType = (typeof COMMENT_SUBJECT_TYPES)[number];
export const COMMENT_BODY_MAX = 4000;
/** Threads a subject's panel reads at once (newest activity first; one more read to say it was cut). */
export const THREADS_PER_SUBJECT_MAX = 50;
export const COMMENTS_PER_THREAD_MAX = 200;
/** Threads listed on the book's comments page. */
export const THREADS_PER_BOOK_LIST_MAX = 100;

// ─── Editor questions ──────────────────────────────────────────────────────

export const EDITOR_QUESTION_STATUSES = ['QUEUED', 'ASKED', 'WITHDRAWN', 'REPEAT'] as const;
export type EditorQuestionStatus = (typeof EDITOR_QUESTION_STATUSES)[number];
export const EDITOR_QUESTION_TEXT_MAX = 500;
/** Questions waiting in one session's queue at once. */
export const EDITOR_QUEUE_MAX = 20;
/** The most a round asks of the queue; the rest wait for the next. */
export const EDITOR_QUESTIONS_PER_ROUND_MAX = 10;

// ─── Share links ───────────────────────────────────────────────────────────

export const SHARE_SUBJECTS = ['BIBLE', 'MAP'] as const;
export type ShareSubject = (typeof SHARE_SUBJECTS)[number];
export const SHARE_LINK_TTL_DAYS_DEFAULT = 7;
export const SHARE_LINK_TTL_DAYS_MAX = 30;
/** Live links a book holds at once. */
export const SHARE_LINKS_PER_BOOK_MAX = 20;
/** Elements a shared bible shows (one more read to say it was cut). */
export const SHARE_ELEMENTS_MAX = 500;
export const SHARE_REFUSALS = ['SHARE_NOT_FOUND', 'SHARE_EXPIRED', 'SHARE_REVOKED', 'SHARE_GONE'] as const;
export type ShareRefusal = (typeof SHARE_REFUSALS)[number];

// ─── Presence ──────────────────────────────────────────────────────────────

/** A viewer is "here" until this long after their last heartbeat. */
export const PRESENCE_TTL_MS = 45_000;
/** How often an open page says it is still open. */
export const PRESENCE_HEARTBEAT_MS = 20_000;
/** Viewers a subject lists (the rest are counted). */
export const PRESENCE_VIEWERS_MAX = 20;
