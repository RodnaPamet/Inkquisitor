/**
 * LIFECYCLE EMAILS (Phase 7.2, D44): the session reminder and the weekly progress note.
 *
 *   runLifecycleEmailDispatch   the hourly `lifecycle-email-dispatch` job (payload `{}`).
 *     1. DISCOVERY, across workspaces, ids only, under the closed bypass `lifecycle-email-discovery`: the live
 *        workspaces in id order from the job's round-robin cursor (`JobCursor`, `fromCursor`), a bounded number a
 *        tick, so every workspace is reached within ⌈workspaces ÷ `LIFECYCLE_WORKSPACES_PER_TICK`⌉ hours.
 *     2. Each workspace through `servedWorkspace` (one workspace's failure is logged with a code, counted and
 *        skipped). A PAGE of its members is read (`LIFECYCLE_MEMBERS_PER_TICK`, in id order from the workspace's
 *        own member cursor, so a larger workspace is served page by page, every member in turn, the cut logged and
 *        counted: issue #106 item 2), and their choices first (`email-preferences`; every address is proved by its
 *        sign-in provider, so the opt-in alone decides):
 *        a member who receives neither category costs the workspace nothing more. For the rest, inside the
 *        workspace's context: the LEDGER FIRST — a week already holding a row is not counted again (issue #106 item
 *        1) — then a WEEKLY note is due when last week (Monday to Monday, UTC) holds any activity of theirs, and a
 *        week that holds none is recorded as such (SKIPPED, NO_ACTIVITY) once it can no longer change
 *        (`LIFECYCLE_WEEK_SETTLE_MS`), so it is counted once, not every hour of the week; a REMINDER is due when their last SAVE of any kind (an answer, a bible, relation, scene, note or
 *        card version, a map save, a material edit; never the sample book's; else the day they joined) is between
 *        `REMINDER_IDLE_DAYS` and `REMINDER_GIVE_UP_DAYS` old. Each due email is CLAIMED in the ledger
 *        (`LifecycleEmail`, unique per member, category and period — a reminder's period is the idle stretch, so
 *        an idle member is reminded once, not every hour) and only a claim this tick made is queued.
 *     3. Rows still QUEUED from an earlier tick (their job was lost) are queued again.
 *
 *   runLifecycleEmail           the `lifecycle-email` job (payload: the workspace and the ledger row, ids only).
 *     Reads everything again as it stands NOW — the membership, the choice, the activity —
 *     and skips with a recorded reason when any no longer holds (unsubscribed since, active again, nothing to
 *     report). The row is settled SENT by a conditional update BEFORE the send (so two workers send once, and a
 *     crash after it sends nothing twice); a send that throws marks it FAILED. Nothing retries a failed send: a
 *     missed reminder is better than a repeated one.
 *
 * WHAT THE EMAIL CARRIES (rule 4): counts, a number of days, and for a reminder the bible's own kind and field
 * labels and THE ELEMENT'S NAME (owner decision 2026-12-10: the only author text any email carries; read here, at
 * send time, by id — never in the job's payload or a log line). No title, no summary, no answer; the link is the
 * deployment's root. See `templates.ts`.
 *
 * A COLLABORATOR'S EMAILS (Phase 7.3, D46 answer 10) are scoped to the books granted to them: the reminder's topic and
 * element name come only from those books, and the weekly note counts only their rows there. A full member's are
 * unchanged. The idle clock is the member's own saves wherever they are (dates only, nothing named), read in the job's
 * own scope by the dispatcher and the send alike, so the two date an idle stretch the same way. A collaborator whose
 * workspace's plan no longer includes collaborators is refused everything, reads included (D46): the dispatcher claims
 * nothing for them, and the send asks again (`memberMayStillAct`) for a row claimed before the downgrade.
 *
 * THE AUDIT TRAIL says what happened, never more: LIFECYCLE_EMAIL_SEND_STARTED when the row is settled SENT (before the
 * send, so a crash after it is still on the trail), then LIFECYCLE_EMAIL_SENT once the provider took it, or
 * LIFECYCLE_EMAIL_NOT_DELIVERED (its reason, as the ledger records it) in the same transaction as the ledger's correction.
 *
 * `EMAILS=off` dispatches and sends nothing.
 */
