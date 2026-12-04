/**
 * POST …/author-bio/draft — draft the bio from its answers `{ confirmWorstCaseMicroUsd }` (Phase 6.3, D40;
 *     `authorBio.edit`): the book materials' draft and refusals, over the bio's answers alone.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { MaterialDraftInput } from '@/app-layer/schemas/materials';
import { draftAuthorBio } from '@/app-layer/usecases/materials';

type Params = { workspaceSlug: string };

export const POST = withApiErrorHandling(requirePermission<Params>('authorBio.edit', async (req, _route, ctx) => NextResponse.json(await draftAuthorBio(ctx, MaterialDraftInput.parse(await readJsonBody(req))))));
