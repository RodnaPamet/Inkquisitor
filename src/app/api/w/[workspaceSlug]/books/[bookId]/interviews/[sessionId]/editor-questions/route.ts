/**
 * GET  …/interviews/:sessionId/editor-questions — the session's editor questions (the author, and a collaborator who
 *      may ask; Phase 7.3, D45).
 * POST …/interviews/:sessionId/editor-questions { elementId, fieldKey, text } — queue one (`interview.ask`).
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { QueueEditorQuestionInput } from '@/app-layer/schemas/collaboration';
import { listEditorQuestions, queueEditorQuestion } from '@/app-layer/usecases/editor-questions';

type Params = { workspaceSlug: string; bookId: string; sessionId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('bible.view', async (_req, { params }, ctx) => NextResponse.json(await listEditorQuestions(ctx, params.bookId, params.sessionId))));

export const POST = withApiErrorHandling(
    requirePermission<Params>('interview.ask', async (req, { params }, ctx) =>
        NextResponse.json({ question: await queueEditorQuestion(ctx, params.bookId, params.sessionId, QueueEditorQuestionInput.parse(await readJsonBody(req))) }, { status: 201 }),
    ),
);
