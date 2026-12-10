/**
 * POST  /api/w/:ws/books/:bookId/comments/threads/:threadId { body } — reply (`comments.write`; reopens a resolved thread).
 * PATCH /api/w/:ws/books/:bookId/comments/threads/:threadId { resolved } — resolve or reopen (`comments.resolve`).
 * Phase 7.3, D46.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { CommentBodyInput, ThreadStateInput } from '@/app-layer/schemas/collaboration';
import { addComment, setThreadResolved } from '@/app-layer/usecases/comments';

type Params = { workspaceSlug: string; bookId: string; threadId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('comments.write', async (req, { params }, ctx) =>
        NextResponse.json({ thread: await addComment(ctx, params.bookId, params.threadId, CommentBodyInput.parse(await readJsonBody(req)).body) }, { status: 201 }),
    ),
);

export const PATCH = withApiErrorHandling(
    requirePermission<Params>('comments.resolve', async (req, { params }, ctx) => NextResponse.json(await setThreadResolved(ctx, params.bookId, params.threadId, ThreadStateInput.parse(await readJsonBody(req)).resolved))),
);
