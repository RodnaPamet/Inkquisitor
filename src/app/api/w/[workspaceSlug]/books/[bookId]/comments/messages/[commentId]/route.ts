/**
 * PATCH  /api/w/:ws/books/:bookId/comments/messages/:commentId { body } — edit one's own comment (`comments.write`).
 * DELETE /api/w/:ws/books/:bookId/comments/messages/:commentId — delete one's own comment, or (the workspace OWNER,
 * `comments.moderate`, asked by the usecase) anyone's; a thread left empty goes too. Phase 7.3, D46; owner decision
 * 2026-12-22.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { CommentBodyInput } from '@/app-layer/schemas/collaboration';
import { deleteComment, editComment } from '@/app-layer/usecases/comments';

type Params = { workspaceSlug: string; bookId: string; commentId: string };

export const PATCH = withApiErrorHandling(
    requirePermission<Params>('comments.write', async (req, { params }, ctx) => NextResponse.json(await editComment(ctx, params.bookId, params.commentId, CommentBodyInput.parse(await readJsonBody(req)).body))),
);

export const DELETE = withApiErrorHandling(requirePermission<Params>('comments.write', async (_req, { params }, ctx) => NextResponse.json(await deleteComment(ctx, params.bookId, params.commentId))));
