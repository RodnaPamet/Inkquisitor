/**
 * A book's EPUB covers are bounded (owner decision 5, 2026-12-22), against a real database, through the product's own
 * usecases and the exporter's job body:
 *
 *   - THE CAP: a book keeps at most COVERS_KEPT_PER_BOOK_MAX covers, the current one counted. Adding one past it
 *     deletes the oldest REMOVED cover (row and image), never the current one and never one a live build names, and
 *     the exports that carried it read `coverGone`.
 *   - THE RETENTION: the daily job deletes a removed cover once no export naming it can still be rebuilt (its version
 *     gone or past EXPORT_SNAPSHOT_RETENTION_DAYS from its last use, none queued, running or ready with its file
 *     kept) — the object first, then the row, so a storage failure keeps the row for the next run.
 *   - THE REBUILD of an export whose cover is gone fails COVER_GONE, a named build failure, at once and with no job;
 *     the exporter refuses such a row too, rather than build the EPUB without its cover.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomBytes } from 'node:crypto';
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { createChapter, createScene } from '@/app-layer/usecases/manuscript';
import { saveSceneText } from '@/app-layer/usecases/manuscript-scenes';
import { getExport, rebuildExport, requestExport, uploadExportCover } from '@/app-layer/usecases/exports';
import { executeExportBuild, type ExportBuildDeps } from '@/app-layer/usecases/export-build';
import { runExportRetention } from '@/app-layer/usecases/export-retention';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { COVERS_KEPT_PER_BOOK_MAX } from '@/lib/export/options';
import { LocalStorageProvider } from '@/lib/storage/local-provider';
import type { StorageProvider } from '@/lib/storage/types';
import type { ScanResult } from '@/lib/storage/av-scan';
import { fakeEpubcheck, png, withTempStorageRoot } from '../helpers/exports';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(180_000);

const restoreRoot = withTempStorageRoot('ink-export-covers-');
const storage = new LocalStorageProvider();
const root = process.env.FILE_STORAGE_ROOT!;

afterAll(async () => {
    restoreRoot();
    await prisma.$disconnect();
});

const clean = async (): Promise<ScanResult> => ({ status: 'CLEAN', engine: 'test', durationMs: 0 });
const BASE: ExportBuildDeps = { storage, scan: clean, epubcheck: fakeEpubcheck(true, 'covers') };
const DAY = 86_400_000;

type Ctx = ReturnType<typeof workspaceCtx>;

async function bookWithScene(ctx: Ctx): Promise<string> {
    const book = await createBook(ctx, { title: `Covers ${randomBytes(3).toString('hex')}` });
    const chapter = await createChapter(ctx, book.id, { title: 'One' });
    const scene = await createScene(ctx, book.id, { chapterId: chapter.id, title: 'Scene' });
    await saveSceneText(ctx, book.id, scene.id, { html: '<p>The lamp was dark.</p>', baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
    return book.id;
}

/** An EPUB requested with the book's current cover and built by the exporter's job body: its id. */
async function epubNow(ctx: Ctx, bookId: string): Promise<string> {
    const jobs: Array<{ workspaceId: string; exportId: string }> = [];
    const requested = await requestExport(ctx, bookId, { kind: 'EPUB', cover: true }, { enqueue: async (payload: { workspaceId: string; exportId: string }) => void jobs.push(payload) });
    expect(await executeExportBuild(jobs[0], BASE)).toMatchObject({ status: 'READY' });
    return requested.id;
}

const upload = (ctx: Ctx, bookId: string, deps: { storage?: StorageProvider } = {}) => uploadExportCover(ctx, bookId, png(400, 640), { scan: clean, storage: deps.storage ?? storage });
const coverRow = (id: string) => runWithoutRls({ reason: 'test' }, (db) => db.exportCover.findFirst({ where: { id }, select: { objectKey: true, removedAt: true } }));
const coverCount = (bookId: string) => runWithoutRls({ reason: 'test' }, (db) => db.exportCover.count({ where: { bookId } }));
const exportRow = (id: string) => runWithoutRls({ reason: 'test' }, (db) => db.export.findUniqueOrThrow({ where: { id }, select: { status: true, failureReason: true, coverId: true, coverGone: true, snapshotId: true, rebuildOfId: true } }));
const onDisk = (key: string) => fs.existsSync(path.join(root, key));
const auditOf = (workspaceId: string, action: string) =>
    runWithoutRls({ reason: 'test' }, (db) => db.auditLog.findMany({ where: { workspaceId, action }, orderBy: { createdAt: 'asc' }, select: { entityId: true, detailsJson: true }, take: 100 }));

