/**
 * HOW LONG ENDED RECORDS ARE KEPT (owner decisions of 2026-12-12, issues #123 and #115).
 *
 * The daily `data-retention` job (`usecases/data-retention.ts`) deletes, by the DATABASE's clock:
 *
 *   WorkspaceInvite  `ENDED_INVITE_RETENTION_DAYS` after it ended — accepted, revoked or expired, whichever came first
 *                    (`LEAST(expiresAt, acceptedAt, revokedAt)`). An open invitation is never touched.
 *   ShareLink        `ENDED_SHARE_LINK_RETENTION_DAYS` after it ended — revoked or expired, whichever came first.
 *   UserSession      `ENDED_SESSION_RETENTION_DAYS` after it ended — revoked or expired. A live session is never
 *                    touched, and a deleted row reads as a revoked one (`verifySession`: missing → `SessionRevokedError`).
 *   StripeEvent      `STRIPE_EVENT_RETENTION_DAYS` after it was processed. The webhook refuses, unrecorded, any event
 *                    Stripe created more than `STRIPE_EVENT_MAX_AGE_DAYS` ago, so every event it still accepts is one
 *                    whose id is still held: a delivery after the id is gone can never be applied twice.
 *
 *   Notification     `NOTIFICATION_RETENTION_DAYS` after it was made, read or not (issue #110, owner decision 2026-12-18).
 *
 * `PurgedWorkspace` (an id and a date) is KEPT: it is the proof that a purge happened.
 *
 * The privacy policy (items i7, i8, i9 and i13) states these figures from these constants (`legalValues`), never as numbers of
 * its own. Client-safe: no imports.
 */

/** An invitation's row, after it was accepted, revoked or expired. */
export const ENDED_INVITE_RETENTION_DAYS = 30;
/** A share link's row, after it was revoked or expired. */
export const ENDED_SHARE_LINK_RETENTION_DAYS = 30;
/** A session's row (network address, browser description), after it was revoked or expired. */
export const ENDED_SESSION_RETENTION_DAYS = 90;
/** A processed Stripe event's id (the webhook's idempotency record). */
export const STRIPE_EVENT_RETENTION_DAYS = 90;
/** An in-app notification, read or not, after it was made (issue #110). */
export const NOTIFICATION_RETENTION_DAYS = 90;
/**
 * The oldest event the webhook still applies, by Stripe's own `created`. This bound sits well inside the id's
 * retention, so a held id always covers an accepted event (`tests/unit/platform/data-retention.test.ts` holds the
 * order). UNVERIFIED against Stripe's documentation: our understanding is that Stripe retries an automatic delivery
 * for up to three days and keeps events (and so resends them by hand) for thirty; if either is longer, this bound
 * still holds the guarantee, but it would refuse a genuine late delivery as TOO_OLD.
 */
export const STRIPE_EVENT_MAX_AGE_DAYS = 60;

/** Rows deleted per statement, and statements per table a run: a backlog is worked through over the following days. */
export const DATA_RETENTION_BATCH = 1_000;
export const DATA_RETENTION_BATCHES = 50;
/** Accounts asking for deletion with no membership left, read a page at a time (each deleted in its own transaction). */
export const ACCOUNT_PURGE_BATCH = 200;
/** Pages a run: up to 2,000 accounts a day, so a deletion is normally honoured at the next run. */
export const ACCOUNT_PURGE_PAGES = 10;
