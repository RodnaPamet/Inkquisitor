/**
 * Email verification (Phase 7.2, D44): proving that the address an account was created with is its holder's.
 *
 *   issueEmailVerification(userId)   delete the person's earlier links (and any expired row), store SHA-256 of a
 *                                    fresh 256-bit token under `email-verify:<userId>`, answer the raw token for
 *                                    the email. Null for an account that is gone, already verified, or issued
 *                                    a link moments ago.
 *   consumeEmailVerification(raw, signedInUserId)
 *                                    single-use (the row is deleted by the statement that claims it), 24 hours, and
 *                                    ONLY for the signed-in account the link was issued to.
 *
 * WHY A SESSION IS REQUIRED. An account's address is typed by whoever signs up. If clicking the link alone verified
 * it, a stranger could register somebody else's address with a password of their own, and the address's real holder
 * — clicking the link in a welcome email they did receive — would turn it into a verified account the stranger can
 * still sign in to (and which a later Google sign-in LINKS rather than claims). So the link proves the mailbox, the
 * session proves the password, and both must be the same account. A mailbox holder with no password takes the
 * account over through "Forgot password", which verifies the address too and signs every session out.
 *
 * Adapted from inflect-compliance's `src/lib/auth/email-verification.ts` (token model and lifecycle; the session
 * binding, the user-keyed identifier and the delete-as-claim are Inkquisitor's).
 */
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { EMAIL_VERIFICATION_TOKEN_TTL_MS } from '@/lib/email/vocabulary';
import { generateRawToken, hashToken, rawTokenOf } from './account-tokens';

const IDENTIFIER_PREFIX = 'email-verify:';

export function verificationIdentifier(userId: string): string {
    return `${IDENTIFIER_PREFIX}${userId}`;
}

export interface IssuedVerification {
    rawToken: string;
    email: string;
    expires: Date;
}

/** A second link for one account is not issued sooner than this after the first (a resend clicked ten times is one email). */
export const EMAIL_VERIFICATION_REISSUE_GAP_MS = 2 * 60 * 1000;

export async function issueEmailVerification(userId: string, now: Date = new Date()): Promise<IssuedVerification | null> {
    return runWithoutRls({ reason: 'auth-identity' }, async (db) => {
        const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, email: true, emailVerified: true } });
        if (!user || user.emailVerified) return null;
        const identifier = verificationIdentifier(user.id);
        // The table has no creation time; a link's is its expiry less the lifetime.
        const recent = await db.verificationToken.findFirst({
            where: { identifier, expires: { gt: new Date(now.getTime() + EMAIL_VERIFICATION_TOKEN_TTL_MS - EMAIL_VERIFICATION_REISSUE_GAP_MS) } },
            select: { identifier: true },
        });
        if (recent) return null;
        const rawToken = generateRawToken();
        const expires = new Date(now.getTime() + EMAIL_VERIFICATION_TOKEN_TTL_MS);
        await db.$transaction([
            // A new link ends the old one; expired rows of anybody go with it (issuance is rare: no sweep job).
            db.verificationToken.deleteMany({ where: { OR: [{ identifier }, { expires: { lt: now } }] } }),
            db.verificationToken.create({ data: { identifier, token: hashToken(rawToken), expires } }),
        ]);
        return { rawToken, email: user.email, expires };
    });
}

/** A link that could not be sent is withdrawn, so the job's retry may issue another inside the reissue gap. */
export async function withdrawEmailVerification(userId: string): Promise<void> {
    await runWithoutRls({ reason: 'auth-identity' }, (db) => db.verificationToken.deleteMany({ where: { identifier: verificationIdentifier(userId) } }));
}

export type VerificationResult = { ok: true; userId: string; alreadyVerified: boolean } | { ok: false; reason: 'INVALID' | 'EXPIRED' | 'OTHER_ACCOUNT' };

/**
 * Verify the signed-in account's address with the link's token. A token of another account is refused WITHOUT being
 * spent (its own holder can still use it); an expired one is deleted; a valid one is deleted by the claim itself, so
 * two submissions of one link verify once.
 */
export async function consumeEmailVerification(rawTokenInput: unknown, signedInUserId: string, now: Date = new Date()): Promise<VerificationResult> {
    const raw = rawTokenOf(rawTokenInput);
    if (!raw) return { ok: false, reason: 'INVALID' };
    const token = hashToken(raw);
    return runWithoutRls({ reason: 'auth-identity' }, async (db) => {
        const record = await db.verificationToken.findUnique({ where: { token } });
        if (!record || !record.identifier.startsWith(IDENTIFIER_PREFIX)) return { ok: false, reason: 'INVALID' } as const;
        if (record.identifier !== verificationIdentifier(signedInUserId)) return { ok: false, reason: 'OTHER_ACCOUNT' } as const;
        if (record.expires.getTime() < now.getTime()) {
            await db.verificationToken.deleteMany({ where: { token } });
            return { ok: false, reason: 'EXPIRED' } as const;
        }
        const claimed = await db.verificationToken.deleteMany({ where: { token, expires: { gte: now } } });
        if (claimed.count !== 1) return { ok: false, reason: 'INVALID' } as const;
        const marked = await db.user.updateMany({ where: { id: signedInUserId, emailVerified: null }, data: { emailVerified: now } });
        return { ok: true, userId: signedInUserId, alreadyVerified: marked.count === 0 } as const;
    });
}
