/**
 * PATCH  …/manuscript/chapters/:chapterId — rename `{ title }` (Phase 5.1, `bible.edit`).
 * DELETE …/manuscript/chapters/:chapterId — delete it and its scenes SOFTLY: they wait in Recently deleted for 30 days,
 *        restorable whole (`bible.edit`; the D36 addendum, decision D). A `confirmScenes` parameter is ignored.
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { readJsonBody } from '@/lib/http/json-body';
import { requirePermission } from '@/lib/security/permission-middleware';
import { deleteChapter, renameChapter } from '@/app-layer/usecases/manuscript';

type Params = { workspaceSlug: string; bookId: string; chapterId: string };

export const PATCH = withApiErrorHandling(
    requirePermission<Params>('bible.edit', async (req, { params }, ctx) => NextResponse.json({ outline: await renameChapter(ctx, params.bookId, params.chapterId, await readJsonBody(req)) })),
);

export const DELETE = withApiErrorHandling(
    requirePermission<Params>('bible.edit', async (_req, { params }, ctx) => NextResponse.json(await deleteChapter(ctx, params.bookId, params.chapterId))),
);