/** An export of the book naming `coverId`, written as the database would hold one (settled unless `status` says). */
async function exportNaming(ctx: Ctx, bookId: string, coverId: string, status: 'FAILED' | 'QUEUED' = 'FAILED'): Promise<string> {
    const row = await runWithoutRls({ reason: 'test' }, (db) =>
        db.export.create({
            data: { workspaceId: ctx.workspaceId, bookId, kind: 'EPUB', status, options: { bookFont: 'EB_GARAMOND', cover: true }, coverId, requestedById: ctx.userId, ...(status === 'FAILED' ? { failureReason: 'INTERNAL_ERROR', finishedAt: new Date() } : {}) },
            select: { id: true },
        }),
    );
    return row.id;
}

describe('a book keeps at most COVERS_KEPT_PER_BOOK_MAX covers (owner decision 2026-12-22)', () => {
    it('adding one past the cap deletes the oldest removed cover, never the current one or one a live build names; its EPUB then rebuilds to COVER_GONE', async () => {
        expect(COVERS_KEPT_PER_BOOK_MAX).toBe(20);
        const ctx = workspaceCtx(await createAccount());
        const bookId = await bookWithScene(ctx);

        // The first cover is carried by a real EPUB; every later one by an export too, so a replacement keeps it.
        const covers: string[] = [(await upload(ctx, bookId)).id];
        const epubId = await epubNow(ctx, bookId);
        const firstKey = (await coverRow(covers[0]))!.objectKey;
        for (let i = 1; i < COVERS_KEPT_PER_BOOK_MAX; i++) {
            covers.push((await upload(ctx, bookId)).id);
            // The second cover is named by a build still waiting in the queue: the cap must never take it.
            await exportNaming(ctx, bookId, covers[i], i === 1 ? 'QUEUED' : 'FAILED');
        }
        // Twenty covers, the current one counted: nothing goes yet.
        expect(await coverCount(bookId)).toBe(COVERS_KEPT_PER_BOOK_MAX);
        expect(await coverRow(covers[0])).not.toBeNull();

        // The twenty-first: the oldest removed cover (the first) goes, row and image; its EPUB reads its cover gone.
        const twentyFirst = await upload(ctx, bookId);
        expect(await coverCount(bookId)).toBe(COVERS_KEPT_PER_BOOK_MAX);
        expect(await coverRow(covers[0])).toBeNull();
        expect(onDisk(firstKey)).toBe(false);
        expect(await coverRow(twentyFirst.id)).toMatchObject({ removedAt: null });
        expect(await exportRow(epubId)).toMatchObject({ status: 'READY', coverId: null, coverGone: true });
        // Its view offers no rebuild (it can only fail COVER_GONE), and says nothing of a version it could rebuild from.
        expect(await getExport(ctx, bookId, epubId)).toMatchObject({ status: 'READY', hasCover: true, coverGone: true, rebuildable: false, versionGone: false });
        const deleted = await auditOf(ctx.workspaceId, 'EXPORT_COVER_DELETED');
        expect(deleted).toEqual([{ entityId: covers[0], detailsJson: { bookId, reason: 'CAP', max: COVERS_KEPT_PER_BOOK_MAX } }]);

        // A rebuild asked for anyway is a named build failure, at once: no job, no version named, the reason COVER_GONE.
        const jobs: unknown[] = [];
        const rebuilt = await rebuildExport(ctx, bookId, epubId, { enqueue: async (payload: unknown) => void jobs.push(payload) });
        expect(jobs).toHaveLength(0);
        expect(rebuilt).toMatchObject({ status: 'FAILED', failureReason: 'COVER_GONE', rebuildOfId: epubId, coverGone: true, rebuildable: false });
        expect(await exportRow(rebuilt.id)).toMatchObject({ status: 'FAILED', failureReason: 'COVER_GONE', coverId: null, coverGone: true, snapshotId: null, rebuildOfId: epubId });
        const failed = await auditOf(ctx.workspaceId, 'EXPORT_FAILED');
        expect(failed).toEqual([{ entityId: rebuilt.id, detailsJson: { bookId, kind: 'EPUB', reason: 'COVER_GONE' } }]);

        // The next (the twenty-first carried by an export, so its replacement keeps it): the second cover is held by its
        // queued build, so the third, the oldest one free, goes instead.
        await exportNaming(ctx, bookId, twentyFirst.id);
        const secondKey = (await coverRow(covers[1]))!.objectKey;
        const thirdKey = (await coverRow(covers[2]))!.objectKey;
        await upload(ctx, bookId);
        expect(await coverCount(bookId)).toBe(COVERS_KEPT_PER_BOOK_MAX);
        expect(await coverRow(covers[1])).not.toBeNull();
        expect(onDisk(secondKey)).toBe(true);
        expect(await coverRow(covers[2])).toBeNull();
        expect(onDisk(thirdKey)).toBe(false);
    });

    it('a rebuild of an export whose cover is gone writes its COVER_GONE row once: every later one, at once or after, answers it', async () => {
        // The final review's exports-4: the branch returns before the in-flight bound, so each call wrote another FAILED
        // row (and two audit rows), with nothing to bound them, and the exports page lists only the newest fifty.
        const ctx = workspaceCtx(await createAccount());
        const bookId = await bookWithScene(ctx);
        await upload(ctx, bookId);
        const epubId = await epubNow(ctx, bookId);
        // Its cover gone, as the cap or the retention leaves it (one statement: the CHECK pairs them).
        await runWithoutRls({ reason: 'test' }, (db) => db.export.update({ where: { id: epubId }, data: { coverId: null, coverGone: true } }));
        const jobs: unknown[] = [];
        const enqueue = async (payload: unknown) => void jobs.push(payload);
        const first = await rebuildExport(ctx, bookId, epubId, { enqueue });
        expect(first).toMatchObject({ status: 'FAILED', failureReason: 'COVER_GONE', rebuildOfId: epubId });
        const again = [await rebuildExport(ctx, bookId, epubId, { enqueue }), ...(await Promise.all(Array.from({ length: 6 }, () => rebuildExport(ctx, bookId, epubId, { enqueue }))))];
        expect(again.map((v) => v.id)).toEqual(Array(7).fill(first.id));
        expect(jobs).toHaveLength(0);
        const rows = await runWithoutRls({ reason: 'test' }, (db) => db.export.findMany({ where: { bookId, rebuildOfId: epubId }, select: { id: true, status: true, failureReason: true }, take: 50 }));
        expect(rows).toEqual([{ id: first.id, status: 'FAILED', failureReason: 'COVER_GONE' }]);
        expect((await auditOf(ctx.workspaceId, 'EXPORT_FAILED')).map((r) => r.entityId)).toEqual([first.id]);
        expect((await auditOf(ctx.workspaceId, 'EXPORT_REQUESTED')).filter((r) => r.entityId === first.id)).toHaveLength(1);
        // The COVER_GONE row itself records no version, so it cannot be rebuilt either.
        await expect(rebuildExport(ctx, bookId, first.id, { enqueue })).rejects.toMatchObject({ details: { reason: 'NOT_REBUILDABLE' } });
    });

    it('the exporter never builds a row whose cover is gone without its cover: it fails COVER_GONE', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = await bookWithScene(ctx);
        await upload(ctx, bookId);
        const epubId = await epubNow(ctx, bookId);
        const original = await exportRow(epubId);
        // A queued rebuild of it whose cover was deleted meanwhile (written as the database would hold it).
        const queued = await runWithoutRls({ reason: 'test' }, (db) =>
            db.export.create({
                data: { workspaceId: ctx.workspaceId, bookId, kind: 'EPUB', status: 'QUEUED', options: { bookFont: 'EB_GARAMOND', cover: true }, coverId: null, coverGone: true, snapshotId: original.snapshotId, rebuildOfId: epubId, requestedById: ctx.userId },
                select: { id: true },
            }),
        );
        expect(await executeExportBuild({ workspaceId: ctx.workspaceId, exportId: queued.id }, BASE)).toMatchObject({ status: 'FAILED', failureReason: 'COVER_GONE' });
        expect(await exportRow(queued.id)).toMatchObject({ status: 'FAILED', failureReason: 'COVER_GONE' });
    });
});

