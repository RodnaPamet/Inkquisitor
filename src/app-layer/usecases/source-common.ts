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
 *
 * A COLLABORATOR (Phase 7.3, D46 answer 12) reaches its granted books' sources;
 * a CO-AUTHOR also READS the series library (`series.view`) — its sources, its
 * facts, and the series sources its books draw on — and never changes it: every
 * write to a series source asks `assertSeriesWritable` (`workspace.shared`, a
 * full member's): a decision made in bulk reaches only the sources
 * `decidableSourceIds` names, an interview asks a caller only about those, and
 * an interview answer decides a series fact only while its author is a full
 * member (`decideFactsFromRound`). An editor collaborator and a beta reader
 * reach no series source at all (404).
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { BookRepository } from '@/app-layer/repositories/book.repository';
import { bookInScope, isBookScoped } from '@/app-layer/policies/book-scope.policy';
import { BookSeriesSourceRepository, SourceLibraryRepository, SourceRepository, type SourceRow } from '@/app-layer/repositories/source.repository';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import { NotFoundError } from '@/lib/errors/types';
import { SOURCES_PER_LIBRARY_MAX } from '@/lib/sources/vocabulary';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { assertBookWritable } from './book-writability';

/** A library row read at most: its cap, with room for the superseded versions a library may still hold. */
export const LIBRARY_READ_MAX = SOURCES_PER_LIBRARY_MAX + 1;

/** A source the caller may reach (the header), or 404. */
export async function requireSource(db: PrismaTx, ctx: WorkspaceRequestContext, sourceId: string): Promise<SourceRow> {
    const source = await SourceRepository.find(db, ctx.workspaceId, sourceId);
    if (!source) throw new NotFoundError('Source not found.');
    // Phase 7.3 (D46): a collaborator reaches its granted books' sources, and the series library only to read it (a
    // co-author, `series.view`, answer 12). Out of reach is the same 404 as unknown.
    if (isBookScoped(ctx)) {
        const inGrantedBook = source.library.scope === 'BOOK' && !!source.library.bookId && bookInScope(ctx, source.library.bookId);
        const seriesRead = source.library.scope === 'SERIES' && ctx.permissions.series.view;
        if (!inGrantedBook && !seriesRead) throw new NotFoundError('Source not found.');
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

/**
 * Phase 7.3 (D46 answer 12): a write to a SERIES source (its ingestion, its removal, a decision on one of its facts) is
 * a change to the workspace's series library: a full member's alone (`workspace.shared`). A co-author reads it and is
 * refused here with the audited 403. A book's own source is the book's (its writability is `assertSourceWritable`).
 */
export async function assertSeriesWritable(ctx: WorkspaceRequestContext, source: Pick<SourceRow, 'library'>): Promise<void> {
    if (source.library.scope === 'SERIES') await assertPermission(ctx, 'workspace.shared');
}

/**
 * The same rule as `assertSeriesWritable`, asked as a value where a refusal only leaves the series sources out of a set
 * (no audit row): whether this caller may change the series library (`workspace.shared`, a full member's).
 */
export function mayChangeSeries(ctx: WorkspaceRequestContext): boolean {
    return ctx.permissions.workspace.shared;
}

/**
 * The sources of a book's set whose facts this caller may DECIDE (confirm, reject; from the Facts page in bulk, and the
 * source questions an interview asks it): the book's own library's, and the series sources only for a full member (D46
 * answer 12). A co-author draws on the series sources and reads their facts, but a decision on one is the series
 * library's, made for every book that draws on it, so it is left out here rather than written.
 */
export function decidableSourceIds(ctx: WorkspaceRequestContext, set: BookSourceSet): string[] {
    return mayChangeSeries(ctx) ? [...set.bookSourceIds, ...set.seriesSourceIds] : [...set.bookSourceIds];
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
    // Phase 7.3 (D46): a collaborator's context draws on the book's own library only, unless it may read the series
    // library (a co-author, answer 12): then on the series sources the book opted into, as a full member's does.
    if (isBookScoped(ctx) && !ctx.permissions.series.view) return { bookSourceIds: own.map((s) => s.id), seriesSourceIds: [] };
    const optedIds = await BookSeriesSourceRepository.listForBook(db, ctx.workspaceId, bookId, LIBRARY_READ_MAX);
    // An opt-in names a series source: re-read so a stale id never widens the set.
    const opted = await SourceRepository.listByIds(db, ctx.workspaceId, optedIds);
    return { bookSourceIds: own.map((s) => s.id), seriesSourceIds: opted.filter((s) => s.library.scope === 'SERIES').map((s) => s.id) };
}
