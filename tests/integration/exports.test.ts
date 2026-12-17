/**
 * Exports against a real database (Phase 6.2, D39), through the product's own usecases and the exporter's job body:
 * a request queues ONE job naming ids only, the build reads the manuscript as it stands (deleted scenes, chapters and
 * parts left out), records the version, scans, seals and stores the file under the workspace, and marks it READY; a
 * signed URL serves it to the person it was issued to and nobody else; READER is refused, another workspace sees
 * nothing, an empty book is refused by name (rule 6); the retention keeps only the newest of a kind and deletes the
 * rest's files, which a rebuild from the recorded version makes again byte for byte; the scene purge and the book
 * purge take what they must. Audit rows carry ids and codes, never the book's text.
 *
 * The real tools (EPUBCheck over a real EPUB, Paged.js in headless Chromium) run when EXPORT_TOOLS=1, which CI's Test
 * job sets after installing them; with it set, a missing tool FAILS those tests rather than skipping them.
 */
import { createHash, randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { prisma } from '@/lib/db';
import { createBook, deleteBook } from '@/app-layer/usecases/books';
import { patchBook } from '../helpers/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { createChapter, createPart, createScene, deleteChapter, deletePart, deleteScene } from '@/app-layer/usecases/manuscript';
import { saveSceneText } from '@/app-layer/usecases/manuscript-scenes';
import { getExport, getExportsPage, issueExportDownload, rebuildExport, removeExportCover, requestExport, serveExportDownload, uploadExportCover } from '@/app-layer/usecases/exports';
import { executeExportBuild, type ExportBuildDeps } from '@/app-layer/usecases/export-build';
import { runExportRetention } from '@/app-layer/usecases/export-retention';
import { purgeDeletedBooks } from '@/app-layer/usecases/book-purge';
import { purgeDeletedScenes } from '@/app-layer/usecases/scene-purge';
import { readZip, writeZip } from '@/lib/archive/zip';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { epubcheckConfigured, runEpubcheck } from '@/lib/export/epubcheck';
import { TRIM_SIZES, trimSizePoints } from '@/lib/export/trim-sizes';
import { printHtml } from '@/lib/export/print-html';
import { renderPrintPdf } from '@/lib/export/chromium-pdf';
import { LocalStorageProvider } from '@/lib/storage/local-provider';
import type { ScanResult } from '@/lib/storage/av-scan';
import { backdateSceneDeletion } from '../helpers/scene-purge';
import { pdfText } from '../helpers/pdf-text';
import { fakeEpubcheck as fakeEpubcheckWith, png } from '../helpers/exports';
import { makePayload, para, run } from '../helpers/export-payload';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(180_000);

const STORAGE_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-exports-'));
const previousRoot = process.env.FILE_STORAGE_ROOT;
process.env.FILE_STORAGE_ROOT = STORAGE_ROOT;
const storage = new LocalStorageProvider();

afterAll(async () => {
    if (previousRoot === undefined) delete process.env.FILE_STORAGE_ROOT;
    else process.env.FILE_STORAGE_ROOT = previousRoot;
    fs.rmSync(STORAGE_ROOT, { recursive: true, force: true });
    await prisma.$disconnect();
});

const LIMITS = { maxEntries: 500, maxEntryBytes: 64 * 1024 * 1024, maxTotalBytes: 256 * 1024 * 1024, maxRatio: 10_000 };
const clean = async (): Promise<ScanResult> => ({ status: 'CLEAN', engine: 'test', durationMs: 0 });
const infected = async (): Promise<ScanResult> => ({ status: 'INFECTED', threat: 'Eicar-Test-Signature', engine: 'test', durationMs: 0 });
/** A marker in the book's text, looked for in every place it must never reach. */
const MARK = `zq${randomBytes(4).toString('hex')}`;

const fakeEpubcheck = (passed: boolean) => fakeEpubcheckWith(passed, MARK);

async function noPdf(): Promise<never> {
    throw new Error('this test renders no PDF');
}

const BASE: ExportBuildDeps = { storage, scan: clean, epubcheck: fakeEpubcheck(true), renderPdf: noPdf as unknown as ExportBuildDeps['renderPdf'] };

type Ctx = ReturnType<typeof workspaceCtx>;

/** The enqueue, kept: each request's job payload (ids only) for the test to run as the exporter would. */
function queue() {
    const jobs: Array<{ payload: { workspaceId: string; exportId: string }; jobId: string }> = [];
    return { jobs, enqueue: async (payload: { workspaceId: string; exportId: string }, jobId: string) => jobs.push({ payload, jobId }) };
}

async function bookWithScenes(ctx: Ctx, texts: string[] = [`<p>The lamp was dark ${MARK}.</p>`, '<p>Morning came grey.</p>']) {
    const book = await createBook(ctx, { title: `Exports ${randomBytes(3).toString('hex')}` });
    const chapter = await createChapter(ctx, book.id, { title: 'One' });
    const scenes: string[] = [];
    for (const [i, html] of texts.entries()) {
        const scene = await createScene(ctx, book.id, { chapterId: chapter.id, title: `Scene ${i + 1}` });
        await saveSceneText(ctx, book.id, scene.id, { html, baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
        scenes.push(scene.id);
    }
    return { bookId: book.id, chapterId: chapter.id, scenes };
}

/** Request, then run the queued job as the exporter would; the export's view after. */
async function exportNow(ctx: Ctx, bookId: string, request: Record<string, unknown>, deps: ExportBuildDeps = BASE) {
    const q = queue();
    const requested = await requestExport(ctx, bookId, request, { enqueue: q.enqueue });
    expect(q.jobs).toHaveLength(1);
    const outcome = await executeExportBuild(q.jobs[0].payload, deps);
    return { requested, outcome, job: q.jobs[0], view: await getExport(ctx, bookId, requested.id) };
}

/** Download as `ctx`: issue the signed URL, then serve it. */
async function download(ctx: Ctx, bookId: string, exportId: string) {
    const issued = await issueExportDownload(ctx, bookId, exportId, 'https://app.example');
    const url = new URL(issued.url);
    return { issued, url, served: await serveExportDownload(ctx, bookId, exportId, { expires: url.searchParams.get('expires'), sig: url.searchParams.get('sig') }, { storage }) };
}

function docxText(bytes: Uint8Array): string {
    const xml = new TextDecoder().decode(readZip(bytes, LIMITS).get('word/document.xml')!);
    return [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(' ');
}

async function auditRows(workspaceId: string) {
    return runWithoutRls({ reason: 'test' }, (db) => db.auditLog.findMany({ where: { workspaceId, action: { startsWith: 'EXPORT_' } }, orderBy: { createdAt: 'asc' }, select: { action: true, entityId: true, detailsJson: true }, take: 200 }));
}

async function exportRow(id: string) {
    return runWithoutRls({ reason: 'test' }, (db) => db.export.findUniqueOrThrow({ where: { id } }));
}

describe('request → job → ready → signed download', () => {
    it('queues one job naming ids only, builds the DOCX from the manuscript as it stands, and serves it to its requester', async () => {
        const account = await createAccount({ name: 'Ada Lovelace' });
        const ctx = workspaceCtx(account);
        const { bookId } = await bookWithScenes(ctx);
        const q = queue();
        const requested = await requestExport(ctx, bookId, { kind: 'MANUSCRIPT_DOCX', docxFont: 'COURIER_NEW' }, { enqueue: q.enqueue });
        expect(requested.status).toBe('QUEUED');
        expect(q.jobs).toEqual([{ payload: { workspaceId: ctx.workspaceId, exportId: requested.id }, jobId: `export-build-${requested.id}` }]);
        expect(JSON.stringify(q.jobs)).not.toContain(MARK);

        expect(await executeExportBuild(q.jobs[0].payload, BASE)).toMatchObject({ ran: true, status: 'READY' });
        // A second delivery of the same job does nothing.
        expect(await executeExportBuild(q.jobs[0].payload, BASE)).toMatchObject({ ran: false });

        const view = await getExport(ctx, bookId, requested.id);
        expect(view).toMatchObject({ status: 'READY', kind: 'MANUSCRIPT_DOCX', downloadable: true, rebuildable: true, options: { docxFont: 'COURIER_NEW' } });
        expect(view.fileName).toMatch(/\.docx$/);
        expect(new Date(view.expiresAt!).getTime() - new Date(view.finishedAt!).getTime()).toBe(30 * 24 * 3600 * 1000);

        // Stored under the workspace, sealed: the object on disk is not the file.
        const row = await exportRow(requested.id);
        expect(row.objectKey).toBe(`workspaces/${ctx.workspaceId}/exports/${bookId}/${requested.id}`);
        expect(row.scanStatus).toBe('CLEAN');
        const onDisk = fs.readFileSync(path.join(STORAGE_ROOT, row.objectKey!));
        expect(onDisk.subarray(0, 2).toString('latin1')).not.toBe('PK');
        expect(onDisk.includes(Buffer.from(MARK))).toBe(false);

        const { issued, url, served } = await download(ctx, bookId, requested.id);
        expect(url.origin).toBe('https://app.example');
        expect(url.pathname).toBe(`/api/w/${ctx.workspaceSlug}/books/${bookId}/exports/${requested.id}/file`);
        expect(new Date(issued.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(300_000);
        expect(served.contentType).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        expect(createHash('sha256').update(served.bytes).digest('hex')).toBe(row.sha256);
        const text = docxText(served.bytes);
        expect(text).toContain(MARK);
        expect(text).toContain('Morning came grey.');
        expect(text).toContain('Lovelace');

        // Audit: requested, ready, downloaded — ids and codes, never the text.
        const audit = await auditRows(ctx.workspaceId);
        expect(audit.map((a) => (a as { action: string }).action)).toEqual(expect.arrayContaining(['EXPORT_REQUESTED', 'EXPORT_READY', 'EXPORT_DOWNLOADED']));
        expect(JSON.stringify(audit)).not.toContain(MARK);
    });

    it('a signed URL opens for the person it was issued to, until it expires, and for nobody else', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        const editorUser = await createBareUser();
        await addMember(ctx.workspaceId, editorUser.id, 'EDITOR');
        const editor = workspaceCtx({ userId: editorUser.id, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug }, 'EDITOR');
        const { bookId } = await bookWithScenes(ctx);
        const { requested } = await exportNow(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' });
        const issued = await issueExportDownload(ctx, bookId, requested.id, 'https://app.example');
        const url = new URL(issued.url);
        const query = { expires: url.searchParams.get('expires'), sig: url.searchParams.get('sig') };

        // The editor may export and download, but not with the owner's link.
        await expect(serveExportDownload(editor, bookId, requested.id, query, { storage })).rejects.toMatchObject({ status: 403, details: { reason: 'LINK_INVALID' } });
        // Past its five minutes it opens nothing.
        await expect(serveExportDownload(ctx, bookId, requested.id, query, { storage, now: Date.now() + 301_000 })).rejects.toMatchObject({ status: 403, details: { reason: 'LINK_EXPIRED' } });
        // Altered, or for another export, nothing either.
        await expect(serveExportDownload(ctx, bookId, requested.id, { ...query, sig: (query.sig![0] === 'x' ? 'y' : 'x') + query.sig!.slice(1) }, { storage })).rejects.toMatchObject({ status: 403 });
        await expect(serveExportDownload(ctx, bookId, requested.id, { expires: null, sig: null }, { storage })).rejects.toMatchObject({ status: 403 });
        // Its own link works for the editor.
        expect((await download(editor, bookId, requested.id)).served.bytes.length).toBeGreaterThan(0);
    });

    it('builds the bible as Markdown and as PDF', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: 'Bible only' });
        await createElement(ctx, book.id, { kind: 'CHARACTER', name: `Wren ${MARK}` });
        const md = await exportNow(ctx, book.id, { kind: 'BIBLE_MARKDOWN' });
        expect(md.view).toMatchObject({ status: 'READY' });
        const files = readZip((await download(ctx, book.id, md.requested.id)).served.bytes, LIMITS);
        expect([...files.keys()]).toEqual(expect.arrayContaining(['manifest.json', 'book.md']));
        expect([...files.values()].some((v) => Buffer.from(v).includes(Buffer.from(MARK)))).toBe(true);
        const pdf = await exportNow(ctx, book.id, { kind: 'BIBLE_PDF' });
        expect(pdf.view.status).toBe('READY');
        expect((await download(ctx, book.id, pdf.requested.id)).served.bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    });
});

describe('the byline (owner decision 2026-12-04)', () => {
    it('is the book’s pen name, else the workspace OWNER’s account name — never the requester’s — and a rebuild keeps the one it recorded', async () => {
        const ctx = workspaceCtx(await createAccount({ name: 'Ada Lovelace' }));
        const editorUser = await createBareUser();
        await prisma.user.update({ where: { id: editorUser.id }, data: { name: 'Quentin Requester' } });
        await addMember(ctx.workspaceId, editorUser.id, 'EDITOR');
        const editor = workspaceCtx({ userId: editorUser.id, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug }, 'EDITOR');
        const { bookId } = await bookWithScenes(ctx);
        await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Wren' });

        // No pen name: the EDITOR's export carries the OWNER's name.
        const before = await exportNow(editor, bookId, { kind: 'MANUSCRIPT_DOCX' });
        const beforeText = docxText((await download(editor, bookId, before.requested.id)).served.bytes);
        expect(beforeText).toContain('by Ada Lovelace');
        expect(beforeText).not.toContain('Quentin');
        const bibleBefore = await exportNow(editor, bookId, { kind: 'BIBLE_PDF' });
        const biblePdfBefore = pdfText((await download(editor, bookId, bibleBefore.requested.id)).served.bytes);
        expect(biblePdfBefore).toContain('By Ada Lovelace');
        expect(biblePdfBefore).not.toContain('Quentin');

        // A pen name: every export prints it instead.
        await patchBook(ctx, bookId, { penName: '<b>Mary</b> Shelley' });
        const after = await exportNow(editor, bookId, { kind: 'MANUSCRIPT_DOCX' });
        const afterText = docxText((await download(editor, bookId, after.requested.id)).served.bytes);
        expect(afterText).toContain('by Mary Shelley');
        expect(afterText).not.toContain('Lovelace');
        const bibleAfter = await exportNow(editor, bookId, { kind: 'BIBLE_PDF' });
        expect(pdfText((await download(editor, bookId, bibleAfter.requested.id)).served.bytes)).toContain('By Mary Shelley');
        const md = await exportNow(editor, bookId, { kind: 'BIBLE_MARKDOWN' });
        const bookMd = new TextDecoder().decode(readZip((await download(editor, bookId, md.requested.id)).served.bytes, LIMITS).get('book.md')!);
        expect(bookMd).toContain('penName: Mary Shelley');

        // The versions recorded before the pen name rebuild to the very same files.
        for (const first of [before, bibleBefore]) {
            const q = queue();
            const rebuilt = await rebuildExport(editor, bookId, first.requested.id, { enqueue: q.enqueue });
            expect(await executeExportBuild(q.jobs[0].payload, BASE)).toMatchObject({ status: 'READY' });
            expect((await exportRow(rebuilt.id)).sha256).toBe((await exportRow(first.requested.id)).sha256);
        }
    });
});

describe('who may export', () => {
    it('a READER is refused requesting, listing and downloading; an EDITOR is not', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        const { bookId } = await bookWithScenes(ctx);
        const { requested } = await exportNow(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' });
        const readerUser = await createBareUser();
        await addMember(ctx.workspaceId, readerUser.id, 'READER');
        const reader = workspaceCtx({ userId: readerUser.id, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug }, 'READER');
        await expect(requestExport(reader, bookId, { kind: 'MANUSCRIPT_DOCX' }, { enqueue: async () => undefined })).rejects.toMatchObject({ status: 403 });
        await expect(getExportsPage(reader, bookId)).rejects.toMatchObject({ status: 403 });
        await expect(issueExportDownload(reader, bookId, requested.id, 'https://app.example')).rejects.toMatchObject({ status: 403 });
        await expect(rebuildExport(reader, bookId, requested.id, { enqueue: async () => undefined })).rejects.toMatchObject({ status: 403 });
        await expect(uploadExportCover(reader, bookId, png(1600, 2560), { scan: clean, storage })).rejects.toMatchObject({ status: 403 });

        const editorUser = await createBareUser();
        await addMember(ctx.workspaceId, editorUser.id, 'EDITOR');
        const editor = workspaceCtx({ userId: editorUser.id, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug }, 'EDITOR');
        expect((await exportNow(editor, bookId, { kind: 'MANUSCRIPT_DOCX' })).view.status).toBe('READY');
    });

    it('a requester who lost the permission before the build gets a failure, not a file', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        const editorUser = await createBareUser();
        const member = await addMember(ctx.workspaceId, editorUser.id, 'EDITOR');
        const editor = workspaceCtx({ userId: editorUser.id, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug }, 'EDITOR');
        const { bookId } = await bookWithScenes(ctx);
        const q = queue();
        const requested = await requestExport(editor, bookId, { kind: 'MANUSCRIPT_DOCX' }, { enqueue: q.enqueue });
        await prisma.workspaceMembership.update({ where: { id: member.id }, data: { role: 'READER' } });
        expect(await executeExportBuild(q.jobs[0].payload, BASE)).toMatchObject({ status: 'FAILED', failureReason: 'REQUESTER_NOT_PERMITTED' });
        expect((await getExport(ctx, bookId, requested.id)).downloadable).toBe(false);
    });

    it('another workspace sees nothing: its book, its export and its job are not found', async () => {
        const a = workspaceCtx(await createAccount());
        const b = workspaceCtx(await createAccount());
        const { bookId } = await bookWithScenes(a);
        const { requested } = await exportNow(a, bookId, { kind: 'MANUSCRIPT_DOCX' });
        await expect(getExportsPage(b, bookId)).rejects.toMatchObject({ status: 404 });
        await expect(getExport(b, bookId, requested.id)).rejects.toMatchObject({ status: 404 });
        await expect(requestExport(b, bookId, { kind: 'MANUSCRIPT_DOCX' }, { enqueue: async () => undefined })).rejects.toMatchObject({ status: 404 });
        await expect(issueExportDownload(b, bookId, requested.id, 'https://app.example')).rejects.toMatchObject({ status: 404 });
        const own = await bookWithScenes(b);
        await expect(getExport(b, own.bookId, requested.id)).rejects.toMatchObject({ status: 404 });
        // A job naming the export under another workspace finds nothing to build.
        expect(await executeExportBuild({ workspaceId: b.workspaceId, exportId: requested.id }, BASE)).toMatchObject({ ran: false });
    });
});

describe('at most five in flight a book', () => {
    it('refuses the sixth, also when every request arrives at once (the count is taken under a lock)', async () => {
        const ctx = workspaceCtx(await createAccount());
        const { bookId } = await bookWithScenes(ctx);
        const q = queue();
        const outcomes = await Promise.allSettled(Array.from({ length: 12 }, () => requestExport(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' }, { enqueue: q.enqueue })));
        const made = outcomes.filter((o) => o.status === 'fulfilled');
        const refused = outcomes.filter((o): o is PromiseRejectedResult => o.status === 'rejected');
        expect(made).toHaveLength(5);
        expect(refused.map((r) => (r.reason as { details?: { reason?: string } }).details?.reason)).toEqual(Array(7).fill('EXPORTS_IN_FLIGHT'));
        const live = await runWithoutRls({ reason: 'test' }, (db) => db.export.count({ where: { bookId, status: { in: ['QUEUED', 'RUNNING'] } } }));
        expect(live).toBe(5);
        // A rebuild counts too, and so does one sent beside a request.
        const done = await executeExportBuild(q.jobs[0].payload, BASE);
        expect(done).toMatchObject({ status: 'READY' });
        const again = await Promise.allSettled([
            rebuildExport(ctx, bookId, q.jobs[0].payload.exportId, { enqueue: q.enqueue }),
            requestExport(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' }, { enqueue: q.enqueue }),
            rebuildExport(ctx, bookId, q.jobs[0].payload.exportId, { enqueue: q.enqueue }),
        ]);
        expect(again.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
    });

    it('a build its exporter lost holds no place, and the daily job writes it FAILED INTERRUPTED with its audit row', async () => {
        const ctx = workspaceCtx(await createAccount());
        const { bookId } = await bookWithScenes(ctx);
        const q = queue();
        const lost: string[] = [];
        for (let i = 0; i < 5; i++) lost.push((await requestExport(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' }, { enqueue: q.enqueue })).id);
        await expect(requestExport(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' }, { enqueue: q.enqueue })).rejects.toMatchObject({ details: { reason: 'EXPORTS_IN_FLIGHT' } });
        // Their exporter died: three never claimed for seven hours, two claimed and silent for over 30 minutes.
        const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000);
        await runWithoutRls({ reason: 'test' }, async (db) => {
            await db.export.updateMany({ where: { id: { in: lost.slice(0, 3) } }, data: { createdAt: hoursAgo(7) } });
            await db.export.updateMany({ where: { id: { in: lost.slice(3) } }, data: { status: 'RUNNING', startedAt: hoursAgo(0.52), createdAt: hoursAgo(0.6) } });
        });
        expect((await getExport(ctx, bookId, lost[0])).status).toBe('FAILED');
        // Five places free: five more are taken, and the sixth is refused.
        const fresh: string[] = [];
        for (let i = 0; i < 5; i++) fresh.push((await requestExport(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' }, { enqueue: q.enqueue })).id);
        await expect(requestExport(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' }, { enqueue: q.enqueue })).rejects.toMatchObject({ details: { reason: 'EXPORTS_IN_FLIGHT' } });

        const result = await runExportRetention({ storage });
        expect(result.interrupted).toBeGreaterThanOrEqual(5);
        const rows = await runWithoutRls({ reason: 'test' }, (db) => db.export.findMany({ where: { bookId }, select: { id: true, status: true, failureReason: true, finishedAt: true }, take: 20 }));
        for (const id of lost) expect(rows.find((r) => r.id === id)).toMatchObject({ status: 'FAILED', failureReason: 'INTERRUPTED', finishedAt: expect.any(Date) });
        for (const id of fresh) expect(rows.find((r) => r.id === id)).toMatchObject({ status: 'QUEUED' });
        const failedAudit = ((await auditRows(ctx.workspaceId)) as Array<{ action: string; entityId: string; detailsJson: unknown }>).filter((a) => a.action === 'EXPORT_FAILED');
        expect(failedAudit.map((a) => a.entityId).sort()).toEqual([...lost].sort());
        expect(failedAudit.every((a) => (a.detailsJson as { reason?: string }).reason === 'INTERRUPTED')).toBe(true);
        // A second run writes nothing more, and a late job for a written-off export builds nothing.
        expect((await runExportRetention({ storage })).interrupted).toBe(0);
        expect(await executeExportBuild({ workspaceId: ctx.workspaceId, exportId: lost[0] }, BASE)).toMatchObject({ ran: false });
    });
});

describe('what an export holds', () => {
    it('leaves deleted scenes, chapters and parts out, and records only the live scenes in its version', async () => {
        const ctx = workspaceCtx(await createAccount());
        const { bookId, chapterId, scenes } = await bookWithScenes(ctx, ['<p>Kept scene.</p>', `<p>Deleted scene ${MARK}.</p>`]);
        await deleteScene(ctx, bookId, scenes[1]);
        const gone = await createChapter(ctx, bookId, { title: 'Gone chapter' });
        const goneScene = await createScene(ctx, bookId, { chapterId: gone.id, title: 'x' });
        await saveSceneText(ctx, bookId, goneScene.id, { html: `<p>Chapter gone ${MARK}.</p>`, baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
        await deleteChapter(ctx, bookId, gone.id);
        const part = await createPart(ctx, bookId, { title: 'Gone part' });
        const partChapter = await createChapter(ctx, bookId, { title: 'In the gone part', partId: part.id });
        const partScene = await createScene(ctx, bookId, { chapterId: partChapter.id, title: 'y' });
        await saveSceneText(ctx, bookId, partScene.id, { html: `<p>Part gone ${MARK}.</p>`, baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
        await deletePart(ctx, bookId, part.id, 1);

        const { requested, view } = await exportNow(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' });
        expect(view.status).toBe('READY');
        const text = docxText((await download(ctx, bookId, requested.id)).served.bytes);
        expect(text).toContain('Kept scene.');
        expect(text).not.toContain(MARK);
        const row = await exportRow(requested.id);
        const snapshot = await runWithoutRls({ reason: 'test' }, (db) => db.exportSnapshot.findUniqueOrThrow({ where: { id: row.snapshotId! } }));
        expect(snapshot.sceneIds).toEqual([scenes[0]]);
        expect(chapterId).toBeTruthy();
    });

    it('the manuscript as Markdown (#86): the same version, no scene titles, no deleted scene, scenes parted', async () => {
        const ctx = workspaceCtx(await createAccount());
        const { bookId, scenes } = await bookWithScenes(ctx, ['<p>The lamp was dark.</p>', `<p>Deleted ${MARK}.</p>`, '<p>Morning came <em>grey</em>.</p>']);
        await deleteScene(ctx, bookId, scenes[1]);
        const docx = await exportNow(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' });
        const { requested, view } = await exportNow(ctx, bookId, { kind: 'MANUSCRIPT_MARKDOWN' });
        expect(view.status).toBe('READY');
        // One recorded version for both: the same content, one snapshot.
        expect((await exportRow(requested.id)).snapshotId).toBe((await exportRow(docx.requested.id)).snapshotId);
        const { served } = await download(ctx, bookId, requested.id);
        expect(served.contentType).toBe('text/markdown; charset=utf-8');
        expect(served.fileName).toMatch(/-manuscript\.md$/);
        const md = new TextDecoder().decode(served.bytes);
        expect(md).toContain('## One');
        expect(md).toContain('The lamp was dark.\n\n* * *\n\nMorning came *grey*.');
        expect(md).not.toContain(MARK);
        expect(md).not.toMatch(/Scene \d/);
        await expect(requestExport(ctx, (await createBook(ctx, { title: 'Nothing yet' })).id, { kind: 'MANUSCRIPT_MARKDOWN' }, { enqueue: async () => undefined })).rejects.toMatchObject({ status: 409, details: { reason: 'EMPTY_MANUSCRIPT' } });
    });

    it('refuses an empty book by name, at the request and again at the build', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: 'Empty' });
        await expect(requestExport(ctx, book.id, { kind: 'MANUSCRIPT_DOCX' }, { enqueue: async () => undefined })).rejects.toMatchObject({ status: 409, details: { reason: 'EMPTY_MANUSCRIPT' } });
        await expect(requestExport(ctx, book.id, { kind: 'BIBLE_MARKDOWN' }, { enqueue: async () => undefined })).rejects.toMatchObject({ status: 409, details: { reason: 'EMPTY_BIBLE' } });
        // A chapter with an empty scene is still no words.
        const chapter = await createChapter(ctx, book.id, { title: 'One' });
        await createScene(ctx, book.id, { chapterId: chapter.id, title: 'blank' });
        await expect(requestExport(ctx, book.id, { kind: 'EPUB' }, { enqueue: async () => undefined })).rejects.toMatchObject({ details: { reason: 'EMPTY_MANUSCRIPT' } });

        // Words when asked, none when built: the build refuses too, and stores nothing.
        const { bookId, scenes } = await bookWithScenes(ctx, ['<p>Only scene.</p>']);
        const q = queue();
        const requested = await requestExport(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' }, { enqueue: q.enqueue });
        await deleteScene(ctx, bookId, scenes[0]);
        expect(await executeExportBuild(q.jobs[0].payload, BASE)).toMatchObject({ status: 'FAILED', failureReason: 'EMPTY_MANUSCRIPT' });
        const row = await exportRow(requested.id);
        expect(row).toMatchObject({ status: 'FAILED', objectKey: null, snapshotId: null });
    });

    it('fails an infected file with a named reason and keeps no object', async () => {
        const ctx = workspaceCtx(await createAccount());
        const { bookId } = await bookWithScenes(ctx);
        const { requested, outcome } = await exportNow(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' }, { ...BASE, scan: infected });
        expect(outcome).toMatchObject({ status: 'FAILED', failureReason: 'SCAN_INFECTED' });
        expect(await exportRow(requested.id)).toMatchObject({ objectKey: null });
        expect(fs.existsSync(path.join(STORAGE_ROOT, `workspaces/${ctx.workspaceId}/exports/${bookId}/${requested.id}`))).toBe(false);
        await expect(issueExportDownload(ctx, bookId, requested.id, 'https://app.example')).rejects.toMatchObject({ details: { reason: 'EXPORT_NOT_READY' } });
    });
});

describe('EPUB validation and store readiness', () => {
    it('shows EPUBCheck’s messages and marks a failing EPUB, or one with no cover, not store-ready', async () => {
        const ctx = workspaceCtx(await createAccount());
        const { bookId } = await bookWithScenes(ctx);
        const failing = await exportNow(ctx, bookId, { kind: 'EPUB' }, { ...BASE, epubcheck: fakeEpubcheck(false) });
        expect(failing.view).toMatchObject({ status: 'READY', storeReady: false, downloadable: true });
        expect(failing.view.storeReadyReasons).toEqual(expect.arrayContaining(['EPUBCHECK_FAILED', 'NO_COVER']));
        expect(failing.view.validation).toMatchObject({ passed: false, counts: { error: 1 }, messages: [{ id: 'RSC-005', severity: 'ERROR', path: 'EPUB/ch1.xhtml', line: 3, column: 9, text: `Error while parsing "${MARK}"` }] });
        // The sentence is encrypted at rest and in no audit row; the codes are plain.
        const row = await exportRow(failing.requested.id);
        const raw = await prisma.$queryRaw<Array<{ v: string }>>`SELECT "validationMessages" AS v FROM "Export" WHERE id = ${failing.requested.id}`;
        expect(raw[0].v).toMatch(/^v2:/);
        expect(JSON.stringify(row.validation)).not.toContain(MARK);
        expect(JSON.stringify(await auditRows(ctx.workspaceId))).not.toContain(MARK);

        // A passing check with a cover that meets every store's minimum: store-ready.
        await uploadExportCover(ctx, bookId, png(1600, 2560), { scan: clean, storage });
        const ready = await exportNow(ctx, bookId, { kind: 'EPUB' });
        expect(ready.view).toMatchObject({ status: 'READY', storeReady: true, storeReadyReasons: [], hasCover: true });
        // A cover below a store's minimum: not store-ready, by name.
        await uploadExportCover(ctx, bookId, png(1000, 1600), { scan: clean, storage });
        expect((await exportNow(ctx, bookId, { kind: 'EPUB' })).view.storeReadyReasons).toEqual(['COVER_BELOW_STORE_MINIMUM']);
        // No validator: never store-ready.
        const unvalidated = await exportNow(ctx, bookId, { kind: 'EPUB' }, { ...BASE, epubcheck: undefined });
        if (!epubcheckConfigured()) expect(unvalidated.view.storeReadyReasons).toContain('NOT_VALIDATED');
        // Removing the cover: the next EPUB has none.
        expect(await removeExportCover(ctx, bookId)).toEqual({ removed: 1 });
        expect((await exportNow(ctx, bookId, { kind: 'EPUB' })).view.storeReadyReasons).toContain('NO_COVER');
    });

    it('refuses a cover that is not a JPEG or PNG by its bytes, and an infected one', async () => {
        const ctx = workspaceCtx(await createAccount());
        const { bookId } = await bookWithScenes(ctx);
        await expect(uploadExportCover(ctx, bookId, Buffer.from('GIF89a not a cover'), { scan: clean, storage })).rejects.toMatchObject({ status: 400, details: { reason: 'COVER_NOT_AN_IMAGE' } });
        await expect(uploadExportCover(ctx, bookId, png(1600, 2560), { scan: infected, storage })).rejects.toMatchObject({ details: { reason: 'UPLOAD_INFECTED' } });
        expect((await getExportsPage(ctx, bookId)).cover).toBeNull();
        const cover = await uploadExportCover(ctx, bookId, png(1000, 1600), { scan: clean, storage });
        expect(cover).toMatchObject({ mediaType: 'image/png', width: 1000, height: 1600, belowStores: ['APPLE_BOOKS', 'KOBO'] });
    });
});

describe('retention and rebuilds', () => {
    it('keeps the newest of a kind, deletes the older file, and a rebuild from the recorded version is the same file', async () => {
        const ctx = workspaceCtx(await createAccount());
        const { bookId } = await bookWithScenes(ctx);
        const first = await exportNow(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' });
        const firstRow = await exportRow(first.requested.id);
        // The manuscript changes; the newer export of the kind makes the older one due at once.
        const scene = await createScene(ctx, bookId, { chapterId: (await createChapter(ctx, bookId, { title: 'Two' })).id, title: 'Later' });
        await saveSceneText(ctx, bookId, scene.id, { html: '<p>A later scene.</p>', baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
        const second = await exportNow(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' });
        // Another kind is untouched.
        const md = await exportNow(ctx, bookId, { kind: 'PRINT_PDF' }, { ...BASE, renderPdf: async () => ({ bytes: Buffer.from('%PDF-1.7\n%fake'), pages: 1 }) as never });

        const result = await runExportRetention({ storage, now: () => new Date(Date.now() + 1000) });
        expect(result.failedWorkspaces).toBe(0);
        expect(result.expired).toBeGreaterThanOrEqual(1);
        const expired = await getExport(ctx, bookId, first.requested.id);
        expect(expired).toMatchObject({ status: 'EXPIRED', downloadable: false, rebuildable: true });
        expect(fs.existsSync(path.join(STORAGE_ROOT, firstRow.objectKey!))).toBe(false);
        expect((await getExport(ctx, bookId, second.requested.id)).status).toBe('READY');
        expect((await getExport(ctx, bookId, md.requested.id)).status).toBe('READY');
        await expect(issueExportDownload(ctx, bookId, first.requested.id, 'https://app.example')).rejects.toMatchObject({ details: { reason: 'EXPORT_NOT_READY' } });

        // Rebuilt from its recorded version: the same bytes as the first file, not the later manuscript.
        const q = queue();
        const rebuilt = await rebuildExport(ctx, bookId, first.requested.id, { enqueue: q.enqueue });
        expect(await executeExportBuild(q.jobs[0].payload, BASE)).toMatchObject({ status: 'READY' });
        expect(rebuilt.rebuildOfId).toBe(first.requested.id);
        expect((await exportRow(rebuilt.id)).sha256).toBe(firstRow.sha256);
        expect(docxText((await download(ctx, bookId, rebuilt.id)).served.bytes)).not.toContain('A later scene.');
        // ... which is now the newest of its kind: the second becomes due.
        expect((await exportRow(second.requested.id)).expiresAt!.getTime()).toBeLessThanOrEqual(Date.now() + 1000);

        // Thirty days on, the newest goes too; its row stays, rebuildable.
        await runExportRetention({ storage, now: () => new Date(Date.now() + 31 * 24 * 3600 * 1000) });
        expect((await getExport(ctx, bookId, rebuilt.id)).status).toBe('EXPIRED');
        const audit = (await auditRows(ctx.workspaceId)) as Array<{ action: string }>;
        expect(audit.filter((a) => a.action === 'EXPORT_EXPIRED').length).toBeGreaterThanOrEqual(3);
        // A second run finds nothing more.
        expect((await runExportRetention({ storage, now: () => new Date(Date.now() + 31 * 24 * 3600 * 1000) })).expired).toBe(0);
    });

    it('two of a kind made ready at once keep only one: the newest-of-a-kind rule holds under concurrency', async () => {
        const ctx = workspaceCtx(await createAccount());
        const { bookId } = await bookWithScenes(ctx);
        const first = await exportNow(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' });
        // A new export of the same content (it shares the recorded version) and a rebuild of the first: no snapshot is
        // written by either, so the only thing they race on is the READY step.
        const q = queue();
        const a = await requestExport(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' }, { enqueue: q.enqueue });
        const b = await rebuildExport(ctx, bookId, first.requested.id, { enqueue: q.enqueue });
        // Hold the workspace's audit lock: the first build marks its row READY and makes the older ones due, then waits
        // to append its audit row; the second waits for it (on the first's row, or on a lock of the READY step), so
        // both READY transactions are open at once, as two exporters finishing together are.
        let release!: () => void;
        let held!: () => void;
        const isHeld = new Promise<void>((r) => (held = r));
        const holder = prisma.$transaction(
            async (tx) => {
                await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'audit:' + ctx.workspaceId}))`;
                held();
                await new Promise<void>((r) => (release = r));
            },
            { timeout: 60_000, maxWait: 10_000 },
        );
        await isHeld;
        const builds = q.jobs.map((j) => executeExportBuild(j.payload, BASE));
        const waiting = async () =>
            Number((await prisma.$queryRaw<Array<{ n: bigint }>>`SELECT count(*) AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)[0].n);
        for (let i = 0; i < 400 && (await waiting()) < 2; i++) await new Promise((r) => setTimeout(r, 25));
        expect(await waiting()).toBeGreaterThanOrEqual(2);
        release();
        await holder;
        expect((await Promise.all(builds)).map((o) => o.status)).toEqual(['READY', 'READY']);
        const rows = await runWithoutRls({ reason: 'test' }, (db) => db.export.findMany({ where: { bookId, status: 'READY' }, select: { id: true, expiresAt: true }, take: 10 }));
        const kept = rows.filter((r) => r.expiresAt!.getTime() > Date.now() + 86_400_000).map((r) => r.id);
        expect(kept).toHaveLength(1);
        expect([a.id, b.id]).toContain(kept[0]);
    });

    it('two first builds of the same content record it once and both finish (the snapshot is found, never raced)', async () => {
        const ctx = workspaceCtx(await createAccount());
        const { bookId } = await bookWithScenes(ctx);
        const q = queue();
        await requestExport(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' }, { enqueue: q.enqueue });
        await requestExport(ctx, bookId, { kind: 'PRINT_PDF' }, { enqueue: q.enqueue });
        // Hold the book's row: the first build's snapshot insert waits on its foreign key with the new row (and its
        // unique key) uncommitted, and the second build then looks for the same content and does not find it.
        let release!: () => void;
        let held!: () => void;
        const isHeld = new Promise<void>((r) => (held = r));
        const holder = prisma.$transaction(
            async (tx) => {
                await tx.$queryRaw`SELECT id FROM "Book" WHERE id = ${bookId} FOR UPDATE`;
                held();
                await new Promise<void>((r) => (release = r));
            },
            { timeout: 60_000, maxWait: 10_000 },
        );
        await isHeld;
        const waiting = async () => Number((await prisma.$queryRaw<Array<{ n: bigint }>>`SELECT count(*) AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)[0].n);
        const until = async (n: number) => {
            for (let i = 0; i < 400 && (await waiting()) < n; i++) await new Promise((r) => setTimeout(r, 25));
            expect(await waiting()).toBeGreaterThanOrEqual(n);
        };
        const pdf = { ...BASE, renderPdf: async () => ({ bytes: Buffer.from('%PDF-1.7\n%fake'), pages: 1 }) as never };
        const first = executeExportBuild(q.jobs[0].payload, pdf);
        await until(1);
        const second = executeExportBuild(q.jobs[1].payload, pdf);
        await until(2);
        release();
        await holder;
        expect((await Promise.all([first, second])).map((o) => o.status)).toEqual(['READY', 'READY']);
        const snaps = await runWithoutRls({ reason: 'test' }, (db) => db.export.findMany({ where: { bookId }, select: { snapshotId: true }, take: 5 }));
        expect(new Set(snaps.map((r) => r.snapshotId)).size).toBe(1);
    });

    it('a recorded version is kept a year from its last use, then deleted once no unexpired export names it (owner decision 2026-12-04, #88)', async () => {
        const ctx = workspaceCtx(await createAccount());
        const { bookId } = await bookWithScenes(ctx);
        const old = await exportNow(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' });
        const snapshotId = (await exportRow(old.requested.id)).snapshotId!;
        const recorded = (await runWithoutRls({ reason: 'test' }, (db) => db.exportSnapshot.findUniqueOrThrow({ where: { id: snapshotId }, select: { lastUsedAt: true } }))).lastUsedAt;
        expect(old.view.versionKeptUntil).toBe(new Date(recorded.getTime() + 365 * 86_400_000).toISOString());
        const snapshotLeft = () => runWithoutRls({ reason: 'test' }, (db) => db.exportSnapshot.count({ where: { id: snapshotId } }));
        // A year and a day old, but its file is still kept: the version stays.
        await runWithoutRls({ reason: 'test' }, (db) => db.exportSnapshot.update({ where: { id: snapshotId }, data: { createdAt: new Date(Date.now() - 366 * 86_400_000), lastUsedAt: new Date(Date.now() - 366 * 86_400_000) } }));
        await runExportRetention({ storage });
        expect(await snapshotLeft()).toBe(1);

        // A version under a year old whose files are all gone stays too.
        const young = await bookWithScenes(ctx);
        const youngExport = await exportNow(ctx, young.bookId, { kind: 'MANUSCRIPT_DOCX' });
        const youngSnapshot = (await exportRow(youngExport.requested.id)).snapshotId!;

        // Thirty-one days on, both files are deleted; only the year-old version goes with them.
        const later = () => new Date(Date.now() + 31 * 86_400_000);
        const result = await runExportRetention({ storage, now: later });
        expect(result.snapshotsExpired).toBeGreaterThanOrEqual(1);
        expect(await snapshotLeft()).toBe(0);
        expect(await runWithoutRls({ reason: 'test' }, (db) => db.exportSnapshot.count({ where: { id: youngSnapshot } }))).toBe(1);
        const view = await getExport(ctx, bookId, old.requested.id);
        expect(view).toMatchObject({ status: 'EXPIRED', rebuildable: false, versionGone: true, versionKeptUntil: null });
        await expect(rebuildExport(ctx, bookId, old.requested.id, { enqueue: async () => undefined })).rejects.toMatchObject({ status: 409, details: { reason: 'NOT_REBUILDABLE' } });
        const audit = (await auditRows(ctx.workspaceId)) as Array<{ action: string; entityId: string; detailsJson: unknown }>;
        expect(audit.filter((a) => a.action === 'EXPORT_SNAPSHOT_EXPIRED')).toEqual([{ action: 'EXPORT_SNAPSHOT_EXPIRED', entityId: snapshotId, detailsJson: { bookId, kind: 'MANUSCRIPT' } }]);
        // A second run deletes nothing more.
        expect((await runExportRetention({ storage, now: later })).snapshotsExpired).toBe(0);
    });

    it('every reuse renews the year (#88): an export of unchanged content and a rebuild both stamp the last use, and the page dates follow', async () => {
        const ctx = workspaceCtx(await createAccount());
        const { bookId } = await bookWithScenes(ctx);
        const first = await exportNow(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' });
        const snapshotId = (await exportRow(first.requested.id)).snapshotId!;
        const lastUse = async () => (await runWithoutRls({ reason: 'test' }, (db) => db.exportSnapshot.findUniqueOrThrow({ where: { id: snapshotId }, select: { createdAt: true, lastUsedAt: true } })));
        const ageTo = (days: number) => runWithoutRls({ reason: 'test' }, (db) => db.exportSnapshot.update({ where: { id: snapshotId }, data: { createdAt: new Date(Date.now() - days * 86_400_000), lastUsedAt: new Date(Date.now() - days * 86_400_000) } }));

        // Eleven months on, an export of the unchanged book names the same version and renews its year.
        await ageTo(330);
        const again = await exportNow(ctx, bookId, { kind: 'MANUSCRIPT_MARKDOWN' });
        expect((await exportRow(again.requested.id)).snapshotId).toBe(snapshotId);
        const renewed = await lastUse();
        expect(Date.now() - renewed.lastUsedAt.getTime()).toBeLessThan(60_000);
        expect(Date.now() - renewed.createdAt.getTime()).toBeGreaterThan(329 * 86_400_000);
        // Both exports' "kept until" date is a year from that last use.
        const keptUntil = new Date(renewed.lastUsedAt.getTime() + 365 * 86_400_000).toISOString();
        expect((await getExport(ctx, bookId, first.requested.id)).versionKeptUntil).toBe(keptUntil);
        expect((await getExport(ctx, bookId, again.requested.id)).versionKeptUntil).toBe(keptUntil);

        // A year and a month after its CREATION, with every file gone, it is still kept: its last use is recent.
        const muchLater = () => new Date(Date.now() + 60 * 86_400_000);
        await runExportRetention({ storage, now: muchLater });
        expect(await runWithoutRls({ reason: 'test' }, (db) => db.exportSnapshot.count({ where: { id: snapshotId } }))).toBe(1);

        // A rebuild renews it too.
        await ageTo(364);
        await rebuildExport(ctx, bookId, first.requested.id, { enqueue: async () => undefined });
        expect(Date.now() - (await lastUse()).lastUsedAt.getTime()).toBeLessThan(60_000);
    });

    it('a rebuild and the deletion of its year-old version never cross: whichever takes the book first decides', async () => {
        const waiting = async () => Number((await prisma.$queryRaw<Array<{ n: bigint }>>`SELECT count(*) AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)[0].n);
        const until = async (n: number) => {
            for (let i = 0; i < 400 && (await waiting()) < n; i++) await new Promise((r) => setTimeout(r, 25));
            expect(await waiting()).toBeGreaterThanOrEqual(n);
        };
        for (const first of ['rebuild', 'retention'] as const) {
            const ctx = workspaceCtx(await createAccount());
            const { bookId } = await bookWithScenes(ctx);
            const original = await exportNow(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' });
            const snapshotId = (await exportRow(original.requested.id)).snapshotId!;
            // The file is gone and the version is a year old: due, unless a rebuild names it first.
            await runWithoutRls({ reason: 'test' }, async (db) => {
                await db.exportSnapshot.update({ where: { id: snapshotId }, data: { createdAt: new Date(Date.now() - 366 * 86_400_000), lastUsedAt: new Date(Date.now() - 366 * 86_400_000) } });
                await db.export.update({ where: { id: original.requested.id }, data: { status: 'EXPIRED', objectKey: null, expiresAt: new Date(Date.now() - 1000) } });
            });
            let release!: () => void;
            let held!: () => void;
            const isHeld = new Promise<void>((r) => (held = r));
            const holder = prisma.$transaction(
                async (tx) => {
                    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'export-requests:' + bookId}))`;
                    held();
                    await new Promise<void>((r) => (release = r));
                },
                { timeout: 60_000, maxWait: 10_000 },
            );
            await isHeld;
            const base = await waiting();
            const startRebuild = () => rebuildExport(ctx, bookId, original.requested.id, { enqueue: async () => undefined }).then(
                (v) => ({ ok: true as const, v }),
                (err: unknown) => ({ ok: false as const, err }),
            );
            const startRetention = () => runExportRetention({ storage });
            const a = first === 'rebuild' ? startRebuild() : startRetention();
            await until(base + 1);
            const b = first === 'rebuild' ? startRetention() : startRebuild();
            await until(base + 2);
            release();
            await holder;
            const [rebuilt] = (first === 'rebuild' ? await Promise.all([a, b]) : (await Promise.all([b, a]))) as [Awaited<ReturnType<typeof startRebuild>>, unknown];
            const left = await runWithoutRls({ reason: 'test' }, (db) => db.exportSnapshot.count({ where: { id: snapshotId } }));
            if (first === 'rebuild') {
                // The rebuild's queued export now names the version, so the deletion keeps it.
                expect(rebuilt.ok).toBe(true);
                expect(left).toBe(1);
                if (rebuilt.ok) expect((await exportRow(rebuilt.v.id)).snapshotId).toBe(snapshotId);
            } else {
                // The version went first; the rebuild reads that and refuses by name (never a foreign-key failure).
                expect(left).toBe(0);
                expect(rebuilt.ok).toBe(false);
                if (!rebuilt.ok) expect(rebuilt.err).toMatchObject({ status: 409, details: { reason: 'NOT_REBUILDABLE' } });
            }
        }
    });

    it('the scene purge takes the versions holding the scene, and their files become due', async () => {
        const ctx = workspaceCtx(await createAccount());
        const { bookId, scenes } = await bookWithScenes(ctx);
        const { requested } = await exportNow(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' });
        const snapshotId = (await exportRow(requested.id)).snapshotId!;
        await deleteScene(ctx, bookId, scenes[0]);
        await backdateSceneDeletion(scenes[0]);
        expect((await purgeDeletedScenes()).failed).toBe(0);
        expect(await runWithoutRls({ reason: 'test' }, (db) => db.exportSnapshot.count({ where: { id: snapshotId } }))).toBe(0);
        const row = await exportRow(requested.id);
        expect(row.snapshotId).toBeNull();
        expect(row.expiresAt!.getTime()).toBeLessThanOrEqual(Date.now());
        await runExportRetention({ storage });
        expect(await getExport(ctx, bookId, requested.id)).toMatchObject({ status: 'EXPIRED', rebuildable: false });
        await expect(rebuildExport(ctx, bookId, requested.id, { enqueue: async () => undefined })).rejects.toMatchObject({ details: { reason: 'NOT_REBUILDABLE' } });
    });

    it('a rebuild running while the scene purge takes its version ends VERSION_GONE and keeps no file', async () => {
        const ctx = workspaceCtx(await createAccount());
        const { bookId, scenes } = await bookWithScenes(ctx);
        const { requested } = await exportNow(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' });
        await deleteScene(ctx, bookId, scenes[0]);
        await backdateSceneDeletion(scenes[0]);
        const q = queue();
        const rebuilt = await rebuildExport(ctx, bookId, requested.id, { enqueue: q.enqueue });
        // The purge runs while the rebuild is between its read of the version and its READY step.
        const scan: ExportBuildDeps['scan'] = async () => {
            expect((await purgeDeletedScenes()).failed).toBe(0);
            return clean();
        };
        expect(await executeExportBuild(q.jobs[0].payload, { ...BASE, scan })).toMatchObject({ status: 'FAILED', failureReason: 'VERSION_GONE' });
        const row = await exportRow(rebuilt.id);
        expect(row).toMatchObject({ status: 'FAILED', objectKey: null, snapshotId: null });
        expect(fs.existsSync(path.join(STORAGE_ROOT, `workspaces/${ctx.workspaceId}/exports/${bookId}/${rebuilt.id}`))).toBe(false);
    });

    it('the book purge deletes the book’s export files and covers', async () => {
        const ctx = workspaceCtx(await createAccount());
        const { bookId } = await bookWithScenes(ctx);
        await exportNow(ctx, bookId, { kind: 'MANUSCRIPT_DOCX' });
        await uploadExportCover(ctx, bookId, png(1600, 2560), { scan: clean, storage });
        const dir = path.join(STORAGE_ROOT, `workspaces/${ctx.workspaceId}/exports/${bookId}`);
        expect(fs.readdirSync(dir).length).toBeGreaterThan(0);
        await deleteBook(ctx, bookId);
        await prisma.book.update({ where: { id: bookId }, data: { deletedAt: new Date(Date.now() - 31 * 24 * 3600 * 1000) } });
        const result = await purgeDeletedBooks({ workspaceIds: [ctx.workspaceId], cursorName: `exports-test-${randomBytes(3).toString('hex')}`, storage });
        expect(result).toMatchObject({ purged: 1, failed: 0 });
        expect(fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).filter((f) => !String(f).includes('.tmp')).length : 0).toBe(0);
    });
});

// ─── The real tools (EXPORT_TOOLS=1: CI's Test job installs them and sets it) ───

const tools = process.env.EXPORT_TOOLS === '1';
(tools ? describe : describe.skip)('the real tools', () => {
    it('EPUBCheck validates a real EPUB, with and without a cover, as a separate process', async () => {
        expect(epubcheckConfigured()).toBe(true);
        const ctx = workspaceCtx(await createAccount());
        const { bookId } = await bookWithScenes(ctx, ['<p>First “scene”, <em>with</em> italics &amp; an ampersand.</p>', '<p>Second.</p><ul><li>a list</li></ul><blockquote><p>A quote.</p></blockquote>']);
        const real: ExportBuildDeps = { storage, scan: clean };
        const bare = await exportNow(ctx, bookId, { kind: 'EPUB', bookFont: 'LIBRE_BASKERVILLE' }, real);
        expect(bare.view.validation).toMatchObject({ passed: true, counts: { fatal: 0, error: 0 } });
        // The version the fetch script pins (EPUBCheck reports its own), run from its patched class path.
        const pinned = /^EPUBCHECK_VERSION=(\S+)$/m.exec(fs.readFileSync(path.join(__dirname, '../../scripts/fetch-epubcheck.sh'), 'utf8'))![1];
        expect(bare.view.validation!.version).toContain(pinned);
        expect(bare.view.storeReadyReasons).toEqual(['NO_COVER']);
        await uploadExportCover(ctx, bookId, png(1600, 2560), { scan: clean, storage });
        const covered = await exportNow(ctx, bookId, { kind: 'EPUB' }, real);
        expect(covered.view.validation).toMatchObject({ passed: true });
        expect(covered.view).toMatchObject({ storeReady: true, storeReadyReasons: [] });

        // And an invalid one is reported, not crashed on: a package with no mimetype and no container.
        const broken = await runEpubcheck(writeZip(new Map([['OEBPS/hello.xhtml', '<html/>']])));
        expect(broken.passed).toBe(false);
        expect(broken.counts.fatal + broken.counts.error).toBeGreaterThan(0);
        expect(broken.messages.map((m) => m.id)).toEqual(expect.arrayContaining([expect.stringMatching(/^(PKG|RSC)-\d{3}$/)]));
    });

    it('a hostile book fetches nothing while it is laid out, and neither does a hostile document handed to the renderer', async () => {
        // A loopback server stands in for the network: anything the renderer tried to load would arrive here.
        const hits: string[] = [];
        const server = http.createServer((req, res) => {
            hits.push(req.url ?? '');
            res.end('/* nothing */');
        });
        await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
        const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
        try {
            const attacks = [
                `<img src="${origin}/img">`,
                `<link rel="stylesheet" href="${origin}/link">`,
                `<style>@import url("${origin}/import"); body { background: url(${origin}/url) }</style>`,
                `<iframe src="${origin}/iframe"></iframe>`,
                `<script src="${origin}/script"></script><script>fetch("${origin}/fetch")</script>`,
                `<object data="${origin}/object"></object><video src="${origin}/video"></video>`,
            ];
            // 1. The author's text, every piece of it, through the product's own document.
            const hostile = makePayload({
                title: attacks[0],
                byline: attacks[1],
                parts: [{ title: attacks[2], chapters: [{ title: attacks[3], scenes: [[para(attacks[4]), para(run(attacks[5], { italic: true }))]] }] }],
            });
            const { html } = await printHtml(hostile, { trim: '5x8', font: 'EB_GARAMOND' });
            const pdf = await renderPrintPdf(html);
            expect(pdf.pages).toBeGreaterThanOrEqual(4);
            expect(hits).toEqual([]);
            // 2. The renderer's own walls, without the document's CSP: a document that asks for all of it gets none.
            const raw = `<!doctype html><html><head>${attacks[1]}${attacks[2]}</head><body>${attacks.join('')}<p>x</p><script>window.__inkquisitorPaged = { pages: 1 };</script></body></html>`;
            expect((await renderPrintPdf(raw)).pages).toBe(1);
            expect(hits).toEqual([]);
        } finally {
            await new Promise<void>((r) => server.close(() => r()));
        }
    });

    it('renders the print interior through Paged.js in headless Chromium at the trim size asked', async () => {
        const ctx = workspaceCtx(await createAccount());
        const { bookId } = await bookWithScenes(ctx);
        for (const trim of ['6x9', 'A5'] as const) {
            const { requested, view } = await exportNow(ctx, bookId, { kind: 'PRINT_PDF', trim, bookFont: 'EB_GARAMOND' }, { storage, scan: clean });
            expect(view).toMatchObject({ status: 'READY' });
            expect(view.pages).toBeGreaterThanOrEqual(4);
            const pdf = (await download(ctx, bookId, requested.id)).served.bytes.toString('latin1');
            const boxes = [...pdf.matchAll(/\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/g)].map((m) => [Number(m[3]) - Number(m[1]), Number(m[4]) - Number(m[2])]);
            expect(boxes.length).toBeGreaterThan(0);
            const want = trimSizePoints(TRIM_SIZES[trim]);
            for (const [w, h] of boxes) {
                expect(Math.abs(w - want.width)).toBeLessThan(1.5);
                expect(Math.abs(h - want.height)).toBeLessThan(1.5);
            }
            // The book font is embedded.
            expect(pdf).toMatch(/\/FontFile[23]?/);
            expect(pdf).toMatch(/EBGaramond|EB.?Garamond/);
        }
    });
});
