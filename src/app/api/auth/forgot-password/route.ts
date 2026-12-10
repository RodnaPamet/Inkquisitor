/**
 * POST /api/auth/forgot-password — ask for a password reset link (Phase 7.2, D44).
 *
 * Unauthenticated by design. ENUMERATION-SAFE: the answer is the same 202 for an address with an account, one without
 * and one whose account has no password; the link is minted and sent by a job, so nothing about the address shows in
 * the response. Bounded by the edge auth tier and `EMAIL_DISPATCH_LIMIT` (5 an hour per client address), and per
 * account by the reset's own reissue gap.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { EMAIL_DISPATCH_LIMIT } from '@/lib/security/rate-limit';
import { requestPasswordReset } from '@/app-layer/usecases/account-email';

const Body = z.object({ email: z.string().trim().email().max(254) }).strict();

export const POST = withApiErrorHandling(
    async (req: NextRequest) => {
        const body = Body.parse(await readJsonBody(req));
        await requestPasswordReset(body.email);
        return NextResponse.json({ accepted: true }, { status: 202 });
    },
    { rateLimit: { config: EMAIL_DISPATCH_LIMIT, scope: 'forgot-password' } },
);
