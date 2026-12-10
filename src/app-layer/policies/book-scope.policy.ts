/**
 * The book scope (Phase 7.3, decision D45): a COLLABORATOR reaches only the books its membership was granted.
 *
 * A context's `bookScope` is null (or absent) for a full member and for a job acting for the workspace, and the exact
 * list of granted books for a collaborator; an EMPTY list reaches no book (zero is never "everything"). A book out of
 * scope is the SAME 404 as a book that does not exist, so a collaborator cannot probe which ids the workspace holds.
 *
 * Asked at three places, each a seam every path crosses:
 *   - `getWorkspaceCtx`, for every route whose URL names a `bookId` (before the handler runs);
 *   - `requireBook` / `requireBookUnderWritabilityLock` / `requireBookForPage` / `requireSource` and the book list,
 *     the usecases' own lookups (the second line, and the one a page reaches);
 *   - every workspace-wide read is behind `workspace.shared`, which no collaborator holds.
 *
 * `tests/integration/collaboration-isolation.test.ts` calls every book route as a collaborator scoped to one book with
 * another book's ids, and every readable route of its own book, looking for the other book's text.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { NotFoundError } from '@/lib/errors/types';

type Scoped = Pick<WorkspaceRequestContext, 'bookScope'>;

/** Whether the context may reach the book. */
export function bookInScope(ctx: Scoped, bookId: string): boolean {
    return ctx.bookScope === null || ctx.bookScope === undefined || ctx.bookScope.includes(bookId);
}

/** Refuse a book out of scope with the 404 a missing book gets. */
export function assertBookInScope(ctx: Scoped, bookId: string): void {
    if (!bookInScope(ctx, bookId)) throw new NotFoundError('Book not found.');
}

/** True for a context limited to some books (a collaborator). */
export function isBookScoped(ctx: Scoped): boolean {
    return ctx.bookScope !== null && ctx.bookScope !== undefined;
}

/** The ids of `bookIds` the context may reach, in their order. */
export function booksInScope<T extends { id: string }>(ctx: Scoped, books: readonly T[]): T[] {
    return isBookScoped(ctx) ? books.filter((b) => bookInScope(ctx, b.id)) : [...books];
}
