/**
 * POST /api/w/:workspaceSlug/notifications/read { ids } | { all: true } — mark the caller's own notifications read
 * (issue #110; `workspace.view`). Another person's ids are left alone.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { markNotificationsRead } from '@/app-layer/usecases/notifications';

type Params = { workspaceSlug: string };

export const POST = withApiErrorHandling(requirePermission<Params>('workspace.view', async (req, _route, ctx) => NextResponse.json(await markNotificationsRead(ctx, await readJsonBody(req)))));
