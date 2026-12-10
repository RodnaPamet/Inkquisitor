/**
 * GET /api/account/email-preferences — the signed-in person's lifecycle email choices, their address and whether this deployment sends email
 * PUT /api/account/email-preferences — turn one category on or off
 * Self-service (Phase 7.2, D44): `getUserCtx` requires a session and the usecases read and write only that person's rows.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { getUserCtx } from '@/app-layer/context';
import { getAccountEmailStatus } from '@/app-layer/usecases/account-email';
import { getEmailPreferences, setEmailPreference } from '@/app-layer/usecases/email-preferences';

export const GET = withApiErrorHandling(async (req: NextRequest) => {
    const ctx = await getUserCtx(req);
    return NextResponse.json({ ...(await getEmailPreferences(ctx)), account: await getAccountEmailStatus(ctx) });
});

export const PUT = withApiErrorHandling(async (req: NextRequest) => {
    const ctx = await getUserCtx(req);
    return NextResponse.json(await setEmailPreference(ctx, await readJsonBody(req)));
});
