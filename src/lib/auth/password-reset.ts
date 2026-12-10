/**
 * Password reset (Phase 7.2, D44): a link emailed to the account's address sets a new password.
 *
 *   issuePasswordReset(userId)            delete the person's earlier links (and expired rows), store SHA-256 of a
 *                                         fresh 256-bit token, answer the raw token for the email. Null for an
 *                                         account that is gone, has no password (a Google-only account has nothing
 *                                         to reset) or was issued a link less than `PASSWORD_RESET_REISSUE_GAP_MS`
 *                                         ago (a flood of requests sends one email, not a hundred).
 *   consumePasswordReset(raw, password)   the password policy and the breached-password check first (a refused
 *                                         password does not spend the link), then ONE transaction: claim the token
 *                                         (single-use: a conditional update on `usedAt IS NULL` and not expired), set
 *                                         the hash, bump `sessionVersion`, revoke every session, spend every other
 *                                         link, and mark the address verified (the link proved the mailbox).
 *
 * Every session is signed out, the resetter's included: a reset is what the holder of a mailbox does when somebody
 * else may know the password, and nobody stays signed in across it.
 *
 * Whether an address has an account is never answered here or by the route: `issuePasswordReset` is called by the
 * email job, after the route has already answered 200 either way.
 *
 * Adapted from inflect-compliance's `src/lib/auth/password-management.ts` (the reset half; the change-password half
 * is not carried). The claim, the hash swap and the revocation are one transaction here, the policy and the breach
 * check run inside rather than at the route, and a completed reset verifies the address.
 */
import { env } from '@/env';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { PASSWORD_RESET_TOKEN_TTL_MS } from '@/lib/email/vocabulary';
import { logger } from '@/lib/observability/logger';
import { checkPasswordAgainstHIBP, type BreachedPasswordCheckResult } from '@/lib/security/password-check';
import { generateRawToken, hashToken, rawTokenOf } from './account-tokens';
import { hashPassword, validatePasswordPolicy, type PasswordPolicyFailure } from './passwords';

/** A second link for one account is not issued sooner than this after the first. */
export const PASSWORD_RESET_REISSUE_GAP_MS = 2 * 60 * 1000;

export interface IssuedPasswordReset {
    rawToken: string;
    email: string;
    expiresAt: Date;
}

export async function issuePasswordReset(userId: string, now: Date = new Date()): Promise<IssuedPasswordReset | null> {
    return runWithoutRls({ reason: 'auth-identity' }, async (db) => {
        const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, email: true, passwordHash: true } });
        if (!user || !user.passwordHash) return null;
        const recent = await db.passwordResetToken.findFirst({
            where: { userId: user.id, createdAt: { gt: new Date(now.getTime() - PASSWORD_RESET_REISSUE_GAP_MS) } },
            select: { id: true },
        });
        if (recent) return null;
        const rawToken = generateRawToken();
        const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TOKEN_TTL_MS);
        await db.$transaction([
            db.passwordResetToken.deleteMany({ where: { OR: [{ userId: user.id }, { expiresAt: { lt: now } }] } }),
            db.passwordResetToken.create({ data: { userId: user.id, tokenHash: hashToken(rawToken), expiresAt, createdAt: now } }),
        ]);
        return { rawToken, email: user.email, expiresAt };
    });
}

/** A link that could not be sent is withdrawn, so the job's retry may issue another inside the reissue gap. */
export async function withdrawPasswordReset(userId: string): Promise<void> {
    await runWithoutRls({ reason: 'auth-identity' }, (db) => db.passwordResetToken.deleteMany({ where: { userId, usedAt: null } }));
}

export type PasswordResetRefusal = 'TOKEN_INVALID' | 'TOKEN_EXPIRED' | 'PASSWORD_EMPTY' | 'PASSWORD_TOO_SHORT' | 'PASSWORD_TOO_LONG' | 'PASSWORD_BREACHED';

const POLICY_REFUSAL: Record<PasswordPolicyFailure, PasswordResetRefusal> = {
    empty: 'PASSWORD_EMPTY',
    too_short: 'PASSWORD_TOO_SHORT',
    too_long: 'PASSWORD_TOO_LONG',
};

export type PasswordResetResult = { ok: true; userId: string; sessionsRevoked: number } | { ok: false; reason: PasswordResetRefusal };

export interface PasswordResetDeps {
    /** The breached-password check. Defaults to the HIBP range API; tests pass a stub. */
    breachCheck?: (password: string) => Promise<BreachedPasswordCheckResult>;
    now?: Date;
}

export async function consumePasswordReset(rawTokenInput: unknown, newPassword: string, deps: PasswordResetDeps = {}): Promise<PasswordResetResult> {
    const now = deps.now ?? new Date();
    const raw = rawTokenOf(rawTokenInput);
    if (!raw) return { ok: false, reason: 'TOKEN_INVALID' };
    const tokenHash = hashToken(raw);

    // The link first, unclaimed: a used or unknown link is refused before the password is judged, and a refused
    // password leaves a good link usable.
    const record = await runWithoutRls({ reason: 'auth-identity' }, (db) =>
        db.passwordResetToken.findUnique({ where: { tokenHash }, select: { id: true, userId: true, usedAt: true, expiresAt: true } }),
    );
    if (!record || record.usedAt) return { ok: false, reason: 'TOKEN_INVALID' };
    if (record.expiresAt.getTime() < now.getTime()) return { ok: false, reason: 'TOKEN_EXPIRED' };

    const policy = validatePasswordPolicy(newPassword);
    if (!policy.ok) return { ok: false, reason: POLICY_REFUSAL[policy.reason] };
    if (env.PASSWORD_BREACH_CHECK !== 'off') {
        const check = deps.breachCheck ?? ((pw: string) => checkPasswordAgainstHIBP(pw));
        const result = await check(newPassword);
        if (result.breached) return { ok: false, reason: 'PASSWORD_BREACHED' };
        // Fails open, as sign-up does: an outage at the breach list must not lock a person out of their account.
        if ('skipped' in result) logger.warn('password-reset.breach_check_skipped', { component: 'auth', reason: result.reason });
    }

    // bcrypt outside the transaction: its ~200 ms must not hold one open.
    const passwordHash = await hashPassword(newPassword);

    const revoked = await runWithoutRls({ reason: 'auth-identity' }, (db) =>
        db.$transaction(async (tx) => {
            const claim = await tx.passwordResetToken.updateMany({ where: { id: record.id, usedAt: null, expiresAt: { gte: now } }, data: { usedAt: now } });
            if (claim.count !== 1) return null;
            const user = await tx.user.findUnique({ where: { id: record.userId }, select: { emailVerified: true } });
            if (!user) return null;
            await tx.user.update({
                where: { id: record.userId },
                data: { passwordHash, sessionVersion: { increment: 1 }, ...(user.emailVerified ? {} : { emailVerified: now }) },
                select: { id: true },
            });
            const sessions = await tx.userSession.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: now, revokedReason: 'password-reset' } });
            await tx.passwordResetToken.updateMany({ where: { userId: record.userId, usedAt: null }, data: { usedAt: now } });
            // The address is proved now: an outstanding verification link has nothing left to do.
            await tx.verificationToken.deleteMany({ where: { identifier: `email-verify:${record.userId}` } });
            return sessions.count;
        }),
    );
    if (revoked === null) return { ok: false, reason: 'TOKEN_INVALID' };
    return { ok: true, userId: record.userId, sessionsRevoked: revoked };
}
