/**
 * The daily manuscript purge (Phase 5.H-a, issue #71, and the D36 addendum, decision D; the `scene-purge` job): delete
 * for good every scene, chapter and part deleted ON ITS OWN more than `SCENE_RESTORE_DAYS` (30) days ago, by the
 * DATABASE's clock, with everything under it.
 *
 *   1. DISCOVERY, across workspaces, ids only: the one place a row-level security bypass is taken
 *      (`scene-purge-discovery`), reading `(id, workspaceId, bookId)` of the rows whose `deletedAt` is at or before the
 *      cutoff and whose `deletedWith` is NULL (a row hidden by a deletion above it goes with that one). A-65: each
 *      level is a SWEEP round its rows in id order from its own `JobCursor` (`scene-purge:<level>`), a page at a time,
 *      until nothing of it is due or its share of the run (`SCENE_PURGE_LEVEL_BUDGET_MS`) is spent, so a backlog
 *      drains instead of a fixed few a day, a row that fails every day is tried once a run and passed, and a run cut
 *      short is continued by the next after the last row it reached. Scenes first, then chapters, then parts, each with
 *      a budget of its own (a backlog of one never starves the others): a row deleted on its own before its parent was
 *      deleted is due first anyway.
 *   2. Each row is then purged in one transaction as the OWNING role (`scene-purge`: app_user holds no DELETE on the
 *      append-only version tables, and keeps none), as the system: the row is locked only if it is still due (a
 *      restore that won the race leaves it alone) and deleted — its chapters, scenes and every scene's links, card,
 *      research proposals, draft facts and mismatches, thread links and scene sessions go by cascade — then every
 *      purged scene's book-keyed HISTORY (text, note and card versions, which carry no foreign key to the scene), and
 *      a `MANUSCRIPT_{SCENE,CHAPTER,PART}_PURGED` audit row (ids and counts) commits with it. The version tables'
 *      append-only triggers admit those deletes only once the scene row is gone AND the transaction names that scene
 *      (`SceneHistoryRepository.deleteForGoneScene`). Phase 6.2: every export snapshot holding a purged scene is
 *      deleted too — and one holding a purged chapter or part, whose title it carries (A-62) — and the ready files
 *      built from them are made due for the retention run. The audit row is appended under the workspace's row-level
 *      security (`bindWorkspaceInTransaction`), as sign-up does.
 *
 * One row's failure is logged and counted, never thrown: the others still go, and the failed one is tried again by
 * the next run (once, as every row due). Idempotent: a row purged once is not found again.
 */
import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { logEvent } from '@/app-layer/events/audit';
import { JobCursorRepository, sweepRing } from '@/app-layer/repositories/job-cursor.repository';
import {
    ManuscriptChapterRepository,
    ManuscriptPartRepository,
    ManuscriptRepository,
    ManuscriptSceneRepository,
    SceneHistoryRepository,
    type PurgeBound,
} from '@/app-layer/repositories/manuscript.repository';
import { ExportSnapshotRepository } from '@/app-layer/repositories/export-file.repository';
import { sceneRestoreCutoff } from '@/lib/manuscript/scene-retention';
import { SCENES_PER_MANUSCRIPT_MAX } from '@/lib/manuscript/vocabulary';
import { bindWorkspaceInTransaction, runWithoutRls, jobScope } from '@/lib/db/rls-middleware';
import { logger } from '@/lib/observability/logger';
import { safeErrorMessage } from '@/lib/observability/safe-error';

/** Scenes a page of the purge's sweep reads (A-65: a run goes on, page after page, while scenes are due). */
export const SCENE_PURGE_BATCH = 500;
/** Chapters and parts a page reads (each may take thousands of scenes with it). */
export const CHAPTER_PURGE_BATCH = 100;
export const PART_PURGE_BATCH = 20;
/**
 * How long each level of a run starts new rows (A-65), its own share, so scenes, chapters and parts each progress
 * every run: past it, the level stops before its next row and the next run continues after the last row it reached.
 */
export const SCENE_PURGE_LEVEL_BUDGET_MS = 10 * 60 * 1000;
/** Each level's round-robin cursor (`JobCursor`): the last row a run reached. */
export const SCENE_PURGE_CURSOR_PREFIX = 'scene-purge';
/** Chapter or scene ids one purge reads at most: live and recently deleted rows of a manuscript stay far below it. */
const ID_READ_MAX = SCENES_PER_MANUSCRIPT_MAX * 4;
/** A part's purge deletes every scene of a large manuscript and their histories. */
const PURGE_TX_TIMEOUT_MS = 10 * 60 * 1000;

