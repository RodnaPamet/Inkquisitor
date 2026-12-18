/**
 * GET /api/w/:workspaceSlug/notifications/unread-count — how many of the caller's notifications here are unread, up to
 * 99 ("99+" past it). The bell's poll (issue #110; `workspace.view`).
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { unreadNotificationCount } from '@/app-layer/usecases/notifications';

type Params = { workspaceSlug: string };

export const GET = withApiErrorHandling(requirePermission<Params>('workspace.view', async (_req, _route, ctx) => NextResponse.json(await unreadNotificationCount(ctx))));
