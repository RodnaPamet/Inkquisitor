/**
 * GET /api/w/:workspaceSlug/operations/injection-redteam — the nightly Injection red-team switch's state and the
 *     workflow's newest runs (owner decisions, 2026-12-17). `workspace.manage`, and the workspace must be
 *     `OPERATOR_WORKSPACE_ID`'s: every other workspace is answered 404, as a missing page is.
 * PUT /api/w/:workspaceSlug/operations/injection-redteam — `{ enabled: boolean }`: switch the nightly on or off (the
 *     repository variable `INJECTION_REDTEAM_ENABLED`). Unchanged writes nothing; the answer is the value read again.
 *     The operator gate is asked BEFORE the body is read, so another workspace's OWNER gets the 404 whatever it sends
 *     (never a 400 or 413 that says the route exists).
 *
 * GitHub failures are 503 with `details.reason` TOKEN_NOT_CONFIGURED, GITHUB_UNAUTHORIZED, GITHUB_FORBIDDEN or
 * GITHUB_UNAVAILABLE; a change waiting on another is 409 SWITCH_BUSY, a lock that cannot be taken 503
 * LOCK_UNAVAILABLE (`src/app-layer/usecases/operations.ts`). A runs failure is `runsFailure` in a 200.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { assertOperator, getInjectionRedteam, setInjectionRedteam } from '@/app-layer/usecases/operations';

export const GET = withApiErrorHandling(
    requirePermission('workspace.manage', async (_req, _args, ctx) => NextResponse.json(await getInjectionRedteam(ctx), { headers: { 'cache-control': 'no-store' } })),
);

export const PUT = withApiErrorHandling(
    requirePermission('workspace.manage', async (req, _args, ctx) => {
        await assertOperator(ctx);
        return NextResponse.json(await setInjectionRedteam(ctx, await readJsonBody(req)), { headers: { 'cache-control': 'no-store' } });
    }),
);
