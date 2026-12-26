/**
 * The exporter's two bible kinds keep the bible's own bounds (audit A-58 and A-115, second round): the PDF reads a
 * smaller bible than the bundle (`BIBLE_PDF_MAX_STORED_BYTES`, asked before one value is decrypted) and lays out at
 * most `BIBLE_PDF_MAX_LAID_OUT_CHARS` characters, whatever recorded version it is built from (a rebuild's was read
 * under the bounds of its day), because the exporter's heap is 384 MB and PDFKit holds every page until the end. Each
 * refusal is the named failure `BIBLE_TOO_LARGE`, never an internal error; the Markdown bundle of the same bible builds.
 *
 * The real bounds are millions; this file lowers them (and only them) so a small bible crosses each one.
 */
jest.mock('@/app-layer/schemas/bible-transfer', () => ({ ...jest.requireActual('@/app-layer/schemas/bible-transfer') }));
jest.mock('@/lib/bible/transfer-limits', () => ({ ...jest.requireActual('@/lib/bible/transfer-limits') }));

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { getExport, rebuildExport, requestExport } from '@/app-layer/usecases/exports';
import { executeExportBuild, type ExportBuildDeps } from '@/app-layer/usecases/export-build';
import { LocalStorageProvider } from '@/lib/storage/local-provider';
import type { ScanResult } from '@/lib/storage/av-scan';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(180_000);

type Transfer = typeof import('@/app-layer/schemas/bible-transfer');
const transfer = jest.requireMock<Transfer>('@/app-layer/schemas/bible-transfer');
type Limits = typeof import('@/lib/bible/transfer-limits');
const limits = jest.requireMock<Limits>('@/lib/bible/transfer-limits');
const real = { pdfStored: transfer.BIBLE_PDF_MAX_STORED_BYTES, laidOut: limits.BIBLE_PDF_MAX_LAID_OUT_CHARS };

const STORAGE_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-export-bible-'));
const previousRoot = process.env.FILE_STORAGE_ROOT;
process.env.FILE_STORAGE_ROOT = STORAGE_ROOT;
const storage = new LocalStorageProvider();

afterEach(() => {
    Object.assign(transfer, { BIBLE_PDF_MAX_STORED_BYTES: real.pdfStored });
    Object.assign(limits, { BIBLE_PDF_MAX_LAID_OUT_CHARS: real.laidOut });
});
afterAll(async () => {
    if (previousRoot === undefined) delete process.env.FILE_STORAGE_ROOT;
    else process.env.FILE_STORAGE_ROOT = previousRoot;
    fs.rmSync(STORAGE_ROOT, { recursive: true, force: true });
    await prisma.$disconnect();
});

const clean = async (): Promise<ScanResult> => ({ status: 'CLEAN', engine: 'test', durationMs: 0 });
const DEPS: ExportBuildDeps = { storage, scan: clean };

type Ctx = ReturnType<typeof workspaceCtx>;

/** Request (or rebuild), then run the queued job as the exporter would; the export's view after. */
async function build(ctx: Ctx, bookId: string, request: () => Promise<{ id: string }>, jobs: Array<{ workspaceId: string; exportId: string }>) {
    const requested = await request();
    const outcome = await executeExportBuild(jobs.pop()!, DEPS);
    return { requested, outcome, view: await getExport(ctx, bookId, requested.id) };
}

async function wordyBible(ctx: Ctx) {
    const book = await createBook(ctx, { title: 'Wordy' });
    await createElement(ctx, book.id, { kind: 'THEME', name: 'Theme', fields: [{ key: 'stance', value: `<p>${'word '.repeat(2_000)}</p>` }] });
    return book.id;
}

it('fails a bible PDF BIBLE_TOO_LARGE past its own stored bound, and builds the same bible’s Markdown', async () => {
    const ctx = workspaceCtx(await createAccount());
    const bookId = await wordyBible(ctx);
    Object.assign(transfer, { BIBLE_PDF_MAX_STORED_BYTES: 1_000 });
    const jobs: Array<{ workspaceId: string; exportId: string }> = [];
    const enqueue = async (payload: { workspaceId: string; exportId: string }) => void jobs.push(payload);
    const pdf = await build(ctx, bookId, () => requestExport(ctx, bookId, { kind: 'BIBLE_PDF' }, { enqueue }), jobs);
    expect(pdf.outcome).toMatchObject({ status: 'FAILED', failureReason: 'BIBLE_TOO_LARGE' });
    const md = await build(ctx, bookId, () => requestExport(ctx, bookId, { kind: 'BIBLE_MARKDOWN' }, { enqueue }), jobs);
    expect(md.outcome).toMatchObject({ status: 'READY' });
});

it('fails a rebuild BIBLE_TOO_LARGE when its recorded version lays out more than the PDF may, though it was built before', async () => {
    const ctx = workspaceCtx(await createAccount());
    const bookId = await wordyBible(ctx);
    const jobs: Array<{ workspaceId: string; exportId: string }> = [];
    const enqueue = async (payload: { workspaceId: string; exportId: string }) => void jobs.push(payload);
    const first = await build(ctx, bookId, () => requestExport(ctx, bookId, { kind: 'BIBLE_PDF' }, { enqueue }), jobs);
    expect(first.outcome).toMatchObject({ status: 'READY' });
    // The same recorded version, under a bound it passes: the rebuild is refused by name, nothing internal.
    Object.assign(limits, { BIBLE_PDF_MAX_LAID_OUT_CHARS: 1_000 });
    const rebuilt = await build(ctx, bookId, () => rebuildExport(ctx, bookId, first.requested.id, { enqueue }), jobs);
    expect(rebuilt.outcome).toMatchObject({ status: 'FAILED', failureReason: 'BIBLE_TOO_LARGE' });
});