export interface ScenePurgeResult {
    due: number;
    purged: number;
    /** Due when found, but restored (or already gone) by the time it was locked. */
    skipped: number;
    failed: number;
    /** True when a level's budget ran out with rows still due (the next run continues after the last reached). */
    more: boolean;
    /** Per level (the totals above are their sums). */
    levels: Record<'scene' | 'chapter' | 'part', { due: number; purged: number; skipped: number; failed: number; more: boolean }>;
}

type Due = { id: string; workspaceId: string; bookId: string };
type Level = 'scene' | 'chapter' | 'part';

export interface ScenePurgeOptions {
    batch?: number;
    chapterBatch?: number;
    partBatch?: number;
    /** Tests: the cursors' prefix (a suite's own), the workspaces discovery may read, the run's clock, each level's budget, a seam before each row's purge. */
    cursorPrefix?: string;
    workspaceIds?: readonly string[];
    clock?: () => number;
    levelBudgetMs?: number;
    beforePurge?: (level: Level, row: Due) => Promise<void>;
}
type Tx = Prisma.TransactionClient;

/** Ids read for a chapter's or part's purge: never silently fewer than there are (a cut fails that row, logged, retried). */
function whole(ids: string[], take: number, what: string): string[] {
    if (ids.length >= take) throw new Error(`manuscript purge: more ${what} than one transaction reads`);
    return ids;
}

/**
 * Every purged scene's history, deleted after its row (the trigger admits it only for a gone scene the transaction
 * names). `structureIds`: the purged part and chapters, whose titles an export version holds (A-62).
 */
async function deleteHistories(db: Tx, workspaceId: string, bookId: string, sceneIds: readonly string[], structureIds: readonly string[] = []) {
    // Phase 6.2 (D39, D36): the export versions holding a purged scene, chapter or part go with it, and the files built from them are due.
    const exported = await ExportSnapshotRepository.deleteHoldingScenes(db, workspaceId, bookId, sceneIds, new Date(), structureIds);
    const total = { versionCount: 0, noteVersionCount: 0, cardVersionCount: 0, exportSnapshotCount: exported.snapshots, exportsDueCount: exported.exportsDue };
    for (const id of sceneIds) {
        const h = await SceneHistoryRepository.deleteForGoneScene(db, workspaceId, bookId, id);
        total.versionCount += h.versionCount;
        total.noteVersionCount += h.noteVersionCount;
        total.cardVersionCount += h.cardVersionCount;
    }
    return total;
}

/** One level's purge (A-65): a sweep of its due rows from its cursor, outside row-level security, each row in a transaction of its own. */
async function purgeLevel(
    level: Level,
    batch: number,
    options: ScenePurgeOptions,
    discover: (db: PrismaClient, cutoff: Date, bound: PurgeBound, take: number) => Promise<Due[]>,
    purgeOne: (db: Tx, row: Due, cutoff: Date) => Promise<Record<string, number> | null>,
) {
    const discovery = { reason: 'scene-purge-discovery' } as const;
    const cursorName = `${options.cursorPrefix ?? SCENE_PURGE_CURSOR_PREFIX}:${level}`;
    const clock = options.clock ?? (() => Date.now());
    const budgetMs = options.levelBudgetMs ?? SCENE_PURGE_LEVEL_BUDGET_MS;
    const { cutoff, cursor } = await runWithoutRls(discovery, async (db) => {
        const [{ now }] = await db.$queryRaw<Array<{ now: Date }>>`SELECT now() AS "now"`;
        return { cutoff: sceneRestoreCutoff(now), cursor: await JobCursorRepository.read(db, cursorName) };
    });
    const out = { due: 0, purged: 0, skipped: 0, failed: 0, more: false };
    const action = level === 'scene' ? 'MANUSCRIPT_SCENE_PURGED' : level === 'chapter' ? 'MANUSCRIPT_CHAPTER_PURGED' : 'MANUSCRIPT_PART_PURGED';
    const entityType = level === 'scene' ? 'ManuscriptScene' : level === 'chapter' ? 'ManuscriptChapter' : 'ManuscriptPart';
    const startedAt = clock();
    const sweep = await sweepRing({
        cursor,
        page: batch,
        read: (bound, take) => runWithoutRls(discovery, (db) => discover(db, cutoff, { ...bound, workspaceIds: options.workspaceIds }, take)),
        handle: (row) => purgeRow(row),
        save: (c) => runWithoutRls(discovery, (db) => JobCursorRepository.save(db, cursorName, c)),
        inBudget: () => clock() - startedAt < budgetMs,
    });
    out.due = sweep.reached;
    out.more = sweep.more;
    return out;

    async function purgeRow(row: Due): Promise<void> {
        const ctx = jobScope(row.workspaceId);
        try {
            await options.beforePurge?.(level, row);
            // As the OWNING role (app_user holds no DELETE on the version tables, by design): the row, then the histories,
            // then — bound to the workspace's row-level security — the audit row, in one transaction.
            const purged = await runWithoutRls({ reason: 'scene-purge' }, (client) =>
                client.$transaction(
                    async (db) => {
                        const cutoff = sceneRestoreCutoff(await ManuscriptRepository.dbNow(db));
                        const counts = await purgeOne(db, row, cutoff);
                        if (!counts) return false;
                        await bindWorkspaceInTransaction(db, ctx);
                        await logEvent(ctx, { action, entityType, entityId: row.id, details: { bookId: row.bookId, ...counts } }, { db, actorType: 'SYSTEM' });
                        return true;
                    },
                    { maxWait: 10_000, timeout: PURGE_TX_TIMEOUT_MS },
                ),
            );
            if (purged) out.purged++;
            else out.skipped++;
        } catch (err) {
            out.failed++;
            logger.error('manuscript purge failed for one row', { component: 'scene-purge', level, workspaceId: row.workspaceId, bookId: row.bookId, id: row.id, error: safeErrorMessage(err) });
        }
    }
}

