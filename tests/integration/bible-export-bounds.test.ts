/**
 * An export is only ever an archive the import takes back (Phase 1.3). A
 * bible whose bundle the import would refuse by its byte bounds — past the
 * upload bound, or a file or the whole past the zip reader's inflated bounds
 * — is refused `EXPORT_TOO_LARGE`, as one past the element or relation bound
 * is, rather than handed over as a download that will not import.
 *
 * The real bounds are tens of MiB; this file shrinks them (and only them) so
 * a small bible crosses each one.
 */
// A plain copy of the module, whose bounds the test then sets: the export
// reads them at call time.
jest.mock('@/app-layer/schemas/bible-transfer', () => ({ ...jest.requireActual('@/app-layer/schemas/bible-transfer') }));
jest.mock('@/lib/bible/transfer-limits', () => ({ ...jest.requireActual('@/lib/bible/transfer-limits') }));
// The zipping, counted: a bible too large for the bundle is refused before anything is zipped (audit A-115).
jest.mock('@/lib/archive/zip', () => {
    const actual = jest.requireActual('@/lib/archive/zip');
    return { ...actual, writeZipPaced: jest.fn(actual.writeZipPaced) };
});

import { randomBytes } from 'node:crypto';
import { prisma } from '@/lib/db';
import { BibleElementRepository, BibleFieldRepository, BibleRelationRepository } from '@/app-layer/repositories/bible.repository';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { addRelation } from '@/app-layer/usecases/bible-relations';
import { createBook } from '@/app-layer/usecases/books';
import { bibleBundleForWorkspaceExport, exportBibleBundle, exportBiblePdf } from '@/app-layer/usecases/bible-export';
import { writeZipPaced } from '@/lib/archive/zip';
import { bibleBuildSnapshot, tryTakeBibleBuild } from '@/lib/bible/build-gate';
import { __resetStreamCapacity, acquireStreamSlot, MAX_STREAMS_PER_WORKSPACE, streamCapacitySnapshot } from '@/lib/http/stream-capacity';
import { AppError } from '@/lib/errors/types';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

type Transfer = typeof import('@/app-layer/schemas/bible-transfer');
const transfer = jest.requireMock<Transfer>('@/app-layer/schemas/bible-transfer');
type Limits = typeof import('@/lib/bible/transfer-limits');
const limits = jest.requireMock<Limits>('@/lib/bible/transfer-limits');
const zipped = writeZipPaced as jest.MockedFunction<typeof writeZipPaced>;

// The verdicts are refusals, counts and bytes; the timeout only has to outlast a loaded machine building a PDF.
jest.setTimeout(120_000);

/** Turns of the event loop until `ready` holds (at most `max`): a build is under way while it waits. */
async function turnsUntil(ready: () => boolean, max = 10_000): Promise<void> {
    for (let i = 0; i < max && !ready(); i++) await new Promise<void>((resolve) => setImmediate(resolve));
    expect(ready()).toBe(true);
}

async function exportAuditRows(workspaceId: string): Promise<number> {
    return prisma.auditLog.count({ where: { workspaceId, action: 'BIBLE_EXPORTED' } });
}
const real = { uploadMax: transfer.BUNDLE_UPLOAD_MAX_BYTES, limits: transfer.BUNDLE_ZIP_LIMITS };
function setBounds(uploadMax: number, maxTotalBytes: number): void {
    Object.assign(transfer, { BUNDLE_UPLOAD_MAX_BYTES: uploadMax, BUNDLE_ZIP_LIMITS: { ...real.limits, maxTotalBytes } });
}

async function reasonOf(p: Promise<unknown>): Promise<unknown> {
    try {
        await p;
    } catch (err) {
        if (err instanceof AppError) return { status: err.status, ...(err.details as object) };
        throw err;
    }
    return 'exported';
}

