/**
 * POST   …/books/:bookId/continuity/explanations/dismissals — dismiss one subject's explanation of the nightly check
 *        `{ subjectKey, contentKey }` (reasoning roadmap I4.H; `bible.edit`), the explanation the page showed. It stays
 *        hidden while later nights explain the same pairs. 404 EXPLANATION_NOT_FOUND when the subject has none, 409
 *        EXPLANATION_CHANGED when a night has replaced it since.
 * DELETE …/books/:bookId/continuity/explanations/dismissals — show every dismissed explanation of the book again.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { clearContinuityExplanationDismissals, dismissContinuityExplanation } from '@/app-layer/usecases/continuity';

type Params = { workspaceSlug: string; bookId: string };

export const POST = withApiErrorHandling(requirePermission<Params>('bible.edit', async (req, { params }, ctx) => NextResponse.json(await dismissContinuityExplanation(ctx, params.bookId, await readJsonBody(req)))));

export const DELETE = withApiErrorHandling(requirePermission<Params>('bible.edit', async (_req, { params }, ctx) => NextResponse.json(await clearContinuityExplanationDismissals(ctx, params.bookId))));
