/**
 * ACCOUNT EMAILS (Phase 7.2, D44): the welcome email (which asks a password sign-up to confirm its address), a fresh
 * confirmation link, and the password-reset link — and the two flows those links end in.
 *
 *   enqueueAccountEmail        the request side: one `account-email` job naming the person and the kind (ids only).
 *                              Never fails its caller: a sign-up or a "forgot password" must not fail because the
 *                              queue is down (the person can ask again from Settings or the sign-in page).
 *   runAccountEmail            the job: mints the link's token (so no raw token is ever in a job payload), builds the
 *                              email and sends it. A link is minted only when there is one to send.
 *   requestPasswordReset       "forgot password". Answers nothing: the route says the same 200 whether or not the
 *                              address has an account, and the work happens in the job.
 *   completePasswordReset      the link's page: the new password (policy, breach check), every session signed out.
 *   confirmEmailVerification   the link's page, signed in as the account the link was issued to.
 *   resendVerification         Settings' "send the link again".
 *
 * `EMAILS=off` queues and sends nothing (the test suites; an install with no mail server).
 *
 * No email here carries a word an author wrote (`src/lib/email/templates.ts`), and no log line carries an address or
 * a token: ids, kinds and codes.
 */
import { env } from '@/env';
import { enqueue } from '@/app-layer/jobs/queue';
import type { UserRequestContext } from '@/app-layer/context';
import { recordUserAuthEvent } from '@/lib/audit/user-auth-events';
import { normaliseEmail } from '@/lib/auth/credentials';
import { consumeEmailVerification, issueEmailVerification, withdrawEmailVerification } from '@/lib/auth/email-verification';
import { consumePasswordReset, issuePasswordReset, withdrawPasswordReset, type PasswordResetDeps } from '@/lib/auth/password-reset';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { resetPasswordUrl, verifyEmailUrl, emailBaseUrl } from '@/lib/email/links';
import { passwordResetEmail, verifyEmail, welcomeEmail } from '@/lib/email/templates';
import { EMAIL_VERIFICATION_TOKEN_TTL_MS, PASSWORD_RESET_TOKEN_TTL_MS, type AccountEmailKind } from '@/lib/email/vocabulary';
import { ValidationError } from '@/lib/errors/types';
import { sendEmail, type EmailDelivery, type EmailMessage } from '@/lib/mailer';
import { logger } from '@/lib/observability/logger';
import { safeErrorMeta } from '@/lib/observability/safe-error';
import { UserRepository } from '@/app-layer/repositories/user.repository';

/** Whether this deployment sends email at all. */
export function emailsOn(): boolean {
    return env.EMAILS !== 'off';
}