import { memberScope } from '@/app-layer/member-context';
import { logEvent } from '@/app-layer/events/audit';
import { enqueue } from '@/app-layer/jobs/queue';
import { servedWorkspace } from '@/app-layer/jobs/workspace-isolation';
import { BibleElementRepository, BibleFieldRepository } from '@/app-layer/repositories/bible.repository';
import { BookRepository } from '@/app-layer/repositories/book.repository';
import { JobCursorRepository, fromCursor, lifecycleMembersCursorName } from '@/app-layer/repositories/job-cursor.repository';
import { LifecycleDiscoveryRepository, LifecycleEmailRepository, lifecycleBookScope } from '@/app-layer/repositories/lifecycle-email.repository';
import { mediumOf } from '@/lib/bible/kinds';
import { getTemplate } from '@/lib/bible/templates';
import { runInWorkspaceContext, runWithoutRls, type PrismaTx, jobScope } from '@/lib/db/rls-middleware';
import { unsubscribeLinks } from '@/lib/email/links';
import { hasProgress, sessionReminderEmail, weeklyProgressEmail, type ReminderTopic } from '@/lib/email/templates';
import {
    EMAIL_CATEGORY_DEFAULTS,
    LIFECYCLE_EMAIL_CATEGORIES,
    idlePeriodKey,
    isLifecycleEmailCategory,
    lastFullWeek,
    reminderDue,
    weekRangeOf,
    wholeDaysBetween,
    type LifecycleEmailCategory,
    type LifecycleEmailReason,
} from '@/lib/email/vocabulary';
import { sendEmail, type EmailDelivery, type EmailMessage } from '@/lib/mailer';
import { logger } from '@/lib/observability/logger';
import { safeErrorMeta } from '@/lib/observability/safe-error';
import { nextTopic } from '@/lib/onboarding/next-topic';
import { emailsOn } from './account-email';
import { memberMayStillAct } from './entitlements';

/** Workspaces visited at most a tick. */
export const LIFECYCLE_WORKSPACES_PER_TICK = 200;
/**
 * Members considered at most a workspace A TICK (issue #106 item 2). A workspace with more is served a page a visit, in
 * membership id order from its own cursor (`lifecycleMembersCursorName`), wrapping to the start once the last page is
 * served: every member is reached within ⌈members ÷ this⌉ + 1 visits, and the cut is logged and counted, never silent.
 */
export const LIFECYCLE_MEMBERS_PER_TICK = 50;
/**
 * How long after a week ends its "nothing to report" is recorded (issue #106 item 1). A counted row's `createdAt` is
 * NOT its commit time: Prisma 7 computes `@default(now())` in the WRITING process when it builds the statement (the
 * query interpreter's `now` generator, a `new Date()` per query, `@prisma/client/runtime/client.js`), and a raw insert
 * that leans on the column's database default gets the transaction's start. Either way a save stamped 23:59:59 Sunday
 * can commit, and become visible to this count, up to its transaction's length later. The longest transaction that
 * writes a counted row is an import's, 120 s (`IMPORT_TX_TIMEOUT_MS` in bible-import.ts, and manuscript-import.ts's own);
 * every other that writes one is shorter. So the margin holds while it exceeds that length plus the skew between the writer's
 * clock and this dispatcher's (`deps.now`, the worker's clock): on one host the web tier and the worker read the same
 * kernel clock, and split across hosts they rely on NTP, milliseconds. Fifteen minutes is about seven times the
 * longest writer; a writer allowed longer than this margin must widen it. It is compared with the PROCESS clock, not
 * the database's, because the stamps it guards are the processes' own (the database clock would be a third clock).
 * Past the margin a week found empty is recorded as such rather than counted again every hour.
 */
