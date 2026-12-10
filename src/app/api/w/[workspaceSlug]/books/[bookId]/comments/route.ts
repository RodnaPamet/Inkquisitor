/**
 * GET  /api/w/:ws/books/:bookId/comments[?type=ELEMENT|RELATION|SCENE|PROPOSAL&id=…] — a subject's threads, or the
 *      book's (`comments.view`; Phase 7.3, D45). The query names ids and a code, never text.
 * POST /api/w/:ws/books/:bookId/comments { subject: { type, id }, body } — start a thread (`comments.write`).
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { CommentSubjectInput, CreateThreadInput } from '@/app-layer/schemas/collaboration';
import { createThread, listThreads } from '@/app-layer/usecases/comments';

type Params = { workspaceSlug: string; bookId: string };

export const GET = withApiErrorHandling(
    requirePermission<Params>('comments.view', async (req, { params }, ctx) => {
        const q = new URL(req.url).searchParams;
        const subject = q.has('type') || q.has('id') ? CommentSubjectInput.parse({ type: q.get('type'), id: q.get('id') }) : null;
        return NextResponse.json(await listThreads(ctx, params.bookId, subject));
    }),
);

export const POST = withApiErrorHandling(
    requirePermission<Params>('comments.write', async (req, { params }, ctx) => NextResponse.json({ thread: await createThread(ctx, params.bookId, CreateThreadInput.parse(await readJsonBody(req))) }, { status: 201 })),
);