export interface AccountEmailDeps {
    /** Queue the job (tests: run it inline, or record it). */
    enqueue?: (payload: { userId: string; kind: AccountEmailKind }) => Promise<unknown>;
    send?: (msg: EmailMessage) => Promise<EmailDelivery>;
    now?: Date;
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

export type AccountEmailOutcome = 'SENT' | 'NOT_DELIVERED' | 'NOTHING_TO_SEND' | 'NO_ACCOUNT' | 'EMAILS_OFF';

/** The `account-email` job's work. A send that throws fails the job (the queue retries it). */
export async function runAccountEmail(payload: { userId: string; kind: AccountEmailKind }, deps: AccountEmailDeps = {}): Promise<AccountEmailOutcome> {
    if (!deps.send && !emailsOn()) return 'EMAILS_OFF';
    const now = deps.now ?? new Date();
    const send = deps.send ?? sendEmail;
    const user = await runWithoutRls({ reason: 'auth-identity' }, (db) => UserRepository.findContact(db, payload.userId));
    if (!user) return 'NO_ACCOUNT';

    let message: EmailMessage;
    if (payload.kind === 'PASSWORD_RESET') {
        const issued = await issuePasswordReset(user.id, now);
        if (!issued) return 'NOTHING_TO_SEND';
        message = passwordResetEmail(issued.email, { resetUrl: resetPasswordUrl(issued.rawToken), minutes: Math.round(PASSWORD_RESET_TOKEN_TTL_MS / 60_000) });
    } else {
        const issued = await issueEmailVerification(user.id, now);
        const hours = Math.round(EMAIL_VERIFICATION_TOKEN_TTL_MS / 3_600_000);
        if (payload.kind === 'VERIFY') {
            if (!issued) return 'NOTHING_TO_SEND';
            message = verifyEmail(issued.email, { verifyUrl: verifyEmailUrl(issued.rawToken), verifyHours: hours });
        } else {
            message = welcomeEmail(user.email, { appUrl: `${emailBaseUrl()}/`, verifyUrl: issued ? verifyEmailUrl(issued.rawToken) : null, verifyHours: hours });
        }
    }

    let delivered: boolean;
    try {
        ({ delivered } = await send(message));
    } catch (err) {
        // The link never left: withdraw it, so the queue's retry issues a fresh one rather than finding "sent recently".
        if (payload.kind === 'PASSWORD_RESET') await withdrawPasswordReset(user.id);
        else await withdrawEmailVerification(user.id);
        throw err;
    }
    if (payload.kind === 'PASSWORD_RESET') await recordUserAuthEvent({ userId: user.id, action: 'PASSWORD_RESET_REQUESTED', details: { delivered } });
    else if (payload.kind === 'VERIFY' || !user.emailVerified) await recordUserAuthEvent({ userId: user.id, action: 'EMAIL_VERIFICATION_SENT', details: { kind: payload.kind, delivered } });
    logger.info('account-email.sent', { component: 'account-email', userId: user.id, kind: payload.kind, delivered });
    return delivered ? 'SENT' : 'NOT_DELIVERED';
}

/**
 * "Forgot password": queue a reset link for the account this address names, if there is one with a password. Answers
 * nothing either way (the route's response is the same for every address).
 */
export async function requestPasswordReset(emailInput: string, deps: AccountEmailDeps = {}): Promise<void> {
    const email = normaliseEmail(emailInput);
    if (!email) return;
    const user = await runWithoutRls({ reason: 'auth-identity' }, (db) => UserRepository.findByEmail(db, email));
    if (!user || !user.passwordHash) return;
    await enqueueAccountEmail(user.id, 'PASSWORD_RESET', deps);
}

/** Set a new password with a reset link's token. A refusal is a 400 naming its reason (`PasswordResetRefusal`). */
export async function completePasswordReset(input: { token: string; password: string }, deps: PasswordResetDeps & { requestId?: string } = {}): Promise<void> {
    const result = await consumePasswordReset(input.token, input.password, deps);
    if (!result.ok) throw new ValidationError('The password could not be reset.', { reason: result.reason });
    await recordUserAuthEvent({ userId: result.userId, action: 'PASSWORD_RESET_COMPLETED', details: { sessionsRevoked: result.sessionsRevoked }, requestId: deps.requestId });
}

export interface AccountEmailStatus {
    email: string;
    verified: boolean;
    /** Whether this deployment sends email at all (`EMAILS`). */
    emailsOn: boolean;
}

export async function getAccountEmailStatus(ctx: UserRequestContext): Promise<AccountEmailStatus> {
    const user = await runWithoutRls({ reason: 'auth-identity' }, (db) => UserRepository.findContact(db, ctx.userId));
    if (!user) throw new ValidationError('The account was not found.', { reason: 'NO_ACCOUNT' });
    return { email: user.email, verified: user.emailVerified !== null, emailsOn: emailsOn() };
}

/** Confirm the signed-in account's address with the link's token (`VerificationResult`'s reasons on refusal). */
export async function confirmEmailVerification(ctx: UserRequestContext, token: unknown): Promise<{ verified: true }> {
    const result = await consumeEmailVerification(token, ctx.userId);
    if (!result.ok) throw new ValidationError('This link could not confirm your email address.', { reason: result.reason });
    if (!result.alreadyVerified) await recordUserAuthEvent({ userId: ctx.userId, action: 'EMAIL_VERIFIED', details: { method: 'link' }, requestId: ctx.requestId });
    return { verified: true };
}

/** Settings' "send the link again". */
export async function resendVerification(ctx: UserRequestContext, deps: AccountEmailDeps = {}): Promise<{ queued: boolean; verified: boolean }> {
    const status = await getAccountEmailStatus(ctx);
    if (status.verified) return { queued: false, verified: true };
    return { queued: await enqueueAccountEmail(ctx.userId, 'VERIFY', deps), verified: false };
}
