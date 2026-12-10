/**
 * POST /api/account/email-verification/confirm — confirm the signed-in person's address with a link's token (Phase 7.2, D44).
 * Self-service: `getUserCtx` requires a session, and the token counts only for the account it was sent to (a link
 * opened while signed in to another account is refused and stays usable).
 */
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { getUserCtx } from '@/app-layer/context';
import { confirmEmailVerification } from '@/app-layer/usecases/account-email';

const Body = z.object({ token: z.string().max(200) }).strict();

export const POST = withApiErrorHandling(async (req: NextRequest) => {
    const ctx = await getUserCtx(req);
    const body = Body.parse(await readJsonBody(req));
    return NextResponse.json(await confirmEmailVerification(ctx, body.token));
});
