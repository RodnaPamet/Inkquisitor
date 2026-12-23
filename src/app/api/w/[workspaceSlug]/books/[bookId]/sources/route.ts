/**
 * GET  …/books/:bookId/sources — the book's sources and the series sources it may draw on (Phase 4.0, `bible.view`).
 * POST …/books/:bookId/sources — where an upload was sent before owner decision 10: a 307 to `…/sources/upload`, the
 *      body unread (the final review). Kept for ONE release, for a page loaded before it, and removed in the next.
 *
 * An upload into the library is `POST …/sources/upload`, a path of its own the proxy does not run for (owner decision
 * 10): this read stays where the proxy charges it to the read tier. A page loaded before the upload moved there still
 * posts here, and without a POST it was answered an empty 405, which the page could only word as "That did not work"
 * on every attempt until it was reloaded. So the old POST answers a 307 (`movedUpload`), which keeps the method, the
 * file and its name header: the browser sends the upload again to its own path, where it is admitted and read as any
 * upload (`withSourceUpload`). Nothing of the body is read here. It sends on only for a live book the caller may reach
 * (`getBook`): a deleted, unknown or ungranted book is the 404 every route under it answers, never a 307 (the repair:
 * tests/integration/book-delete-purge.test.ts).
 */
import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { movedUpload } from '@/lib/sources/moved-upload';
import { SOURCES_API } from '@/lib/sources/api-client';
import { listBookSources } from '@/app-layer/usecases/source-library';
import { getBook } from '@/app-layer/usecases/books';

type Params = { workspaceSlug: string; bookId: string };

export const GET = withApiErrorHandling(requirePermission<Params>('bible.view', async (_req, { params }, ctx) => NextResponse.json(await listBookSources(ctx, params.bookId))));

export const POST = withApiErrorHandling(
    requirePermission<Params>('bible.edit', async (_req, { params }, ctx) => {
        await getBook(ctx, params.bookId);
        return movedUpload(SOURCES_API.upload({ slug: params.workspaceSlug, bookId: params.bookId }));
    }),
);
