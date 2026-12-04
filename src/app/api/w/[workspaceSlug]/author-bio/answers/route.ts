/**
 * PUT …/author-bio/answers — save the bio's answers `{ answers: [{ key, text }] }` (Phase 6.3, D40; `authorBio.edit`,
 *     the OWNER or an EDITOR): each changed answer as its next revision. Personal data: encrypted, never logged.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { MaterialAnswersInput } from '@/app-layer/schemas/materials';
import { saveAuthorBioAnswers } from '@/app-layer/usecases/materials';

type Params = { workspaceSlug: string };

export const PUT = withApiErrorHandling(requirePermission<Params>('authorBio.edit', async (req, _route, ctx) => NextResponse.json(await saveAuthorBioAnswers(ctx, MaterialAnswersInput.parse(await readJsonBody(req))))));
