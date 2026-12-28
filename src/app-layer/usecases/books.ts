/**
 * Books: list, read, create, change, delete (Phase 1.1).
 *
 * Every call asks its permission of the context first (`bible.view` to read,
 * `bible.edit` to write; `assertPermission` audits a refusal), then runs inside
 * `runInWorkspaceContext` as app_user under the workspace's row-level
 * security. Author text is sanitised here before it is stored
 * (`requiredLine` / `optionalLine` / `optionalBlock`, over
 * `sanitizePlainText`); the logline and the pen name are encrypted at rest by the extension.
 * Every change writes an audit row in the same transaction, carrying ids and
 * counts only.
 *
 * DELETING A BOOK IS SOFT (Phase 1.H), and the workspace's OWNER's alone
 * (`books.delete`): `deleteBook` sets `deletedAt`, which hides the book from
 * every list and makes every route under it a 404 (`requireBook` reads live
 * books only). For `BOOK_RESTORE_DAYS` (30) the OWNER may list it
 * (`listDeletedBooks`) and bring it back (`restoreBook`), whole; after that
 * the daily `book-purge` job (`book-purge.ts`) deletes it and everything in
 * it — elements, fields, relations, the version history (the append-only
 * trigger admits a version's deletion only once its book is gone) and its
 * vectors.
 */
import { bookIdsIn } from '@/lib/db/book-scope';
import { EmbeddingBackfillRepository } from '@/app-layer/repositories/embedding-backfill.repository';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { BookRepository, type BookWrite } from '@/app-layer/repositories/book.repository';
import {
    BOOK_LABEL_MAX,
    BOOK_LOGLINE_MAX,
    BOOK_PEN_NAME_MAX,
    BOOK_TITLE_MAX,
    BookCreateInput,
    BookPatchInput,
    type BookUpdateInput,
} from '@/app-layer/schemas/bible';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { env } from '@/env';
import { mediumOf, type ProjectMedium } from '@/lib/bible/kinds';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors/types';
import { GAME_NOT_AVAILABLE, gameSwitchOn } from '@/lib/game/switch';
import { restorableUntil, restoreCutoff } from '@/lib/bible/book-retention';
import { optionalBlock, optionalLine, requireBook, requiredLine } from './bible-common';
import { assertWithinLimit } from './entitlements';
import { requireWritableBook } from './book-writability';

export interface BookView {
    id: string;
    title: string;
    /** 12.1 (D74): a book or a game, chosen when the project is made and never changed. */
    medium: ProjectMedium;
    logline: string | null;
    /** The author's name as published (6.2): the byline of every export; null prints the OWNER's account name. */
    penName: string | null;
    genre: string | null;
    audience: string | null;
    targetLength: number | null;
    stage: string;
    /** The book details' version (6.H-a, #82): a PATCH names it as `baseVersion`. */
    version: number;
    /** Phase 7.2 (D44): the sample book, labelled wherever a book is named. */
    sample: boolean;
    createdAt: string;
    updatedAt: string;
}

type BookRow = Awaited<ReturnType<typeof BookRepository.find>> & object;

export function toView(b: BookRow): BookView {
    return {
        id: b.id,
        title: b.title,
        medium: mediumOf(b.medium),
        logline: b.logline,
        penName: b.penName,
        genre: b.genre,
        audience: b.audience,
        targetLength: b.targetLength,
        stage: b.stage,
        version: b.version,
        sample: b.sample,
        createdAt: b.createdAt.toISOString(),
        updatedAt: b.updatedAt.toISOString(),
    };
}

/** The sanitised write: each text value through the plain-text sanitiser, bounds checked after. (The bundle import applies book.md through it too.) */
export function bookWrite(input: BookUpdateInput): BookWrite {
    return {
        ...(input.title !== undefined ? { title: requiredLine(input.title, BOOK_TITLE_MAX, 'Title') } : {}),
        ...(input.logline !== undefined ? { logline: optionalBlock(input.logline, BOOK_LOGLINE_MAX, 'Logline') } : {}),
        ...(input.penName !== undefined ? { penName: optionalLine(input.penName, BOOK_PEN_NAME_MAX, 'Pen name') } : {}),
        ...(input.genre !== undefined ? { genre: optionalLine(input.genre, BOOK_LABEL_MAX, 'Genre') } : {}),
        ...(input.audience !== undefined ? { audience: optionalLine(input.audience, BOOK_LABEL_MAX, 'Audience') } : {}),
        ...(input.targetLength !== undefined ? { targetLength: input.targetLength } : {}),
        ...(input.stage !== undefined ? { stage: input.stage } : {}),
    };
}

