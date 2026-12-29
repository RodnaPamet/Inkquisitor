/**
 * The daily book purge (Phase 1.H, the `book-purge` job): delete for good
 * every book deleted more than `BOOK_RESTORE_DAYS` (30) days ago.
 *
 *   1. DISCOVERY, across workspaces, ids only: the one place a row-level
 *      security bypass is taken (`book-purge-discovery`), reading
 *      `Book(id, workspaceId)` where `deletedAt` is at or before the cutoff,
 *      at most `PURGE_BATCH` a run (the next run takes the rest), each
 *      workspace an even share. 5.H-b (issue #69 item 1): the workspaces are
 *      taken in id order from a persisted round-robin cursor (`JobCursor`
 *      `book-purge`, as the fact backfill's), wrapping round, and the cursor
 *      moves to the last workspace the run REACHED — so `PURGE_BATCH`
 *      workspaces each holding a book that fails to purge every day no longer
 *      take every run: the next run starts after them.
 *   2. Each book is then purged in its OWN workspace's context, as a system
 *      actor, in one transaction: the row is locked only if it is still due
 *      (a restore that won the race leaves it alone), its contents are counted,
 *      the book is deleted — its elements, fields, relations, version history
 *      and vectors go by cascade, and the version table's append-only trigger
 *      admits those deletes because the book row is already gone — and a
 *      `BOOK_PURGED` audit row (ids and counts) commits with it. Since 6.2 the
 *      book's export files and covers are deleted from the object store in the
 *      same transaction, before the audit row (`exportObjects` counts them), and since 13.2 so is what the app keeps on
 *      this computer for a game's engine work (`<app data>/projects/<bookId>/`, which no cascade takes), and since 13.3
 *      the copies of its projects in a folder the author chose.
 *
 * One book's failure is logged and counted, never thrown: the others still
 * go, and the failed one is due again tomorrow. Idempotent: a book purged
 * once is not found again.
 */
import { randomUUID } from 'node:crypto';
import { logEvent } from '@/app-layer/events/audit';
import { BookRepository } from '@/app-layer/repositories/book.repository';
import { fromCursor, JobCursorRepository } from '@/app-layer/repositories/job-cursor.repository';
import { chosenCheckpointPlaces, clearChosenCheckpoints } from '@/app-layer/usecases/checkpoint-purge';
import { restoreCutoff } from '@/lib/bible/book-retention';
import { runInWorkspaceContext, runWithoutRls, jobScope } from '@/lib/db/rls-middleware';
import { bookExportPrefix } from '@/lib/export/storage';
import { getStorageProvider } from '@/lib/storage';
import { appDataRoot, removeProjectData } from '@/lib/tools/app-data';
import type { StorageProvider } from '@/lib/storage/types';
import { logger } from '@/lib/observability/logger';
import { safeErrorMessage } from '@/lib/observability/safe-error';

/** Books purged at most per run. */
export const PURGE_BATCH = 200;
/** A large book's purge deletes tens of thousands of rows by cascade. */
const PURGE_TX_TIMEOUT_MS = 120_000;

export interface PurgeResult {
    /** Books found due. */
    due: number;
    purged: number;
    /** Due when found, but restored (or already gone) by the time it was locked. */
    skipped: number;
    failed: number;
    /** True when more books were due than one run takes. */
    more: boolean;
}

/** The purge's round-robin cursor (`JobCursor`): the last workspace a run reached. */
export const BOOK_PURGE_CURSOR = 'book-purge';

export interface PurgeOptions {
    now?: Date;
    batch?: number;
    /** Tests: the cursor's name (a suite's own), the workspaces discovery may read, and a seam before each book's purge. */
    cursorName?: string;
    workspaceIds?: readonly string[];
    beforePurge?: (book: { id: string; workspaceId: string }) => Promise<void>;
    /** Tests: the object store the book's export files are deleted from (default the configured provider). */
    storage?: StorageProvider;
    /** Tests: the app data the book's engine files are removed from (default the configured one; null: there is none). */
    appData?: string | null;
}

export async function purgeDeletedBooks(options: PurgeOptions = {}): Promise<PurgeResult> {
    const now = options.now ?? new Date();
    const batch = options.batch ?? PURGE_BATCH;
    const cutoff = restoreCutoff(now);
    const cursorName = options.cursorName ?? BOOK_PURGE_CURSOR;
    const storage = options.storage ?? getStorageProvider();
    const appData = options.appData === undefined ? appDataRoot() : options.appData;
    const { due, order } = await runWithoutRls({ reason: 'book-purge-discovery' }, async (db) => {
        const found = await fromCursor(
            await JobCursorRepository.read(db, cursorName),
            batch + 1,
            (after, n) => BookRepository.listPurgeDueWorkspaces(db, cutoff, { after, workspaceIds: options.workspaceIds }, n),
            (upTo, n) => BookRepository.listPurgeDueWorkspaces(db, cutoff, { upTo, workspaceIds: options.workspaceIds }, n),
        );
        const ids = found.items.map((w) => w.workspaceId);
        return { due: ids.length > 0 ? await BookRepository.listPurgeDue(db, cutoff, batch + 1, ids) : [], order: ids };
    });
    const result: PurgeResult = { due: Math.min(due.length, batch), purged: 0, skipped: 0, failed: 0, more: due.length > batch };
    const attempted = due.slice(0, batch);
    // The cursor moves to the last workspace this run REACHED (in discovery order), never past one it did not.
    const reached = new Set(attempted.map((b) => b.workspaceId));
    const last = [...order].reverse().find((w) => reached.has(w));
    for (const book of attempted) {
        const ctx = jobScope(book.workspaceId);
        try {
            await options.beforePurge?.(book);
            const purged = await runInWorkspaceContext(
                ctx,
                async (db) => {
                    if (!(await BookRepository.lockPurgeDue(db, book.workspaceId, book.id, cutoff))) return false;
                    const contents = await BookRepository.contents(db, book.workspaceId, book.id);
                    // Read before the rows go: they name the folders (13.3).
                    const chosen = appData === null ? [] : await chosenCheckpointPlaces(db, book.workspaceId, book.id);
                    if ((await BookRepository.purge(db, book.workspaceId, book.id, cutoff)) !== 1) return false;
                    // 6.2: the book's export files and covers (`workspaces/<id>/exports/<bookId>/…`) go with it, inside
                    // the transaction, so a store that will not delete rolls the purge back and it is due again tomorrow.
                    const exportObjects = await storage.deletePrefix(bookExportPrefix(book.workspaceId, book.id));
                    // 13.2: and what is kept for its engine work, by the same rule.
                    await removeProjectData(book.id, appData);
                    await clearChosenCheckpoints(chosen, { workspaceId: book.workspaceId, bookId: book.id });
                    await logEvent(ctx, { action: 'BOOK_PURGED', entityType: 'Book', entityId: book.id, details: { ...contents, exportObjects } }, { db, actorType: 'SYSTEM' });
                    return true;
                },
                { timeout: PURGE_TX_TIMEOUT_MS },
            );
            if (purged) result.purged++;
            else result.skipped++;
        } catch (err) {
            result.failed++;
            logger.error('book purge failed for one book', { component: 'book-purge', workspaceId: book.workspaceId, bookId: book.id, error: safeErrorMessage(err) });
        }
    }
    if (last) await runWithoutRls({ reason: 'book-purge-discovery' }, (db) => JobCursorRepository.save(db, cursorName, last));
    return result;
}
