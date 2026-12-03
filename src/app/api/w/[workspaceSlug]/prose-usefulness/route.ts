/**
 * GET /api/w/:workspaceSlug/prose-usefulness — the prose-check usefulness review (Phase 5.H-b, roadmap 5.H item 3;
 *     `workspace.manage`, OWNER; 404 unless `PROSE_REVIEW` is on): the sampled findings, the rubric's labels, the
 *     owner's overrules and the usefulness per rule.
 * PUT /api/w/:workspaceSlug/prose-usefulness — `{ key, label: USEFUL | NOT_USEFUL | null }`: overrule one finding, or
 *     clear its overrule (400 UNKNOWN_FINDING for a key not in the sample).
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { getProseUsefulnessReview, setProseUsefulnessOverrule } from '@/app-layer/usecases/prose-usefulness-review';

export const GET = withApiErrorHandling(requirePermission('workspace.manage', async (_req, _args, ctx) => NextResponse.json(await getProseUsefulnessReview(ctx))));

export const PUT = withApiErrorHandling(requirePermission('workspace.manage', async (req, _args, ctx) => NextResponse.json(await setProseUsefulnessOverrule(ctx, await readJsonBody(req)))));