export const LIFECYCLE_WEEK_SETTLE_MS = 15 * 60 * 1000;
/** Lost rows queued again at most a workspace a tick. */
export const LIFECYCLE_REQUEUE_MAX = 20;
/** A row QUEUED this long was lost by its job. */
export const LIFECYCLE_QUEUED_STALE_MS = 2 * 60 * 60 * 1000;
export const LIFECYCLE_CURSOR = 'lifecycle-email-dispatch';

export interface LifecycleDeps {
    now?: Date;
    enqueue?: (payload: { workspaceId: string; emailId: string }) => Promise<unknown>;
    send?: (msg: EmailMessage) => Promise<EmailDelivery>;
    /** Tests: the workspaces a tick may visit (their own), so a shared database's other tenants are left alone. */
    onlyWorkspaces?: ReadonlySet<string>;
}

export interface LifecycleDispatchResult {
    workspaces: number;
    failedWorkspaces: number;
    /** Workspaces whose members did not all fit this tick: served a page, the rest from their cursor next visit. */
    membersContinued: number;
    claimed: number;
    requeued: number;
    queued: number;
    enqueueFailed: number;
}

interface Recipient {
    userId: string;
    categories: Set<LifecycleEmailCategory>;
}

/** Each member's standing as a recipient: the categories they receive. */
async function recipientsOf(userIds: readonly string[]): Promise<Map<string, Recipient>> {
    if (userIds.length === 0) return new Map();
    return runWithoutRls({ reason: 'email-preferences' }, async (db) => {
        const users = await db.user.findMany({ where: { id: { in: [...userIds] } }, select: { id: true }, take: userIds.length });
        const prefs = await db.emailPreference.findMany({
            where: { userId: { in: [...userIds] } },
            select: { userId: true, category: true, subscribed: true },
            take: userIds.length * LIFECYCLE_EMAIL_CATEGORIES.length,
        });
        const chosen = new Map(prefs.map((p) => [`${p.userId}\u0000${p.category}`, p.subscribed]));
        const out = new Map<string, Recipient>();
        for (const u of users) {
            const categories = new Set(LIFECYCLE_EMAIL_CATEGORIES.filter((c) => chosen.get(`${u.id}\u0000${c}`) ?? EMAIL_CATEGORY_DEFAULTS[c]));
            out.set(u.id, { userId: u.id, categories });
        }
        return out;
    });
}

function receives(r: Recipient | undefined): r is Recipient {
    return !!r && r.categories.size > 0;
}

/**
 * The member's idle clock (owner decision 2026-12-10): their newest SAVE of any kind here — an answer, a bible or
 * relation version, a scene, note or card version, a map save, a material answer or version — never the sample
 * book's; else the day they joined. `saved` says which it was (the email's wording: nobody who has saved nothing
 * is told about a last time).
 */
async function lastActivity(db: PrismaTx, workspaceId: string, member: { userId: string; createdAt: Date }): Promise<{ last: Date; saved: boolean }> {
    const at = await LifecycleEmailRepository.lastSaveAt(db, workspaceId, member.userId);
    return { last: at ?? member.createdAt, saved: at !== null };
}

/** One workspace's part of a tick. */
export interface WorkspaceDispatch {
    /** Ledger rows to queue: claimed now, or lost earlier. */
    claimed: string[];
    requeued: string[];
    /** True when the workspace held more members than this tick took: the rest are served from its cursor next visit. */
    membersContinued: boolean;
}

/**
 * One workspace's part of a tick: a page of its members from its cursor (issue #106 item 2), and for each who receives
 * a category, the LEDGER FIRST (issue #106 item 1): a week already in the ledger — an email claimed, or a week found
 * empty and recorded so — is not counted again; only a week with no row is counted, once.
 */
