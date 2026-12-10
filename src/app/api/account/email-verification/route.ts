/**
 * POST /api/account/email-verification — send the signed-in person a new link to confirm their address (Phase 7.2, D44).
 * Self-service: `getUserCtx` requires a session. Bounded by `EMAIL_DISPATCH_LIMIT` and the link's own reissue gap.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { EMAIL_DISPATCH_LIMIT } from '@/lib/security/rate-limit';
import { getUserCtx } from '@/app-layer/context';
import { resendVerification } from '@/app-layer/usecases/account-email';

export const POST = withApiErrorHandling(
    async (req: NextRequest) => {
        const ctx = await getUserCtx(req);
        return NextResponse.json(await resendVerification(ctx), { status: 202 });
    },
    { rateLimit: { config: EMAIL_DISPATCH_LIMIT, scope: 'email-verification' } },
);