export async function purgeDeletedScenes(options: ScenePurgeOptions = {}): Promise<ScenePurgeResult> {
    const scene = await purgeLevel(
        'scene',
        options.batch ?? SCENE_PURGE_BATCH,
        options,
        (db, cutoff, bound, take) => ManuscriptSceneRepository.listPurgeDue(db, cutoff, bound, take),
        async (db, row, cutoff) => {
            if ((await ManuscriptSceneRepository.purge(db, row.workspaceId, row.bookId, row.id, cutoff)) !== 1) return null;
            return deleteHistories(db, row.workspaceId, row.bookId, [row.id]);
        },
    );
    const chapter = await purgeLevel(
        'chapter',
        options.chapterBatch ?? CHAPTER_PURGE_BATCH,
        options,
        (db, cutoff, bound, take) => ManuscriptChapterRepository.listPurgeDue(db, cutoff, bound, take),
        async (db, row, cutoff) => {
            // Every scene under it, in any state, read BEFORE the cascade takes their rows (their histories go after).
            const sceneIds = whole(await ManuscriptSceneRepository.idsOfChapters(db, row.workspaceId, row.bookId, [row.id], ID_READ_MAX), ID_READ_MAX, 'scenes');
            if ((await ManuscriptChapterRepository.purge(db, row.workspaceId, row.bookId, row.id, cutoff)) !== 1) return null;
            return { sceneCount: sceneIds.length, ...(await deleteHistories(db, row.workspaceId, row.bookId, sceneIds, [row.id])) };
        },
    );
    const part = await purgeLevel(
        'part',
        options.partBatch ?? PART_PURGE_BATCH,
        options,
        (db, cutoff, bound, take) => ManuscriptPartRepository.listPurgeDue(db, cutoff, bound, take),
        async (db, row, cutoff) => {
            const chapterIds = whole(await ManuscriptChapterRepository.idsOfPart(db, row.workspaceId, row.bookId, row.id, ID_READ_MAX), ID_READ_MAX, 'chapters');
            const sceneIds = whole(await ManuscriptSceneRepository.idsOfChapters(db, row.workspaceId, row.bookId, chapterIds, ID_READ_MAX), ID_READ_MAX, 'scenes');
            if ((await ManuscriptPartRepository.purge(db, row.workspaceId, row.bookId, row.id, cutoff)) !== 1) return null;
            return { chapterCount: chapterIds.length, sceneCount: sceneIds.length, ...(await deleteHistories(db, row.workspaceId, row.bookId, sceneIds, [row.id, ...chapterIds])) };
        },
    );
    const levels = { scene, chapter, part };
    const all = [scene, chapter, part];
    return {
        due: all.reduce((n, l) => n + l.due, 0),
        purged: all.reduce((n, l) => n + l.purged, 0),
        skipped: all.reduce((n, l) => n + l.skipped, 0),
        failed: all.reduce((n, l) => n + l.failed, 0),
        more: all.some((l) => l.more),
        levels,
    };
}
