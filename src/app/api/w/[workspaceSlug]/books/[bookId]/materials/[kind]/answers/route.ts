/**
 * PUT …/books/:bookId/materials/:kind/answers — save a material's answers `{ answers: [{ key, text }] }` (Phase 6.3,
 *     D40; `bible.edit`): each changed answer as its next revision (append-only); an empty text clears it. 400
 *     QUESTION_UNKNOWN / QUESTION_DUPLICATE; 409 ANSWER_REVISIONS_SPENT.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { MaterialAnswersInput } from '@/app-layer/schemas/materials';
import { saveMaterialAnswers } from '@/app-layer/usecases/materials';
import { kindOfSlug } from '@/lib/materials/vocabulary';

type Params = { workspaceSlug: string; bookId: string; kind: string };

export const PUT = withApiErrorHandling(
    requirePermission<Params>('bible.edit', async (req, { params }, ctx) =>
        NextResponse.json(await saveMaterialAnswers(ctx, params.bookId, kindOfSlug(params.kind) ?? '', MaterialAnswersInput.parse(await readJsonBody(req)))),
    ),
);
