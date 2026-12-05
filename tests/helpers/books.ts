/**
 * A book details change through the real usecase, naming the version that stands (#82: every PATCH names its
 * `baseVersion`). For tests that change a book's details as a step towards something else; the version check itself
 * is tested against `updateBook` directly.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { getBook, updateBook, type BookView } from '@/app-layer/usecases/books';

export async function patchBook(ctx: WorkspaceRequestContext, bookId: string, input: Record<string, unknown>): Promise<BookView> {
    const { version } = await getBook(ctx, bookId);
    return updateBook(ctx, bookId, { ...input, baseVersion: version });
}
