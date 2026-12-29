/**
 * Collaboration and sharing (Phase 7.3, decision D46): the codes, bounds and owner-decision constants. CLIENT-SAFE
 * (no server import), so pages and components read the same values the usecases enforce.
 *
 * Every OWNER QUESTION D46 raised is a named constant here, set to the owner's answer (2026-12-10), so changing one
 * is a reviewed one-line diff (the implementation note lists each with its answer).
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

// ─── Owner decisions (D46, answered 2026-12-10) ──────────────────────────

/** Answer 1: a beta reader reads and writes comments; resolving stays with co-authors and full members. */
export const BETA_READER_MAY_COMMENT = true;
/** Answer 5: a co-author builds and downloads every export kind of its granted books (`books.export`), never the workspace export. */
export const CO_AUTHOR_MAY_EXPORT = true;
/** Answer 11: only a co-author (of the collaborators) exports the bible's Markdown bundle and PDF (`bible.export`). */
export const CO_AUTHOR_MAY_EXPORT_BIBLE = true;
/** Answer 12: a co-author READS the series library (sources and facts, `series.view`); only full members change it. */
export const CO_AUTHOR_MAY_READ_SERIES = true;
/** Answer 9: an editor question counts against the plan's monthly question meter, as every question an interview asks. */
export const EDITOR_QUESTIONS_COUNT_AGAINST_PLAN = true;
/** Answer 9: an invite redeemed by the wrong account is refused and stays usable by its own address (not burnt). */
export const INVITE_BURNS_ON_MISMATCH = false;
/** Answer 2: share links are the Author and Pro plans' (their own plan feature, `SHARE_LINKS`), not Pro only. */
export const SHARE_LINKS_FEATURE = 'SHARE_LINKS' as const;
/** Answer 9: the read-only sample book cannot be shared. */
export const SAMPLE_BOOK_SHAREABLE = false;
/** Answer 4: no seat limit or seat price; the number of collaborators a workspace holds is bounded only by this. */
export const COLLABORATORS_MAX = 50;
/** Answer 6: the invitation email names its inviter (cleaned, `inviterNameForEmail`), and still no book title or workspace name. */
export const INVITE_EMAIL_NAMES_INVITER = true;
/** The longest inviter name an invitation email prints, in grapheme clusters (cut, never refused). */
export const INVITE_INVITER_NAME_MAX = 60;
/**
 * Answer 3: what a share shows is the author's choice PER LINK — two flags set when the link is made, both off by
 * default and stored on the link: a bible's (and a map's) relation notes, and a map's sticky notes.
 */
export const SHARE_INCLUDE_RELATION_NOTES_DEFAULT = false;
export const SHARE_INCLUDE_STICKY_NOTES_DEFAULT = false;
/** Answer 13: every open of a share link is COUNTED on the link (an atomic increment); nothing about the viewer is kept. */
export const SHARE_VIEWS_COUNTED = true;
/** Answer 10: a collaborator's lifecycle emails read only the books it was granted. */
export const LIFECYCLE_EMAILS_SCOPED_TO_GRANTS = true;
/** Answer 9: an invitee with no account signs in with a provider and gets a workspace of its own as well. */
export const INVITEE_GETS_OWN_WORKSPACE = true;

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
    /** #79: the signed-in account was deleted at its own request; the invitation stays open. */
    'ACCOUNT_GONE',
] as const;
export type InviteRefusal = (typeof INVITE_REFUSALS)[number];

// ─── Comments ──────────────────────────────────────────────────────────────

export const COMMENT_SUBJECT_TYPES = ['ELEMENT', 'RELATION', 'SCENE', 'PROPOSAL'] as const;
export type CommentSubjectType = (typeof COMMENT_SUBJECT_TYPES)[number];
export const COMMENT_BODY_MAX = 4000;
/** Threads a subject's panel reads at once (newest activity first; one more read to say it was cut). */
export const THREADS_PER_SUBJECT_MAX = 50;
/**
 * The comments a thread holds: a reply to a thread that holds this many is refused (409 `THREAD_FULL`, start a new
 * thread; the audit's A-7), and a thread shows at most its newest this many (one written before the cap may hold more).
 */
