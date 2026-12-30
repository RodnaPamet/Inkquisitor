/**
 * EXPORT RETENTION (Phase 6.2, D39; the daily `export-retention` job, payload `{}`): a ready file is kept
 * `EXPORT_RETENTION_DAYS` (30) days, and only the NEWEST of its kind per book — when a newer one becomes READY the
 * build makes every older one due at once (`expireOlderOfKind`; a spec made from a milestone, 12.9, is judged only
 * against specs of the same recorded version, and a spec of the game as it stands only against its own kind). This job deletes the stored objects of READY exports
 * past `expiresAt` and marks them EXPIRED (the object key cleared). The ROW stays: its recorded version
 * (`ExportSnapshot`) is kept, so the author can rebuild the same file from it.
 *
 *   1. DISCOVERY, across workspaces, ids only, under the closed bypass `export-retention-discovery`: the workspaces
 *      holding a due export, a bounded number a run.
 *   2. Each workspace in its own context (`servedWorkspace`: one workspace's failure is logged with a code, counted
 *      and skipped), a bounded batch of its due exports oldest first, each in ONE transaction: the row is marked
 *      EXPIRED only if still due (`markExpired`), its object deleted (missing is fine: idempotent), then the
 *      `EXPORT_EXPIRED` audit row (ids and the kind's book). A delete that throws rolls the mark back; the export is due
 *      again tomorrow.
 *
 *   3. LOST BUILDS (review of 6.2): an export QUEUED or RUNNING past the stale rule (`effectiveExportState`: its
 *      exporter died, or its job was lost) already READS FAILED INTERRUPTED; the job writes it so, with its
 *      `EXPORT_FAILED` audit row, so no row stays RUNNING forever in the table. Discovered and served like the expiry,
 *      each row marked only if it is still past the rule (a build that claimed it meanwhile is left alone).
 *
 *   4. RECORDED VERSIONS (owner decision 2026-12-04): a version (`ExportSnapshot`) is kept
 *      `EXPORT_SNAPSHOT_RETENTION_DAYS` (365) from its creation, not from its exports' files. Past it, a version no
 *      unexpired export names (queued, running, or ready with its file kept) is deleted, each in ONE transaction under
 *      the book's request lock and the version's content lock (`deleteIfDue`, asked again in its own statement), with
 *      an `EXPORT_SNAPSHOT_EXPIRED` audit row (ids and the kind). The exports that named it keep their rows, their
 *      key cleared by the foreign key: they read "cannot be rebuilt exactly". Runs after the expiry above, so a file
 *      that expired today no longer holds its year-old version.
 *
 *   5. REMOVED COVERS (owner decision 2026-12-22): a cover the author removed is kept only while an export naming it
 *      can still be rebuilt. Once every export naming it is settled (none queued or running, none ready with its file
 *      kept) and its version is gone or past `EXPORT_SNAPSHOT_RETENTION_DAYS` from its last use, the cover is deleted,
 *      each in ONE transaction: under the book's request lock its row is locked and the rule asked again
 *      (`lockIfDue`), its OBJECT deleted from storage (missing is fine), THEN its row, the exports naming it told
 *      first (`coverGone`, their key NULL: a rebuild fails COVER_GONE), then an `EXPORT_COVER_DELETED` audit row (ids
 *      and the reason). A delete that throws rolls it all back; the cover is due again tomorrow. Runs after the
 *      versions above, so the versions it waits on are already gone. Never the book's current cover. (A book's
 *      covers are also capped at `COVERS_KEPT_PER_BOOK_MAX` when one is added: `uploadExportCover`.)
 *
 * A run that finds more than it takes says so (`more`); the next run takes the rest.
 */
import { randomUUID } from 'node:crypto';
import { logEvent } from '@/app-layer/events/audit';
import { ExportCoverRepository, ExportFileRepository, ExportSnapshotRepository } from '@/app-layer/repositories/export-file.repository';
import { EXPORT_SNAPSHOT_RETENTION_DAYS } from '@/lib/export/options';
import { servedWorkspace } from '@/app-layer/jobs/workspace-isolation';
import { runInWorkspaceContext, runWithoutRls, jobScope } from '@/lib/db/rls-middleware';
import { logger } from '@/lib/observability/logger';
import { assertWorkspaceKey, getStorageProvider } from '@/lib/storage';
import type { StorageProvider } from '@/lib/storage/types';

