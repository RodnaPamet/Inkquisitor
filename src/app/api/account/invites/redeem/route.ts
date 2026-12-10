/**
 * POST /api/account/invites/redeem { token } — accept an invitation as the signed-in account (Phase 7.3, D45). The
 * token travels in the body (the invitation page read it from its URL's fragment), never in a URL. Only an account
 * whose provider-vouched address is the invited one may accept it.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { getUserCtx } from '@/app-layer/context';
import { RedeemInviteInput } from '@/app-layer/schemas/collaboration';
import { redeemInvite } from '@/app-layer/usecases/invites';

export const POST = withApiErrorHandling(async (req: NextRequest) => {
    const ctx = await getUserCtx(req);
    return NextResponse.json(await redeemInvite(ctx, RedeemInviteInput.parse(await readJsonBody(req)).token));
});