it('refuses EXPORT_TOO_LARGE a bundle past the upload bound or the reader’s inflated total, and exports it within them', async () => {
    const ctx = workspaceCtx(await createAccount());
    const book = await createBook(ctx, { title: 'Large' });
    // Text that does not compress: the zip is about as large as its files.
    await createElement(ctx, book.id, { kind: 'THEME', name: 'Noise', fields: [{ key: 'stance', value: `<p>${randomBytes(30_000).toString('base64')}</p>` }] });

    expect(await reasonOf(exportBibleBundle(ctx, book.id))).toBe('exported');

    setBounds(20 * 1024, real.limits.maxTotalBytes);
    expect(await reasonOf(exportBibleBundle(ctx, book.id))).toMatchObject({ status: 400, reason: 'EXPORT_TOO_LARGE', what: 'bytes' });

    setBounds(real.uploadMax, 30 * 1024);
    zipped.mockClear();
    const audited = await exportAuditRows(ctx.workspaceId);
    expect(await reasonOf(exportBibleBundle(ctx, book.id))).toMatchObject({ status: 400, reason: 'EXPORT_TOO_LARGE', what: 'bytes', max: 30 * 1024 });
    // Refused at the file that passed the reader's total, as the files were built: nothing was zipped, and a refused
    // export records no export.
    expect(zipped).not.toHaveBeenCalled();
    expect(await exportAuditRows(ctx.workspaceId)).toBe(audited);
    setBounds(real.uploadMax, real.limits.maxTotalBytes);
});

describe('the stored-byte bound, measured before anything is decrypted (audit A-115)', () => {
    const realStored = transfer.BIBLE_EXPORT_MAX_STORED_BYTES;
    const realPdfStored = transfer.BIBLE_PDF_MAX_STORED_BYTES;
    afterEach(() => {
        Object.assign(transfer, { BIBLE_EXPORT_MAX_STORED_BYTES: realStored, BIBLE_PDF_MAX_STORED_BYTES: realPdfStored });
        jest.restoreAllMocks();
    });

    it('refuses the bundle and the PDF of a bible past it, without reading one field or relation', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: 'Stored' });
        const value = `<p>${randomBytes(6_000).toString('base64')}</p>`;
        await createElement(ctx, book.id, { kind: 'THEME', name: 'Weight', summary: 'A summary.', fields: [{ key: 'stance', value }] });
        expect(await reasonOf(exportBibleBundle(ctx, book.id))).toBe('exported');

        // Below the ciphertext of the one field: the bible is refused by the sum, not by reading it.
        Object.assign(transfer, { BIBLE_EXPORT_MAX_STORED_BYTES: value.length, BIBLE_PDF_MAX_STORED_BYTES: value.length });
        const fields = jest.spyOn(BibleFieldRepository, 'listForElements');
        const relations = jest.spyOn(BibleRelationRepository, 'listForBook');
        const elements = jest.spyOn(BibleElementRepository, 'listForExport');
        // One after the other: the process builds one bible at a time.
        for (const exported of [() => exportBibleBundle(ctx, book.id), () => exportBiblePdf(ctx, book.id)]) {
            expect(await reasonOf(exported())).toMatchObject({ status: 400, reason: 'EXPORT_TOO_LARGE', what: 'bytes', max: value.length });
        }
        expect(elements).not.toHaveBeenCalled();
        expect(fields).not.toHaveBeenCalled();
        expect(relations).not.toHaveBeenCalled();
    });

    it('reads a smaller bible for the PDF than for the bundle (audit A-58, second round): the bundle exports, the PDF is refused unread', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: 'Smaller' });
        await createElement(ctx, book.id, { kind: 'THEME', name: 'Weight', fields: [{ key: 'stance', value: `<p>${randomBytes(6_000).toString('base64')}</p>` }] });
        // The real bundle bound; a PDF bound below this bible's stored bytes.
        Object.assign(transfer, { BIBLE_PDF_MAX_STORED_BYTES: 1_000 });
        const elements = jest.spyOn(BibleElementRepository, 'listForExport');
        expect(await reasonOf(exportBiblePdf(ctx, book.id))).toMatchObject({ status: 400, reason: 'EXPORT_TOO_LARGE', what: 'bytes', max: 1_000 });
        expect(elements).not.toHaveBeenCalled();
        expect(await reasonOf(exportBibleBundle(ctx, book.id))).toBe('exported');
    });

    it('counts every stored text an export reads: names, summaries, fields, relation notes and fields', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: 'Counted' });
        const empty = await prisma.$transaction((db) => BibleElementRepository.storedBytesOfBook(db, ctx.workspaceId, book.id));
        expect(empty).toBe(0);
        const a = await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Ada', summary: 'First.' });
        const b = await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Bea', fields: [{ key: 'speaking_voice', value: '<p>Clipped.</p>' }] });
        await addRelation(ctx, book.id, { fromElementId: a.id, toElementId: b.id, type: 'related_to', note: 'Old friends.' });
        const stored = await prisma.$queryRaw<Array<{ bytes: number }>>`
            SELECT (
                (SELECT coalesce(sum(octet_length("name") + coalesce(octet_length("customLabel"), 0) + coalesce(octet_length("summary"), 0)), 0) FROM "BibleElement" WHERE "bookId" = ${book.id})
                + (SELECT coalesce(sum(octet_length(f."value")), 0) FROM "BibleField" f JOIN "BibleElement" e ON e."id" = f."elementId" WHERE e."bookId" = ${book.id})
                + (SELECT coalesce(sum(coalesce(octet_length("note"), 0)), 0) FROM "BibleRelation" WHERE "bookId" = ${book.id})
                + (SELECT coalesce(sum(octet_length(f."value")), 0) FROM "BibleRelationField" f JOIN "BibleRelation" r ON r."id" = f."relationId" WHERE r."bookId" = ${book.id})
            )::float8 AS "bytes"`;
        const measured = await prisma.$transaction((db) => BibleElementRepository.storedBytesOfBook(db, ctx.workspaceId, book.id));
        expect(measured).toBe(Number(stored[0].bytes));
        // The relation's note and the field are counted: more than the names and the summary alone.
        expect(measured).toBeGreaterThan('Ada'.length + 'Bea'.length + 'v2:'.length * 3);
    });
});