export const COMMENTS_PER_THREAD_MAX = 200;
/**
 * The comment threads a book holds (owner decision 2026-12-22, round 2): a new thread on a book that holds this many is
 * refused (409 `BOOK_THREADS_FULL`), counted under the book's own thread lock so two starting at once never pass it.
 * Every thread of the book counts, a recently deleted scene's too (they come back with its restore, and go with its
 * purge); a thread goes when its last comment is deleted, which makes room.
 */
export const COMMENT_THREADS_PER_BOOK_MAX = 500;
/** Threads listed on the book's comments page. */
export const THREADS_PER_BOOK_LIST_MAX = 100;
/**
 * Who deleted a comment, as its COMMENT_DELETED audit row records it (a code, never a name): its WRITER, or the
 * workspace's OWNER deleting somebody else's (owner decision 2026-12-22, round 2: `comments.moderate`).
 */
export const COMMENT_DELETED_AS = ['WRITER', 'OWNER'] as const;
export type CommentDeletedAs = (typeof COMMENT_DELETED_AS)[number];
/**
 * The comments ONE listing reads and decrypts, across all its threads (a subject's panel, the book's comments page; the
 * audit's A-7: a page of full threads was 20,100 rows, seconds of blocked event loop). Shared fairly
 * (`commentShares`): every thread is shown whole while they fit, and past it the longest are cut to their newest, each
 * saying so. One more a thread is read to say it was cut, so a listing reads at most this plus its thread count.
 */
export const COMMENTS_PER_LISTING_MAX = 1000;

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
/**
 * The kinds a shared bible leaves out (the 7.3 review): RESEARCH holds the author's notes and sources, STYLE their
 * house rules. Neither is the story, and both can hold what an author would not hand a stranger. A relation to an
 * element of one of these kinds is left out with it.
 */
export const SHARE_HIDDEN_KINDS = ['RESEARCH', 'STYLE'] as const;
/** Relations a shared bible lists, and a shared map's relation notes (one more read to say it was cut: a map may draw 1,500). */
export const SHARE_RELATIONS_MAX = 1000;
/** Sticky notes a shared map lists when its link includes them (one more read to say it was cut). */
export const SHARE_STICKY_NOTES_MAX = 200;
/**
 * The stored bytes of fields one opening of a link decrypts at most (audit A-115), the elements' and, for a link with
 * relation notes, the relations' each: measured before a field is read (`octet_length`, nothing decrypted), and past
 * it the rest is cut and said to be (`truncated`, `relationsTruncated`, `relationNotesTruncated`; the first element
 * or relation is shown whatever its size). The link is public, and a field may hold 100,000 characters: 500
 * elements' fields with no bound was the whole bible in memory. A summary and a note are bounded by their rows
 * (5,000 and 2,000 characters) and are not counted.
 */
export const SHARE_FIELD_BYTES_MAX = 4 * 1024 * 1024;
export const SHARE_REFUSALS = ['SHARE_NOT_FOUND', 'SHARE_EXPIRED', 'SHARE_REVOKED', 'SHARE_GONE', 'SHARE_MAP_NOT_KNOWN'] as const;
export type ShareRefusal = (typeof SHARE_REFUSALS)[number];

// ─── Presence ──────────────────────────────────────────────────────────────

/** A viewer is "here" until this long after their last heartbeat. */
export const PRESENCE_TTL_MS = 45_000;
/** How often an open page says it is still open. */
export const PRESENCE_HEARTBEAT_MS = 20_000;
/** Viewers a subject lists (the rest are counted). */
export const PRESENCE_VIEWERS_MAX = 20;