export async function dispatchWorkspace(workspaceId: string, now: Date): Promise<WorkspaceDispatch> {
    const scope = jobScope(workspaceId);
    const cursorName = lifecycleMembersCursorName(workspaceId);
    const after = await runWithoutRls({ reason: 'lifecycle-email-discovery' }, (db) => JobCursorRepository.read(db, cursorName));
    // One past the page: a workspace with more members than a tick takes is a fact this tick holds.
    const read = await runInWorkspaceContext(scope, (db) => LifecycleEmailRepository.membersAfter(db, workspaceId, after, LIFECYCLE_MEMBERS_PER_TICK + 1));
    const membersContinued = read.length > LIFECYCLE_MEMBERS_PER_TICK;
    const members = read.slice(0, LIFECYCLE_MEMBERS_PER_TICK);
    const recipients = await recipientsOf(members.map((m) => m.userId));
    const week = lastFullWeek(now);
    const weekSettled = now.getTime() >= week.to.getTime() + LIFECYCLE_WEEK_SETTLE_MS;
    const result = await runInWorkspaceContext(scope, async (db) => {
        const claimed: string[] = [];
        // A collaborator whose workspace's plan no longer includes collaborators is refused everything, reads included
        // (D46): nothing is claimed for them. `memberMayStillAct` is asked once a kind a page (a full member costs no
        // query); the send asks it again for a row claimed before a downgrade.
        const mayActByKind = new Map<string | null, boolean>();
        const served: typeof members = [];
        for (const member of members) {
            if (!receives(recipients.get(member.userId))) continue;
            const kind = member.collaboratorKind;
            if (!mayActByKind.has(kind)) mayActByKind.set(kind, await memberMayStillAct(db, { workspaceId, collaboratorKind: kind }));
            if (mayActByKind.get(kind)) served.push(member);
        }
        // The ledger first: a week already holding a row for a member (an email, or nothing to report) is not counted again.
        const weekClaimed = await LifecycleEmailRepository.claimedFor(db, workspaceId, served.map((m) => m.userId), week.periodKey);
        for (const member of served) {
            const r = recipients.get(member.userId);
            if (!receives(r)) continue;
            if (r.categories.has('WEEKLY_PROGRESS') && !weekClaimed.has(`${member.userId}\u0000WEEKLY_PROGRESS`)) {
                const key = { workspaceId, userId: member.userId, category: 'WEEKLY_PROGRESS' as const, periodKey: week.periodKey };
                if (hasProgress(await LifecycleEmailRepository.progress(db, workspaceId, member.userId, week.from, week.to, lifecycleBookScope(member)))) {
                    const id = await LifecycleEmailRepository.claim(db, key);
                    if (id) claimed.push(id);
                } else if (weekSettled) {
                    // Nothing to report, and the week can no longer change: recorded, so the next 167 ticks count nothing.
                    await LifecycleEmailRepository.recordNothingToReport(db, key, now);
                }
            }
            if (r.categories.has('SESSION_REMINDER')) {
                const { last } = await lastActivity(db, workspaceId, member);
                if (reminderDue(last, now)) {
                    const id = await LifecycleEmailRepository.claim(db, { workspaceId, userId: member.userId, category: 'SESSION_REMINDER', periodKey: idlePeriodKey(last) });
                    if (id) claimed.push(id);
                }
            }
        }
        const lost = await LifecycleEmailRepository.listQueuedBefore(db, workspaceId, new Date(now.getTime() - LIFECYCLE_QUEUED_STALE_MS), LIFECYCLE_REQUEUE_MAX);
        return { claimed, requeued: lost.map((l) => l.id), membersContinued };
    });
    // The member cursor moves after the claims committed: past the last member served when the page was cut, back to the
    // start (the row removed) once the last page was served. A failure before here serves the same page again, and a
    // claim is idempotent (the ledger's unique key).
    if (membersContinued) {
        const last = members[members.length - 1].id;
        await runWithoutRls({ reason: 'lifecycle-email-discovery' }, (db) => JobCursorRepository.save(db, cursorName, last));
        logger.info('lifecycle-email.members_continued', { component: 'lifecycle-email', workspaceId, served: members.length });
    } else if (after !== '') {
        await runWithoutRls({ reason: 'lifecycle-email-discovery' }, (db) => JobCursorRepository.deleteNamed(db, [cursorName]));
    }
    return result;
}

