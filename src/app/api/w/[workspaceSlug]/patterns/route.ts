/**
 * GET /api/w/:workspaceSlug/patterns — the built-in story-pattern catalogue as the patterns page reads it (Phase 8.2,
 * D65; `patterns.view`, every member and collaborator; a 404 while PATTERNS is off). `{ state: 'NOT_PRESENT' }` when
 * no catalogue is committed, 503 CATALOGUE_NOT_MOUNTABLE naming each failure when it does not mount, the mounted
 * catalogue otherwise. Nothing here writes, calls a model or runs the engine.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getPatternsPage } from '@/app-layer/usecases/patterns-page';

export const GET = withApiErrorHandling(requirePermission('patterns.view', async (_req, _args, ctx) => NextResponse.json(await getPatternsPage(ctx), { headers: { 'cache-control': 'no-store' } })));
