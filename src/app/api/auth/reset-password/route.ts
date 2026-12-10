/**
 * POST /api/auth/reset-password — set a new password with a reset link's token (Phase 7.2, D44).
 *
 * Unauthenticated by design: the single-use, one-hour token (SHA-256 at rest) is the credential. The new password
 * passes the sign-up policy and the breach check; success revokes every session of the account. A refusal carries
 * `error.details.reason` (`PasswordResetRefusal`). Bounded by the edge auth tier and `LOGIN_LIMIT`.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { LOGIN_LIMIT } from '@/lib/security/rate-limit';
import { MAX_PASSWORD_LENGTH } from '@/lib/auth/password-limits';
import { completePasswordReset } from '@/app-layer/usecases/account-email';

const Body = z
    .object({
        token: z.string().max(200),
        // The policy (length, breach) is the usecase's, so its refusal carries a reason code.
        password: z.string().max(MAX_PASSWORD_LENGTH * 4),
    })
    .strict();

export const POST = withApiErrorHandling(
    async (req: NextRequest) => {
        const body = Body.parse(await readJsonBody(req));
        await completePasswordReset(body, { requestId: req.headers.get('x-request-id') ?? undefined });
        return NextResponse.json({ reset: true });
    },
    { rateLimit: { config: LOGIN_LIMIT, scope: 'reset-password' } },
);