export async function runLifecycleEmailDispatch(deps: LifecycleDeps = {}): Promise<LifecycleDispatchResult> {
    const result: LifecycleDispatchResult = { workspaces: 0, failedWorkspaces: 0, membersContinued: 0, claimed: 0, requeued: 0, queued: 0, enqueueFailed: 0 };
    if (!deps.enqueue && !emailsOn()) return result;
    const now = deps.now ?? new Date();
    const queue = deps.enqueue ?? ((payload: { workspaceId: string; emailId: string }) => enqueue('lifecycle-email', payload));

    const found = await runWithoutRls({ reason: 'lifecycle-email-discovery' }, async (db) => {
        const cursor = await JobCursorRepository.read(db, LIFECYCLE_CURSOR);
        return fromCursor(
            cursor,
            LIFECYCLE_WORKSPACES_PER_TICK,
            (c, take) => LifecycleDiscoveryRepository.after(db, c, take),
            (c, take) => LifecycleDiscoveryRepository.upTo(db, c, take),
        );
    });
    const visit = deps.onlyWorkspaces ? found.items.filter((w) => deps.onlyWorkspaces!.has(w.workspaceId)) : found.items;

    for (const { workspaceId } of visit) {
        result.workspaces++;
        const served = await servedWorkspace('lifecycle-email-dispatch', { workspaceId }, () => dispatchWorkspace(workspaceId, now));
        if (!served) {
            result.failedWorkspaces++;
            continue;
        }
        result.claimed += served.claimed.length;
        result.requeued += served.requeued.length;
        if (served.membersContinued) result.membersContinued++;
        for (const emailId of [...served.claimed, ...served.requeued]) {
            try {
                await queue({ workspaceId, emailId });
                result.queued++;
            } catch (err) {
                // The row stays QUEUED: a later tick queues it again (`LIFECYCLE_QUEUED_STALE_MS`).
                result.enqueueFailed++;
                logger.warn('lifecycle-email.enqueue_failed', { component: 'lifecycle-email', workspaceId, emailId, ...safeErrorMeta(err) });
            }
        }
    }
    // The cursor moves to the last workspace this tick REACHED (never past one it did not).
    if (found.items.length > 0) await runWithoutRls({ reason: 'lifecycle-email-discovery' }, (db) => JobCursorRepository.save(db, LIFECYCLE_CURSOR, found.next));
    logger.info('lifecycle-email.dispatch_done', { component: 'lifecycle-email', ...result });
    return result;
}

export type LifecycleSendOutcome = 'SENT' | 'GONE' | 'ALREADY_SETTLED' | LifecycleEmailReason;

/**
 * What a reminder names. `bookScope` (Phase 7.3, D46 answer 10): a collaborator's reminder reads only the books
 * granted to them — never another book's labels, and never another book's element NAME — and null (a full member)
 * reads every book, as before.
 */