/** Workspaces served at most a run. */
export const EXPORT_RETENTION_WORKSPACES_MAX = 200;
/** Exports expired at most a workspace a run. */
export const EXPORT_RETENTION_BATCH = 200;

export interface ExportRetentionResult {
    workspaces: number;
    expired: number;
    skipped: number;
    /** Lost builds written FAILED INTERRUPTED. */
    interrupted: number;
    /** Recorded versions past their year deleted. */
    snapshotsExpired: number;
    /** Removed covers deleted, none of their exports rebuildable any more (owner decision 2026-12-22). */
    coversDeleted: number;
    failedWorkspaces: number;
    more: boolean;
}

export async function runExportRetention(deps: { storage?: StorageProvider; now?: () => Date } = {}): Promise<ExportRetentionResult> {
    const storage = deps.storage ?? getStorageProvider();
    const now = (deps.now ?? (() => new Date()))();
    const workspaceIds = await runWithoutRls({ reason: 'export-retention-discovery' }, (db) => ExportFileRepository.listExpiredWorkspaces(db, now, EXPORT_RETENTION_WORKSPACES_MAX + 1));
    const result: ExportRetentionResult = { workspaces: 0, expired: 0, skipped: 0, interrupted: 0, snapshotsExpired: 0, coversDeleted: 0, failedWorkspaces: 0, more: workspaceIds.length > EXPORT_RETENTION_WORKSPACES_MAX };
    for (const workspaceId of workspaceIds.slice(0, EXPORT_RETENTION_WORKSPACES_MAX)) {
        const scope = jobScope(workspaceId);
        const served = await servedWorkspace('export-retention', { workspaceId }, async () => {
            const due = await runInWorkspaceContext(scope, (db) => ExportFileRepository.listExpired(db, workspaceId, now, EXPORT_RETENTION_BATCH + 1));
            if (due.length > EXPORT_RETENTION_BATCH) result.more = true;
            let expired = 0;
            let skipped = 0;
            for (const row of due.slice(0, EXPORT_RETENTION_BATCH)) {
                const done = await runInWorkspaceContext(scope, async (db) => {
                    if (!(await ExportFileRepository.markExpired(db, workspaceId, row.id, now))) return false;
                    if (row.objectKey) {
                        assertWorkspaceKey(row.objectKey, workspaceId);
                        await storage.delete(row.objectKey);
                    }
                    await logEvent(scope, { action: 'EXPORT_EXPIRED', entityType: 'Export', entityId: row.id, details: { bookId: row.bookId } }, { db, actorType: 'SYSTEM' });
                    return true;
                });
                if (done) expired++;
                else skipped++;
            }
            return { expired, skipped };
        });
        result.workspaces++;
        if (served) {
            result.expired += served.expired;
            result.skipped += served.skipped;
        } else result.failedWorkspaces++;
    }
    const lostIn = await runWithoutRls({ reason: 'export-retention-discovery' }, (db) => ExportFileRepository.listStaleWorkspaces(db, now, EXPORT_RETENTION_WORKSPACES_MAX + 1));
    if (lostIn.length > EXPORT_RETENTION_WORKSPACES_MAX) result.more = true;
    for (const workspaceId of lostIn.slice(0, EXPORT_RETENTION_WORKSPACES_MAX)) {
        const scope = jobScope(workspaceId);
        const served = await servedWorkspace('export-retention', { workspaceId }, async () => {
            const lost = await runInWorkspaceContext(scope, (db) => ExportFileRepository.listStale(db, workspaceId, now, EXPORT_RETENTION_BATCH + 1));
            if (lost.length > EXPORT_RETENTION_BATCH) result.more = true;
            let interrupted = 0;
            for (const row of lost.slice(0, EXPORT_RETENTION_BATCH)) {
                const done = await runInWorkspaceContext(scope, async (db) => {
                    if (!(await ExportFileRepository.markInterrupted(db, workspaceId, row.id, now))) return false;
                    await logEvent(scope, { action: 'EXPORT_FAILED', entityType: 'Export', entityId: row.id, details: { bookId: row.bookId, kind: row.kind, reason: 'INTERRUPTED' } }, { db, actorType: 'SYSTEM' });
                    return true;
                });
                if (done) interrupted++;
            }
            return interrupted;
        });
        if (served === null) result.failedWorkspaces++;
        else result.interrupted += served;
    }
    const cutoff = new Date(now.getTime() - EXPORT_SNAPSHOT_RETENTION_DAYS * 24 * 3600 * 1000);
    const oldIn = await runWithoutRls({ reason: 'export-retention-discovery' }, (db) => ExportSnapshotRepository.listDueWorkspaces(db, cutoff, now, EXPORT_RETENTION_WORKSPACES_MAX + 1));
    if (oldIn.length > EXPORT_RETENTION_WORKSPACES_MAX) result.more = true;
    for (const workspaceId of oldIn.slice(0, EXPORT_RETENTION_WORKSPACES_MAX)) {
        const scope = jobScope(workspaceId);
        const served = await servedWorkspace('export-retention', { workspaceId }, async () => {
            const due = await runInWorkspaceContext(scope, (db) => ExportSnapshotRepository.listDue(db, workspaceId, cutoff, now, EXPORT_RETENTION_BATCH + 1));
            if (due.length > EXPORT_RETENTION_BATCH) result.more = true;
            let deleted = 0;
            for (const snap of due.slice(0, EXPORT_RETENTION_BATCH)) {
                const done = await runInWorkspaceContext(scope, async (db) => {
                    if (!(await ExportSnapshotRepository.deleteIfDue(db, workspaceId, snap, cutoff, now))) return false;
                    await logEvent(scope, { action: 'EXPORT_SNAPSHOT_EXPIRED', entityType: 'ExportSnapshot', entityId: snap.id, details: { bookId: snap.bookId, kind: snap.kind } }, { db, actorType: 'SYSTEM' });
                    return true;
                });
                if (done) deleted++;
            }
            return deleted;
        });
        if (served === null) result.failedWorkspaces++;
        else result.snapshotsExpired += served;
    }
    const coversIn = await runWithoutRls({ reason: 'export-retention-discovery' }, (db) => ExportCoverRepository.listDueWorkspaces(db, cutoff, now, EXPORT_RETENTION_WORKSPACES_MAX + 1));
    if (coversIn.length > EXPORT_RETENTION_WORKSPACES_MAX) result.more = true;
    for (const workspaceId of coversIn.slice(0, EXPORT_RETENTION_WORKSPACES_MAX)) {
        const scope = jobScope(workspaceId);
        const served = await servedWorkspace('export-retention', { workspaceId }, async () => {
            const due = await runInWorkspaceContext(scope, (db) => ExportCoverRepository.listDue(db, workspaceId, cutoff, now, EXPORT_RETENTION_BATCH + 1));
            if (due.length > EXPORT_RETENTION_BATCH) result.more = true;
            let deleted = 0;
            for (const cover of due.slice(0, EXPORT_RETENTION_BATCH)) {
                const done = await runInWorkspaceContext(scope, async (db) => {
                    const claimed = await ExportCoverRepository.lockIfDue(db, workspaceId, cover, cutoff, now);
                    if (!claimed) return false;
                    // The object first, then the row: a storage failure keeps the row (and this cover due tomorrow).
                    assertWorkspaceKey(claimed.objectKey, workspaceId);
                    await storage.delete(claimed.objectKey);
                    const gone = await ExportCoverRepository.deleteRemoved(db, workspaceId, [cover.id]);
                    if (gone.deleted !== 1) throw new Error('export retention: a claimed cover was not deleted');
                    await logEvent(
                        scope,
                        { action: 'EXPORT_COVER_DELETED', entityType: 'ExportCover', entityId: cover.id, details: { bookId: cover.bookId, reason: 'RETENTION', exportsNamingIt: gone.exportsMarked } },
                        { db, actorType: 'SYSTEM' },
                    );
                    return true;
                });
                if (done) deleted++;
            }
            return deleted;
        });
        if (served === null) result.failedWorkspaces++;
        else result.coversDeleted += served;
    }
    logger.info('export.retention_done', { component: 'export-retention', ...result });
    return result;
}
