/**
 * GET /api/w/:workspaceSlug/notifications — the caller's own in-app notifications here, newest first (issue #110;
 * `workspace.view`, every member and collaborator). Ids and codes are stored; the names shown are read live.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { listNotifications } from '@/app-layer/usecases/notifications';

type Params = { workspaceSlug: string };

export const GET = withApiErrorHandling(requirePermission<Params>('workspace.view', async (_req, _route, ctx) => NextResponse.json(await listNotifications(ctx))));