async function topicOf(db: PrismaTx, workspaceId: string, bookScope: readonly string[] | null): Promise<ReminderTopic | null> {
    // The most recently updated book the member reaches, never the sample book (the product's content, not theirs to
    // be reminded of): a workspace holds one live sample at most, so one row more than the books asked for always
    // holds an own book when there is one.
    if (bookScope !== null && bookScope.length === 0) return null;
    const book = (await BookRepository.list(db, workspaceId, bookScope === null ? 2 : bookScope.length + 1, bookScope)).find((b) => !b.sample);
    if (!book) return null;
    const topic = nextTopic({
        medium: mediumOf(book.medium),
        counts: await BibleElementRepository.countByKind(db, workspaceId, book.id),
        filled: await BibleFieldRepository.filledKeysByKind(db, workspaceId, book.id),
        template: getTemplate,
    });
    if (!topic) return null;
    // The element the reminder names (owner decision 2026-12-10): read here, at send time, by the workspace's own
    // context; its name goes into the email and nowhere else — no payload, no log line, no audit detail.
    const element = await BibleElementRepository.firstWithoutField(db, workspaceId, book.id, topic.kind, topic.fieldKey);
    return { kindLabel: topic.kindLabel, fieldLabel: topic.fieldLabel, elementName: element?.name ?? null };
}