describe('the process’s export slots (audit A-58)', () => {
    afterEach(() => __resetStreamCapacity());

    it('refuses both downloads 429 STREAM_CAPACITY while the workspace holds every slot, and frees its own slot however it ends', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: 'Slots' });
        await createElement(ctx, book.id, { kind: 'THEME', name: 'Theme' });
        const held = Array.from({ length: MAX_STREAMS_PER_WORKSPACE }, () => acquireStreamSlot(ctx.workspaceId, 'export'));
        for (const exported of [() => exportBibleBundle(ctx, book.id), () => exportBiblePdf(ctx, book.id)]) {
            expect(await reasonOf(exported())).toMatchObject({ status: 429, reason: 'STREAM_CAPACITY', bound: 'WORKSPACE_AT_CAPACITY', retryAfterSeconds: expect.any(Number) });
        }
        for (const lease of held) if (typeof lease !== 'string') lease.release();
        expect(await reasonOf(exportBibleBundle(ctx, book.id))).toBe('exported');
        expect(await reasonOf(exportBiblePdf(ctx, book.id))).toBe('exported');
        // A refusal after the slot was taken frees it too.
        expect(await reasonOf(exportBiblePdf(ctx, 'no-such-book'))).toMatchObject({ status: 404 });
        expect(streamCapacitySnapshot()).toMatchObject({ total: 0, exports: 0 });
    });
});

