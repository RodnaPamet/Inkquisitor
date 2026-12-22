/**
 * GET …/series/sources — the workspace's series library (Phase 4.0, D26, `bible.view`).
 *
 * An upload into it is `POST …/series/sources/upload`, a path of its own the proxy does not run for (owner decision
 * 10): this read stays where the proxy charges it to the read tier.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { listSeriesSources } from '@/app-layer/usecases/source-library';

type Params = { workspaceSlug: string };

export const GET = withApiErrorHandling(requirePermission<Params>('bible.view', async (_req, _route, ctx) => NextResponse.json(await listSeriesSources(ctx))));