/** The `lifecycle-email` job's work. Never throws for a condition of the row: every ending is a recorded outcome. */
export async function runLifecycleEmail(payload: { workspaceId: string; emailId: string }, deps: LifecycleDeps = {}): Promise<LifecycleSendOutcome> {
    const now = deps.now ?? new Date();
    const { workspaceId } = payload;
    const scope = jobScope(workspaceId);
    // A workspace deleted since the row was queued is sent nothing (its jobs are removed at deletion; this is the
    // job that was already running, or one queued in the same moment). The row goes with the workspace's purge.
    const live = await runWithoutRls({ reason: 'lifecycle-email-discovery' }, (db) => LifecycleEmailRepository.workspaceIsLive(db, workspaceId));
    if (!live) return 'GONE';
    const row = await runInWorkspaceContext(scope, (db) => LifecycleEmailRepository.find(db, workspaceId, payload.emailId));
    if (!row) return 'GONE';
    if (row.status !== 'QUEUED') return 'ALREADY_SETTLED';
    if (!isLifecycleEmailCategory(row.category)) return 'GONE';
    const category = row.category;

    const skip = async (reason: LifecycleEmailReason): Promise<LifecycleSendOutcome> => {
        await runInWorkspaceContext(scope, (db) => LifecycleEmailRepository.settle(db, workspaceId, row.id, { status: 'SKIPPED', reason }, now));
        logger.info('lifecycle-email.skipped', { component: 'lifecycle-email', workspaceId, emailId: row.id, category, reason });
        return reason;
    };
    if (!deps.send && !emailsOn()) return skip('EMAILS_OFF');

    const contact = await runWithoutRls({ reason: 'email-preferences' }, async (db) => {
        const user = await db.user.findUnique({ where: { id: row.userId }, select: { id: true, email: true } });
        if (!user) return null;
        const pref = await db.emailPreference.findUnique({ where: { userId_category: { userId: user.id, category } }, select: { subscribed: true } });
        return { email: user.email, subscribed: pref?.subscribed ?? EMAIL_CATEGORY_DEFAULTS[category] };
    });
    if (!contact) return skip('NOT_A_MEMBER');
    if (!contact.subscribed) return skip('UNSUBSCRIBED');

    const links = unsubscribeLinks(row.userId, category);
    // The membership as it stands, read in the job's own scope with the idle clock (dates only): the dispatcher read the
    // clock in this scope when it claimed the row, so the send dates the stretch as the claim did — never narrowed to a
    // collaborator's current grants, which would date it by an older save and skip a reminder that is due.
    const standing = await runInWorkspaceContext(scope, async (db) => {
        const member = await LifecycleEmailRepository.membership(db, workspaceId, row.userId);
        // A collaborator whose workspace's plan dropped collaborators since the claim is refused everything, reads
        // included (D46): treated as gone, as every job that acts for a member treats it.
        if (!member || !(await memberMayStillAct(db, { workspaceId, collaboratorKind: member.collaboratorKind }))) return null;
        return { member, clock: category === 'SESSION_REMINDER' ? await lastActivity(db, workspaceId, member) : null };
    });
    if (!standing) return skip('NOT_A_MEMBER');
    const { member, clock } = standing;
    // What the email reads (a topic's element name, the week's counts) is read AS THE MEMBER, in their own book scope
    // (issue #111): a collaborator's reminder can only name an element of a book it was granted, whatever the query.
    const asMember = memberScope({ requestId: scope.requestId, userId: row.userId, workspaceId }, member);
    const built = await runInWorkspaceContext(asMember, async (db): Promise<EmailMessage | LifecycleEmailReason> => {
        if (category === 'WEEKLY_PROGRESS') {
            const range = weekRangeOf(row.periodKey);
            if (!range) return 'NO_ACTIVITY';
            const progress = await LifecycleEmailRepository.progress(db, workspaceId, row.userId, range.from, range.to, lifecycleBookScope(member));
            return hasProgress(progress) ? weeklyProgressEmail(contact.email, { progress, links }) : 'NO_ACTIVITY';
        }
        // They saved something since this was queued (or the stretch is another one): no reminder for a stretch that ended.
        if (!clock || idlePeriodKey(clock.last) !== row.periodKey || !reminderDue(clock.last, now)) return 'ACTIVE_AGAIN';
        return sessionReminderEmail(contact.email, { idleDays: wholeDaysBetween(clock.last, now), since: clock.saved ? 'SAVED' : 'JOINED', topic: await topicOf(db, workspaceId, lifecycleBookScope(member)), links });
    });
    if (typeof built === 'string') return skip(built);

    const audited = { category, periodKey: row.periodKey, userId: row.userId };
    // The claim: SENT before the send, so nothing is ever sent twice. The trail records that the send STARTED, not that
    // it was sent: what the provider then did is recorded below.
    const mine = await runInWorkspaceContext(scope, async (db) => {
        if (!(await LifecycleEmailRepository.settle(db, workspaceId, row.id, { status: 'SENT' }, now))) return false;
        await logEvent(scope, { action: 'LIFECYCLE_EMAIL_SEND_STARTED', entityType: 'LifecycleEmail', entityId: row.id, details: audited }, { db, actorType: 'SYSTEM' });
        return true;
    });
    if (!mine) return 'ALREADY_SETTLED';
    // A send that reached nobody after all: the ledger is corrected and the trail says so, in one transaction, so neither
    // ever says SENT for a dropped email.
    const notDelivered = (outcome: { status: 'FAILED'; reason: 'SEND_FAILED' } | { status: 'SKIPPED'; reason: 'NOT_DELIVERED' }) =>
        runInWorkspaceContext(scope, async (db) => {
            await LifecycleEmailRepository.unsend(db, workspaceId, row.id, outcome, now);
            await logEvent(scope, { action: 'LIFECYCLE_EMAIL_NOT_DELIVERED', entityType: 'LifecycleEmail', entityId: row.id, details: { ...audited, reason: outcome.reason } }, { db, actorType: 'SYSTEM' });
        });
    let delivery: EmailDelivery;
    try {
        delivery = await (deps.send ?? sendEmail)(built);
    } catch (err) {
        logger.warn('lifecycle-email.send_failed', { component: 'lifecycle-email', workspaceId, emailId: row.id, category, ...safeErrorMeta(err) });
        await notDelivered({ status: 'FAILED', reason: 'SEND_FAILED' });
        return 'SEND_FAILED';
    }
    if (!delivery.delivered) {
        // The console sink: nobody received it.
        await notDelivered({ status: 'SKIPPED', reason: 'NOT_DELIVERED' });
        return 'NOT_DELIVERED';
    }
    await logEvent(scope, { action: 'LIFECYCLE_EMAIL_SENT', entityType: 'LifecycleEmail', entityId: row.id, details: audited }, { actorType: 'SYSTEM' });
    logger.info('lifecycle-email.sent', { component: 'lifecycle-email', workspaceId, emailId: row.id, category });
    return 'SENT';
}