/** Books listed at most; the list reads one more, so a cut list says so (`truncated`). */
export const BOOK_LIST_MAX = 200;

export interface BookListView {
    books: BookView[];
    /** True when the workspace holds more live books than the list shows (the most recently updated `BOOK_LIST_MAX`). */
    truncated: boolean;
}

export async function listBooks(ctx: WorkspaceRequestContext): Promise<BookListView> {
    await assertPermission(ctx, 'bible.view');
    // Phase 7.3 (D46): a collaborator lists only its granted books (asked in the query, never cut from a longer read).
    const rows = await runInWorkspaceContext(ctx, (db) => BookRepository.list(db, ctx.workspaceId, BOOK_LIST_MAX + 1, bookIdsIn(ctx.bookScope)));
    return { books: rows.slice(0, BOOK_LIST_MAX).map(toView), truncated: rows.length > BOOK_LIST_MAX };
}

export async function getBook(ctx: WorkspaceRequestContext, bookId: string): Promise<BookView> {
    await assertPermission(ctx, 'bible.view');
    return toView(await runInWorkspaceContext(ctx, (db) => requireBook(db, ctx, bookId)));
}

/** The details a game does not have (12.1): a printed book's length and the name on its cover. */
export const GAME_DETAIL_NOT_AVAILABLE = 'GAME_DETAIL_NOT_AVAILABLE';

/** Refuse a value for a detail a game does not have; clearing one (null) changes nothing and passes. */
function assertDetailsOfMedium(medium: ProjectMedium, input: BookUpdateInput): void {
    if (medium !== 'GAME') return;
    const fields = (['penName', 'targetLength'] as const).filter((k) => input[k] !== undefined && input[k] !== null);
    if (fields.length > 0) throw new ValidationError('A game has no pen name and no target length.', { reason: GAME_DETAIL_NOT_AVAILABLE, fields });
}

/**
 * Make a book, or a game (12.1, D74) where the GAME switch is on (`src/lib/game/switch.ts`): off, a game is refused 403
 * `GAME_NOT_AVAILABLE` and nothing is written, while one made before stays open. Either takes one place of the plan's
 * book limit.
 */
export async function createBook(ctx: WorkspaceRequestContext, input: unknown): Promise<BookView> {
    await assertPermission(ctx, 'books.create');
    const { medium, ...details } = BookCreateInput.parse(input);
    if (medium === 'GAME' && !gameSwitchOn(env.GAME)) throw new ForbiddenError('A game cannot be made here yet.', { reason: GAME_NOT_AVAILABLE });
    assertDetailsOfMedium(medium, details);
    const data = bookWrite(details) as BookWrite & { title: string };
    return runInWorkspaceContext(ctx, async (db) => {
        // Phase 7.1 (D43): the plan's book limit, counted under the workspace's book lock.
        await BookRepository.lockBookCount(db, ctx.workspaceId);
        await assertWithinLimit(db, ctx, 'BOOKS', await BookRepository.countLive(db, ctx.workspaceId));
        const book = await BookRepository.create(db, ctx.workspaceId, data, { medium });
        await logEvent(ctx, { action: 'BOOK_CREATED', entityType: 'Book', entityId: book.id, details: { stage: book.stage, medium: book.medium } }, { db });
        return toView(book);
    });
}

/** What of `data` differs from the book as stored (the PATCH and the bundle import write only that). */
export function bookDetailsChanges(data: BookWrite, current: BookRow): BookWrite {
    const out: BookWrite = {};
    for (const k of Object.keys(data) as Array<keyof BookWrite>) {
        if (data[k] !== current[k]) Object.assign(out, { [k]: data[k] });
    }
    return out;
}

/**
 * Change a book's details (Phase 6.H-a, #82). The request names `baseVersion`; under the book details' lock
 * (`book-details:<bookId>`) a newer version refuses it 409 `VERSION_CONFLICT` with `currentVersion`, writing nothing.
 * Only what differs is written, and a change bumps the version; a PATCH that changes nothing writes nothing.
 */
export async function updateBook(ctx: WorkspaceRequestContext, bookId: string, input: unknown): Promise<BookView> {
    await assertPermission(ctx, 'bible.edit');
    const { baseVersion, ...details } = BookPatchInput.parse(input);
    const data = bookWrite(details);
    return runInWorkspaceContext(ctx, async (db) => {
        assertDetailsOfMedium(mediumOf((await requireWritableBook(db, ctx, bookId)).medium), details);
        await BookRepository.lockDetails(db, bookId);
        const current = await requireBook(db, ctx, bookId);
        if (current.version !== baseVersion) {
            throw new ConflictError('This book was saved by someone else since your edit began.', { reason: 'VERSION_CONFLICT', currentVersion: current.version, baseVersion });
        }
        const changes = bookDetailsChanges(data, current);
        if (Object.keys(changes).length === 0) return toView(current);
        await BookRepository.update(db, ctx.workspaceId, bookId, changes);
        await logEvent(
            ctx,
            { action: 'BOOK_UPDATED', entityType: 'Book', entityId: bookId, details: { changed: Object.keys(changes).sort() } },
            { db },
        );
        return toView(await requireBook(db, ctx, bookId));
    });
}