describe('the daily retention deletes a removed cover once no export naming it can still be rebuilt (owner decision 2026-12-22)', () => {
    it('keeps it while its EPUB can be rebuilt, deletes object then row once the version is gone, and never the current cover', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = await bookWithScene(ctx);
        const first = await upload(ctx, bookId);
        const epubId = await epubNow(ctx, bookId);
        const snapshotId = (await exportRow(epubId)).snapshotId!;
        // Replaced: kept, removed, because the EPUB carried it.
        const current = await upload(ctx, bookId);
        const firstKey = (await coverRow(first.id))!.objectKey;
        expect(await coverRow(first.id)).toMatchObject({ removedAt: expect.any(Date) });

        // Today its EPUB's file is kept; in a month the file is gone but its version is young: rebuildable, so kept.
        // (The job serves every workspace in the database, so its counts are other tests' too: rows are what is read.)
        await runExportRetention({ storage });
        expect(await coverRow(first.id)).not.toBeNull();
        const later = () => new Date(Date.now() + 31 * DAY);
        await runExportRetention({ storage, now: later });
        expect(await coverRow(first.id)).not.toBeNull();
        expect(await getExport(ctx, bookId, epubId)).toMatchObject({ status: 'EXPIRED', rebuildable: true, coverGone: false });

        // A storage that cannot delete the image keeps the row (the object goes first): due again next run.
        const failing: StorageProvider = Object.assign(Object.create(storage) as StorageProvider, {
            delete: async (key: string) => {
                if (key.includes('/covers/')) throw new Error('storage down');
                return storage.delete(key);
            },
        });
        await runWithoutRls({ reason: 'test' }, (db) => db.exportSnapshot.update({ where: { id: snapshotId }, data: { createdAt: new Date(Date.now() - 366 * DAY), lastUsedAt: new Date(Date.now() - 366 * DAY) } }));
        const refused = await runExportRetention({ storage: failing, now: later });
        expect(refused.coversDeleted).toBe(0);
        expect(refused.snapshotsExpired).toBeGreaterThanOrEqual(1);
        expect(refused.failedWorkspaces).toBeGreaterThanOrEqual(1);
        expect(await runWithoutRls({ reason: 'test' }, (db) => db.exportSnapshot.count({ where: { id: snapshotId } }))).toBe(0);
        expect(await coverRow(first.id)).not.toBeNull();
        expect(onDisk(firstKey)).toBe(true);
        expect(await exportRow(epubId)).toMatchObject({ coverId: first.id, coverGone: false });

        // Its version gone, no export naming it can be rebuilt: the image and then the row go, the export told.
        const result = await runExportRetention({ storage, now: later });
        expect(result.coversDeleted).toBeGreaterThanOrEqual(1);
        expect(await coverRow(first.id)).toBeNull();
        expect(onDisk(firstKey)).toBe(false);
        expect(await exportRow(epubId)).toMatchObject({ coverId: null, coverGone: true, snapshotId: null });
        // Its view: not rebuildable, for its version first (the page names that cause, not the cap's).
        expect(await getExport(ctx, bookId, epubId)).toMatchObject({ status: 'EXPIRED', rebuildable: false, versionGone: true, coverGone: true, versionKeptUntil: null });
        expect(await auditOf(ctx.workspaceId, 'EXPORT_COVER_DELETED')).toEqual([{ entityId: first.id, detailsJson: { bookId, reason: 'RETENTION', exportsNamingIt: 1 } }]);
        // The current cover is never the retention's, whatever its age; a second run deletes nothing more.
        await runWithoutRls({ reason: 'test' }, (db) => db.exportCover.update({ where: { id: current.id }, data: { createdAt: new Date(Date.now() - 400 * DAY) } }));
        await runExportRetention({ storage, now: later });
        expect(await coverRow(current.id)).toMatchObject({ removedAt: null });
        expect(await auditOf(ctx.workspaceId, 'EXPORT_COVER_DELETED')).toHaveLength(1);
    });

    it('a removed cover a build is waiting on, or one whose export’s version was used within the year, is kept', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = await bookWithScene(ctx);
        const waited = await upload(ctx, bookId);
        const queuedId = await exportNaming(ctx, bookId, waited.id, 'QUEUED');
        const rebuildable = await upload(ctx, bookId);
        const epubId = await epubNow(ctx, bookId);
        await upload(ctx, bookId);
        // Both removed. The second's EPUB recorded a version an export used today.
        expect(await exportRow(epubId)).toMatchObject({ coverId: rebuildable.id });
        const later = () => new Date(Date.now() + 31 * DAY);
        // The waiting build is lost by then (the job writes it FAILED INTERRUPTED first) — so it is settled, and its
        // cover, named by nothing that can be rebuilt (it recorded no version), goes; the other stays.
        const result = await runExportRetention({ storage, now: later });
        expect(result.interrupted).toBeGreaterThanOrEqual(1);
        expect(await exportRow(queuedId)).toMatchObject({ status: 'FAILED', failureReason: 'INTERRUPTED' });
        expect(await coverRow(waited.id)).toBeNull();
        expect(await exportRow(queuedId)).toMatchObject({ coverId: null, coverGone: true });
        expect(await coverRow(rebuildable.id)).not.toBeNull();

        // Within its life, a build still waiting holds its cover whatever its version.
        const held = await upload(ctx, bookId);
        await exportNaming(ctx, bookId, held.id, 'QUEUED');
        await upload(ctx, bookId);
        await runExportRetention({ storage });
        expect(await coverRow(held.id)).not.toBeNull();
    });
});
