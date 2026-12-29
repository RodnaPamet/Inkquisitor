/**
 * ACCOUNT EMAILS (Phase 7.2, D44): the welcome email, sent once to every new account.
 *
 * Sign-in is social only (owner decision 2026-12-10), so an account's address is proved by its provider when the
 * account is made: there is no confirmation link and no password reset, and nothing here mints a token.
 *
 *   enqueueAccountEmail   the request side: one `account-email` job naming the person and the kind (ids only). Never
 *                         fails its caller: a sign-up must not fail because the queue is down.
 *   runAccountEmail       the job: builds the email and sends it.
 *   getAccountEmailStatus Settings: the address, and whether this deployment sends email at all.
 *
 * `EMAILS=off` queues and sends nothing (the test suites; an install with no mail server).
 *
 * No account email carries a word an author wrote (`src/lib/email/templates.ts`), and no log line carries an address:
 * ids, kinds and codes.
 */
import { env } from '@/env';
import { capabilities } from '@/lib/edition';
import { enqueue } from '@/app-layer/jobs/queue';
import type { UserRequestContext } from '@/app-layer/context';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { emailBaseUrl } from '@/lib/email/links';
import { welcomeEmail } from '@/lib/email/templates';
import type { AccountEmailKind } from '@/lib/email/vocabulary';
import { ValidationError } from '@/lib/errors/types';
import { sendEmail, type EmailDelivery, type EmailMessage } from '@/lib/mailer';
import { logger } from '@/lib/observability/logger';
import { safeErrorMeta } from '@/lib/observability/safe-error';
import { UserRepository } from '@/app-layer/repositories/user.repository';

/** Whether this deployment sends email at all. */
export function emailsOn(): boolean {
    return capabilities().email && env.EMAILS !== 'off';
}

export interface AccountEmailDeps {
    /** Queue the job (tests: run it inline, or record it). */
    enqueue?: (payload: { userId: string; kind: AccountEmailKind }) => Promise<unknown>;
    send?: (msg: EmailMessage) => Promise<EmailDelivery>;
}

/** Queue an account email. Never throws; answers whether it was queued. */
export async function enqueueAccountEmail(userId: string, kind: AccountEmailKind, deps: AccountEmailDeps = {}): Promise<boolean> {
    if (!deps.enqueue && !emailsOn()) return false;
    try {
        await (deps.enqueue ?? ((payload) => enqueue('account-email', payload)))({ userId, kind });
        return true;
    } catch (err) {
        logger.warn('account-email.enqueue_failed', { component: 'account-email', userId, kind, ...safeErrorMeta(err) });
        return false;
    }
}

export type AccountEmailOutcome = 'SENT' | 'NOT_DELIVERED' | 'NO_ACCOUNT' | 'EMAILS_OFF';

/** The `account-email` job's work. A send that throws fails the job (the queue retries it). */
export async function runAccountEmail(payload: { userId: string; kind: AccountEmailKind }, deps: AccountEmailDeps = {}): Promise<AccountEmailOutcome> {
    if (!deps.send && !emailsOn()) return 'EMAILS_OFF';
    const send = deps.send ?? sendEmail;
    const user = await runWithoutRls({ reason: 'auth-identity' }, (db) => UserRepository.findContact(db, payload.userId));
    if (!user) return 'NO_ACCOUNT';
    const { delivered } = await send(welcomeEmail(user.email, { appUrl: `${emailBaseUrl()}/` }));
    logger.info('account-email.sent', { component: 'account-email', userId: user.id, kind: payload.kind, delivered });
    return delivered ? 'SENT' : 'NOT_DELIVERED';
}

export interface AccountEmailStatus {
    email: string;
    /** Whether this deployment sends email at all (`EMAILS`). */
    emailsOn: boolean;
}

export async function getAccountEmailStatus(ctx: UserRequestContext): Promise<AccountEmailStatus> {
    const user = await runWithoutRls({ reason: 'auth-identity' }, (db) => UserRepository.findContact(db, ctx.userId));
    if (!user) throw new ValidationError('The account was not found.', { reason: 'NO_ACCOUNT' });
    return { email: user.email, emailsOn: emailsOn() };
}