export interface DeletedBookView {
    id: string;
    title: string;
    medium: ProjectMedium;
    deletedAt: string;
    /** After this the book can no longer be restored; the next daily purge deletes it. */
    restorableUntil: string;
}

/** Delete a book: hidden at once, restorable by the OWNER for 30 days, then purged (`books.delete`). */
export async function deleteBook(ctx: WorkspaceRequestContext, bookId: string): Promise<DeletedBookView> {
    await assertPermission(ctx, 'books.delete');
    return runInWorkspaceContext(ctx, async (db) => {
        const book = await requireBook(db, ctx, bookId);
        const contents = await BookRepository.contents(db, ctx.workspaceId, bookId);
        const at = new Date();
        if ((await BookRepository.softDelete(db, ctx.workspaceId, bookId, at)) === 0) throw new NotFoundError('Book not found.');
        const until = restorableUntil(at);
        await logEvent(
            ctx,
            { action: 'BOOK_DELETED', entityType: 'Book', entityId: bookId, details: { ...contents, restorableUntil: until.toISOString() } },
            { db },
        );
        return { id: bookId, title: book.title, medium: mediumOf(book.medium), deletedAt: at.toISOString(), restorableUntil: until.toISOString() };
    });
}

/** Deleted books listed at most (newest deletion first); the list reads one more and says when it is cut. */
export const DELETED_BOOK_LIST_MAX = 100;

/** The workspace's books deleted in the last 30 days, still restorable (`books.delete`). */
export async function listDeletedBooks(ctx: WorkspaceRequestContext): Promise<{ books: DeletedBookView[]; truncated: boolean }> {
    await assertPermission(ctx, 'books.delete');
    const rows = await runInWorkspaceContext(ctx, (db) => BookRepository.listDeleted(db, ctx.workspaceId, restoreCutoff(new Date()), DELETED_BOOK_LIST_MAX + 1));
    return {
        books: rows.slice(0, DELETED_BOOK_LIST_MAX).map((b) => ({
            id: b.id,
            title: b.title,
            medium: mediumOf(b.medium),
            deletedAt: b.deletedAt!.toISOString(),
            restorableUntil: restorableUntil(b.deletedAt!).toISOString(),
        })),
        truncated: rows.length > DELETED_BOOK_LIST_MAX,
    };
}

/** Bring back a book deleted in the last 30 days, whole (`books.delete`). Past the window, or never deleted, it is a 404. */
export async function restoreBook(ctx: WorkspaceRequestContext, bookId: string): Promise<BookView> {
    await assertPermission(ctx, 'books.delete');
    return runInWorkspaceContext(ctx, async (db) => {
        // Phase 7.1 (D43): a restored book counts against the plan's book limit like a new one.
        await BookRepository.lockBookCount(db, ctx.workspaceId);
        const cutoff = restoreCutoff(new Date());
        const sample = await BookRepository.deletedIsSample(db, ctx.workspaceId, bookId, cutoff);
        if (sample === null) throw new NotFoundError('Book not found.');
        if (sample) {
            // The sample book is exempt from the plan's limit (D44); a workspace still holds one live sample at most.
            const live = await BookRepository.findLiveSample(db, ctx.workspaceId);
            if (live) throw new ConflictError('This workspace already has the sample book.', { reason: 'SAMPLE_BOOK_EXISTS', bookId: live.id });
        } else {
            await assertWithinLimit(db, ctx, 'BOOKS', await BookRepository.countLive(db, ctx.workspaceId));
        }
        if ((await BookRepository.restore(db, ctx.workspaceId, bookId, cutoff)) === 0) throw new NotFoundError('Book not found.');
        // 7.4 review: a deleted book's elements are outside the embedding backfill, so a model switch while it was
        // deleted left them without a current vector; restoring hands each to the dispatcher (never the sample book).
        if (!sample) await EmbeddingBackfillRepository.queueRestoredBookElements(db, ctx.workspaceId, bookId);
        const contents = await BookRepository.contents(db, ctx.workspaceId, bookId);
        await logEvent(ctx, { action: 'BOOK_RESTORED', entityType: 'Book', entityId: bookId, details: contents }, { db });
        return toView(await requireBook(db, ctx, bookId));
    });
}
