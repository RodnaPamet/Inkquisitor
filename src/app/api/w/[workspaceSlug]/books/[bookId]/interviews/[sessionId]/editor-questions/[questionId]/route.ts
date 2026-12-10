/** DELETE …/interviews/:sessionId/editor-questions/:questionId — withdraw a queued question (its writer, or the author; Phase 7.3, D46). */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { withdrawEditorQuestion } from '@/app-layer/usecases/editor-questions';

type Params = { workspaceSlug: string; bookId: string; sessionId: string; questionId: string };

export const DELETE = withApiErrorHandling(
    requirePermission<Params>('bible.view', async (_req, { params }, ctx) => NextResponse.json(await withdrawEditorQuestion(ctx, params.bookId, params.sessionId, params.questionId))),
);
