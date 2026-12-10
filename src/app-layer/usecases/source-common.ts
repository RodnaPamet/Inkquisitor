/**
 * What every source usecase shares (Phase 4.0): finding a source the caller
 * may reach, and which sources a book draws on.
 *
 * A BOOK library's source is reached only while its book is live (a deleted
 * book's sources answer 404, as everything under a deleted book does). The
 * series library's sources are reached by anyone in the workspace who may read
 * the bible. A book DRAWS ON its own library's sources and the series sources
 * it opted into (D26) — and on nothing else: no other book's library, no
 * series source it did not choose, nothing of another workspace (RLS).
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { BookRepository } from '@/app-layer/repositories/book.repository';
import { bookInScope, isBookScoped } from '@/app-layer/policies/book-scope.policy';
import { BookSeriesSourceRepository, SourceLibraryRepository, SourceRepository, type SourceRow } from '@/app-layer/repositories/source.repository';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import { NotFoundError } from '@/lib/errors/types';
import { SOURCES_PER_LIBRARY_MAX } from '@/lib/sources/vocabulary';
import { assertBookWritable } from './book-writability';

/** A library row read at most: its cap, with room for the superseded versions a library may still hold. */
export const LIBRARY_READ_MAX = SOURCES_PER_LIBRARY_MAX + 1;

/** A source the caller may reach (the header), or 404. */
export async function requireSource(db: PrismaTx, ctx: WorkspaceRequestContext, sourceId: string): Promise<SourceRow> {
    const source = await SourceRepository.find(db, ctx.workspaceId, sourceId);
    if (!source) throw new NotFoundError('Source not found.');
    // Phase 7.3 (D46): a collaborator reaches its granted books' sources and never the workspace's series library.
    if (isBookScoped(ctx) && (source.library.scope !== 'BOOK' || !source.library.bookId || !bookInScope(ctx, source.library.bookId))) {
        throw new NotFoundError('Source not found.');
    }
    if (source.library.scope === 'BOOK') {
        const book = source.library.bookId ? await BookRepository.find(db, ctx.workspaceId, source.library.bookId) : null;
        if (!book) throw new NotFoundError('Source not found.');
    }
    return source;
}

/**
 * The 7.1 review (#97): a write to a BOOK library's source (its ingestion, its removal, a decision on one of its
 * facts) is a write to that book, so it asks the book's writability first in its transaction. A series source belongs
 * to no book and is never read-only. The source's library never changes, so reading it before the seam's lock is safe.
 */
export async function assertSourceWritable(db: PrismaTx, ctx: WorkspaceRequestContext, sourceId: string): Promise<void> {
    const source = await SourceRepository.find(db, ctx.workspaceId, sourceId);
    if (source?.library.scope === 'BOOK' && source.library.bookId) await assertBookWritable(db, ctx, source.library.bookId);
}

export interface BookSourceSet {
    /** The book's own library's sources. */
    bookSourceIds: string[];
    /** The series sources the book opted into. */
    seriesSourceIds: string[];
}

/** The sources a book draws on (the header). The book must already be known live. */
export async function bookSourceSet(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string): Promise<BookSourceSet> {
    const library = await SourceLibraryRepository.findForBook(db, ctx.workspaceId, bookId);
    const own = library ? await SourceRepository.listForLibrary(db, ctx.workspaceId, library.id, LIBRARY_READ_MAX) : [];
    // Phase 7.3 (D46): a collaborator's context draws on the book's own library only: the series library is the
    // workspace's (owner question: whether a collaborator should see the series sources its book opted into).
    if (isBookScoped(ctx)) return { bookSourceIds: own.map((s) => s.id), seriesSourceIds: [] };
    const optedIds = await BookSeriesSourceRepository.listForBook(db, ctx.workspaceId, bookId, LIBRARY_READ_MAX);
    // An opt-in names a series source: re-read so a stale id never widens the set.
    const opted = await SourceRepository.listByIds(db, ctx.workspaceId, optedIds);
    return { bookSourceIds: own.map((s) => s.id), seriesSourceIds: opted.filter((s) => s.library.scope === 'SERIES').map((s) => s.id) };
}
