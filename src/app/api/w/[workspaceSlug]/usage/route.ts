/**
 * GET /api/w/:workspaceSlug/usage — the month's metered figures against the plan: questions generated and the
 * allowance, deep sessions, AI spend against the workspace's ceiling (`workspace.view`; Phase 7.1, D43). The interview
 * setup sheet shows them before a session starts.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getUsageMeter } from '@/app-layer/usecases/billing';

export const GET = withApiErrorHandling(
    requirePermission('workspace.view', async (_req, _args, ctx) => NextResponse.json(await getUsageMeter(ctx), { headers: { 'cache-control': 'no-store' } })),
);
