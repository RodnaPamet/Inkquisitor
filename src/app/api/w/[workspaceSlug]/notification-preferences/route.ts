/**
 * GET /api/w/:workspaceSlug/notification-preferences — the caller's choice for each notification kind here
 * PUT /api/w/:workspaceSlug/notification-preferences { kind, enabled } — turn one kind on or off (issue #110;
 *     `workspace.view`: a person's own choice; every kind is on until they turn it off).
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getNotificationPreferences, setNotificationPreference } from '@/app-layer/usecases/notifications';

type Params = { workspaceSlug: string };

export const GET = withApiErrorHandling(requirePermission<Params>('workspace.view', async (_req, _route, ctx) => NextResponse.json(await getNotificationPreferences(ctx))));

export const PUT = withApiErrorHandling(
    requirePermission<Params>('workspace.view', async (req, _route, ctx) => NextResponse.json(await setNotificationPreference(ctx, await readJsonBody(req)))),
);