describe('the PDF lays out a bounded number of characters (audit A-58, second round)', () => {
    const realLaidOut = limits.BIBLE_PDF_MAX_LAID_OUT_CHARS;
    afterEach(() => Object.assign(limits, { BIBLE_PDF_MAX_LAID_OUT_CHARS: realLaidOut }));

    it('refuses EXPORT_TOO_LARGE a PDF that would lay out more, records no export, and exports it within the bound', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: 'Printed' });
        await createElement(ctx, book.id, { kind: 'THEME', name: 'Theme', fields: [{ key: 'stance', value: `<p>${'word '.repeat(400)}</p>` }] });
        expect(await reasonOf(exportBiblePdf(ctx, book.id))).toBe('exported');
        const audited = await exportAuditRows(ctx.workspaceId);
        Object.assign(limits, { BIBLE_PDF_MAX_LAID_OUT_CHARS: 1_000 });
        expect(await reasonOf(exportBiblePdf(ctx, book.id))).toMatchObject({ status: 400, reason: 'EXPORT_TOO_LARGE', what: 'characters', max: 1_000 });
        expect(await exportAuditRows(ctx.workspaceId)).toBe(audited);
        // The bundle is not the PDF: it still exports.
        expect(await reasonOf(exportBibleBundle(ctx, book.id))).toBe('exported');
    });
});

describe('one bible build at a time in the process (audit A-58, A-115, second round)', () => {
    afterEach(() => expect(bibleBuildSnapshot()).toEqual({ held: 0, waiting: 0 }));

    it('refuses a second PDF 429 STREAM_CAPACITY while one is laying out, and the first completes', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: 'Busy' });
        const other = workspaceCtx(await createAccount());
        const otherBook = await createBook(other, { title: 'Elsewhere' });
        await createElement(other, otherBook.id, { kind: 'THEME', name: 'Theme' });
        // A PDF of many slices, so the first is still under way while the others are asked for.
        for (let i = 0; i < 20; i++) await createElement(ctx, book.id, { kind: 'CHARACTER', name: `Person ${i}`, summary: 'word '.repeat(1_000) });
        const first = reasonOf(exportBiblePdf(ctx, book.id));
        await turnsUntil(() => bibleBuildSnapshot().held === 1);
        // Another workspace's downloads too: the bound is the process's heap, not a workspace's share.
        const refused = await Promise.all([exportBiblePdf(ctx, book.id), exportBiblePdf(other, otherBook.id), exportBibleBundle(other, otherBook.id)].map(reasonOf));
        for (const r of refused) expect(r).toMatchObject({ status: 429, reason: 'STREAM_CAPACITY', bound: 'BIBLE_BUILDS_AT_CAPACITY', retryAfterSeconds: expect.any(Number) });
        expect(await first).toBe('exported');
        expect(await reasonOf(exportBiblePdf(other, otherBook.id))).toBe('exported');
    });

    it('lets the workspace export’s bundle wait its turn, refuses a download while it waits, and builds the download’s bytes', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: 'Waiting' });
        await createElement(ctx, book.id, { kind: 'THEME', name: 'Theme', summary: 'A summary.' });
        const held = tryTakeBibleBuild()!;
        const waiting = bibleBundleForWorkspaceExport(ctx, book.id);
        await turnsUntil(() => bibleBuildSnapshot().waiting === 1);
        expect(await reasonOf(exportBibleBundle(ctx, book.id))).toMatchObject({ status: 429, bound: 'BIBLE_BUILDS_AT_CAPACITY' });
        // Given back, the build goes to the export that waited: a download asking at that moment does not overtake it.
        held.release();
        expect(bibleBuildSnapshot()).toEqual({ held: 1, waiting: 0 });
        expect(await reasonOf(exportBibleBundle(ctx, book.id))).toMatchObject({ status: 429, bound: 'BIBLE_BUILDS_AT_CAPACITY' });
        const bundle = await waiting;
        expect(bundle).not.toBe('TOO_LARGE');
        const download = await exportBibleBundle(ctx, book.id);
        expect(Buffer.compare(Buffer.from((bundle as { bytes: Uint8Array }).bytes), Buffer.from(download.bytes))).toBe(0);
    });
});
