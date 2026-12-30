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
// The PDF's document, counted: a bible its pages send to the bible build is laid out once, under it.
jest.mock('@/lib/pdf/pdfKitFactory', () => {
    const actual = jest.requireActual('@/lib/pdf/pdfKitFactory');
    return { ...actual, createPdfDocument: jest.fn(actual.createPdfDocument) };
});

import { randomBytes } from 'node:crypto';
import { getRelationType } from '@/lib/bible/templates';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { prisma } from '@/lib/db';
import { BibleElementRepository, BibleFieldRepository, BibleRelationFieldRepository, BibleRelationRepository } from '@/app-layer/repositories/bible.repository';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { addRelation } from '@/app-layer/usecases/bible-relations';
import { createBook } from '@/app-layer/usecases/books';
import { bibleBundleForWorkspaceExport, exportBibleBundle, exportBiblePdf } from '@/app-layer/usecases/bible-export';
import { readZip, writeZipPaced } from '@/lib/archive/zip';
import { bibleBuildSnapshot, tryTakeBibleBuild } from '@/lib/bible/build-gate';
import { __resetStreamCapacity, acquireStreamSlot, MAX_STREAMS_PER_WORKSPACE, streamCapacitySnapshot } from '@/lib/http/stream-capacity';
import { AppError } from '@/lib/errors/types';
import { createPdfDocument } from '@/lib/pdf/pdfKitFactory';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

type Transfer = typeof import('@/app-layer/schemas/bible-transfer');
const transfer = jest.requireMock<Transfer>('@/app-layer/schemas/bible-transfer');
type Limits = typeof import('@/lib/bible/transfer-limits');
const limits = jest.requireMock<Limits>('@/lib/bible/transfer-limits');
const zipped = writeZipPaced as jest.MockedFunction<typeof writeZipPaced>;
const opened = createPdfDocument as jest.MockedFunction<typeof createPdfDocument>;

// The verdicts are refusals, counts and bytes; the timeout only has to outlast a loaded machine building a PDF.
jest.setTimeout(120_000);

/** Turns of the event loop until `ready` holds (at most `max`): a build is under way while it waits. */
async function turnsUntil(ready: () => boolean, max = 10_000): Promise<void> {
    for (let i = 0; i < max && !ready(); i++) await new Promise<void>((resolve) => setImmediate(resolve));
    expect(ready()).toBe(true);
}

/**
 * Run `work`, counting every time a Map's list of a bible's relations (a `BundleRelation`, by element id) or relation
 * lines (a `RelationLine`, by slug) was REPLACED by another list under the same key: what a grouping that copies an
 * element's list to append to it does once a relation, quadratic in the relations at one element (audit A-58, third
 * round), and a grouping that pushes onto it never does. Lists of anything else are not this export's.
 */
async function relationListReplacements<T>(work: () => Promise<T>): Promise<{ result: T; replaced: number }> {
    const set = Map.prototype.set;
    const get = Map.prototype.get;
    const ofRelations = (list: unknown[]) => {
        const first = list[0] as Record<string, unknown> | undefined;
        return first !== undefined && first !== null && typeof first === 'object' && (('to' in first && 'fields' in first) || ('label' in first && 'other' in first));
    };
    let replaced = 0;
    const spy = jest.spyOn(Map.prototype, 'set').mockImplementation(function (this: Map<unknown, unknown>, key: unknown, value: unknown) {
        const before = get.call(this, key);
        if (Array.isArray(before) && Array.isArray(value) && before !== value && ofRelations(value)) replaced++;
        return set.call(this, key, value);
    });
    try {
        return { result: await work(), replaced };
    } finally {
        spy.mockRestore();
    }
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
    afterEach(() => {
        __resetStreamCapacity();
        jest.restoreAllMocks();
    });

    it('refuses both downloads 429 STREAM_CAPACITY while the workspace holds every slot, and frees its own slot however it ends', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: 'Slots' });
        await createElement(ctx, book.id, { kind: 'THEME', name: 'Theme' });
        const held = Array.from({ length: MAX_STREAMS_PER_WORKSPACE }, () => acquireStreamSlot(ctx.workspaceId, 'export'));
        // The slot is asked before anything else: a refused download runs no query, the bible's measure included.
        const measured = jest.spyOn(BibleElementRepository, 'storedBytesOfBook');
        for (const exported of [() => exportBibleBundle(ctx, book.id), () => exportBiblePdf(ctx, book.id)]) {
            expect(await reasonOf(exported())).toMatchObject({ status: 429, reason: 'STREAM_CAPACITY', bound: 'WORKSPACE_AT_CAPACITY', retryAfterSeconds: expect.any(Number) });
        }
        expect(measured).not.toHaveBeenCalled();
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
    const realPages = limits.BIBLE_PDF_MAX_PAGES;
    afterEach(() => Object.assign(limits, { BIBLE_PDF_MAX_LAID_OUT_CHARS: realLaidOut, BIBLE_PDF_MAX_PAGES: realPages }));

    it('refuses EXPORT_TOO_LARGE a PDF that would hold more pages (third round), however few characters they hold', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: 'Lines' });
        // 400 one-character lines: 800 characters, about nine pages.
        await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Lines', summary: 'a\n'.repeat(400).trimEnd() });
        expect(await reasonOf(exportBiblePdf(ctx, book.id))).toBe('exported');
        const audited = await exportAuditRows(ctx.workspaceId);
        Object.assign(limits, { BIBLE_PDF_MAX_PAGES: 3 });
        expect(await reasonOf(exportBiblePdf(ctx, book.id))).toMatchObject({ status: 400, reason: 'EXPORT_TOO_LARGE', what: 'pages', max: 3 });
        expect(await exportAuditRows(ctx.workspaceId)).toBe(audited);
    });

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
    const realUngated = {
        bytes: transfer.BIBLE_BUILD_UNGATED_MAX_STORED_BYTES,
        relations: transfer.BIBLE_BUILD_UNGATED_MAX_RELATIONS,
        pages: transfer.BIBLE_PDF_UNGATED_MAX_PAGES,
    };
    afterEach(() => {
        Object.assign(transfer, { BIBLE_BUILD_UNGATED_MAX_STORED_BYTES: realUngated.bytes, BIBLE_BUILD_UNGATED_MAX_RELATIONS: realUngated.relations, BIBLE_PDF_UNGATED_MAX_PAGES: realUngated.pages });
        jest.restoreAllMocks();
        expect(bibleBuildSnapshot()).toEqual({ held: 0, waiting: 0 });
    });

    it('refuses a second PDF of a large bible 429 STREAM_CAPACITY while one is laying out, and the first completes', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: 'Busy' });
        // A PDF of many slices, large by its stored bytes.
        for (let i = 0; i < 20; i++) await createElement(ctx, book.id, { kind: 'CHARACTER', name: `Person ${i}`, summary: 'word '.repeat(1_000) });
        Object.assign(transfer, { BIBLE_BUILD_UNGATED_MAX_STORED_BYTES: 10_000 });
        // The first build is HELD OPEN, never raced: its document, opened under the bible build, does not end until this
        // test lets it. (Asked for while the first was merely "still under way", the second found the build given back
        // whenever a loaded machine took longer over its own reads than the first took to lay out.)
        const { createPdfDocument: open } = jest.requireActual<typeof import('@/lib/pdf/pdfKitFactory')>('@/lib/pdf/pdfKitFactory');
        let letEnd!: () => void;
        const mayEnd = new Promise<void>((resolve) => (letEnd = resolve));
        let atItsEnd!: () => void;
        const laidOut = new Promise<void>((resolve) => (atItsEnd = resolve));
        opened.mockClear();
        opened.mockImplementationOnce((...args) => {
            const doc = open(...args);
            const end = doc.end.bind(doc);
            doc.end = () => {
                atItsEnd();
                void mayEnd.then(() => end());
                return doc;
            };
            return doc;
        });
        const first = reasonOf(exportBiblePdf(ctx, book.id));
        // Every page of the first is laid out and held, and its build with them; had it ended already, that is said at once.
        await Promise.race([
            laidOut,
            first.then((ended) => {
                throw new Error(`the first download ended before its document did: ${JSON.stringify(ended)}`);
            }),
        ]);
        expect(bibleBuildSnapshot()).toEqual({ held: 1, waiting: 0 });
        try {
            expect(await reasonOf(exportBiblePdf(ctx, book.id))).toMatchObject({ status: 429, reason: 'STREAM_CAPACITY', bound: 'BIBLE_BUILDS_AT_CAPACITY', retryAfterSeconds: expect.any(Number) });
            // The refused one opened no document, and took nothing from the first.
            expect(opened).toHaveBeenCalledTimes(1);
            expect(bibleBuildSnapshot()).toEqual({ held: 1, waiting: 0 });
        } finally {
            letEnd();
        }
        expect(await first).toBe('exported');
        // Given back: the next download of the same bible is built.
        expect(await reasonOf(exportBiblePdf(ctx, book.id))).toBe('exported');
    });

    it('builds a small bible’s downloads while another workspace’s large build holds the gate (third round)', async () => {
        const large = workspaceCtx(await createAccount());
        const largeBook = await createBook(large, { title: 'Large' });
        await createElement(large, largeBook.id, { kind: 'THEME', name: 'Weight', summary: 'word '.repeat(1_000) });
        const small = workspaceCtx(await createAccount());
        const smallBook = await createBook(small, { title: 'Small' });
        await createElement(small, smallBook.id, { kind: 'THEME', name: 'Theme', summary: 'A few words.' });
        Object.assign(transfer, { BIBLE_BUILD_UNGATED_MAX_STORED_BYTES: 1_000 });
        // Another workspace's large build holds the gate.
        const held = tryTakeBibleBuild()!;
        try {
            expect(await reasonOf(exportBiblePdf(large, largeBook.id))).toMatchObject({ status: 429, bound: 'BIBLE_BUILDS_AT_CAPACITY' });
            expect(await reasonOf(exportBibleBundle(large, largeBook.id))).toMatchObject({ status: 429, bound: 'BIBLE_BUILDS_AT_CAPACITY' });
            expect(await reasonOf(exportBiblePdf(small, smallBook.id))).toBe('exported');
            expect(await reasonOf(exportBibleBundle(small, smallBook.id))).toBe('exported');
            // The workspace export's bundle of a small bible does not wait for the gate either.
            expect(await bibleBundleForWorkspaceExport(small, smallBook.id)).toMatchObject({ fileName: 'small-bible.zip' });
            expect(bibleBuildSnapshot()).toEqual({ held: 1, waiting: 0 });
        } finally {
            held.release();
        }
        expect(await reasonOf(exportBiblePdf(large, largeBook.id))).toBe('exported');
    });

    it('finds a bible large in its read, before anything is decrypted, and builds it under the gate: by its stored bytes, its relations or its PDF’s pages', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: 'Grown' });
        const lines = await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Lines', summary: 'a\n'.repeat(400).trimEnd() });
        const other = await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Other' });
        for (const type of ['related_to', 'mentor_of']) await addRelation(ctx, book.id, { fromElementId: lines.id, toElementId: other.id, type });
        const held = tryTakeBibleBuild()!;
        try {
            const elements = jest.spyOn(BibleElementRepository, 'listForExport');
            // Large by its stored bytes: the read stops at their sum and asks for the gate, which is held.
            Object.assign(transfer, { BIBLE_BUILD_UNGATED_MAX_STORED_BYTES: 100 });
            expect(await reasonOf(exportBibleBundle(ctx, book.id))).toMatchObject({ status: 429, bound: 'BIBLE_BUILDS_AT_CAPACITY' });
            expect(elements).not.toHaveBeenCalled();
            // Large by its relations, however few bytes it stores: counted before one is read.
            Object.assign(transfer, { BIBLE_BUILD_UNGATED_MAX_STORED_BYTES: realUngated.bytes, BIBLE_BUILD_UNGATED_MAX_RELATIONS: 1 });
            expect(await reasonOf(exportBibleBundle(ctx, book.id))).toMatchObject({ status: 429, bound: 'BIBLE_BUILDS_AT_CAPACITY' });
            expect(elements).not.toHaveBeenCalled();
            // A relation added between the count and the read is found by the read, before a relation's field is read.
            jest.spyOn(BibleRelationRepository, 'countForBook').mockResolvedValueOnce(0);
            const relationFields = jest.spyOn(BibleRelationFieldRepository, 'listForRelations');
            expect(await reasonOf(exportBibleBundle(ctx, book.id))).toMatchObject({ status: 429, bound: 'BIBLE_BUILDS_AT_CAPACITY' });
            expect(relationFields).not.toHaveBeenCalled();
            jest.restoreAllMocks();
            // Small by both, but its PDF needs about nine pages: past five, counted before its layout, so it is sent to
            // the gate without being laid out.
            Object.assign(transfer, { BIBLE_BUILD_UNGATED_MAX_RELATIONS: realUngated.relations, BIBLE_PDF_UNGATED_MAX_PAGES: 5 });
            expect(await reasonOf(exportBibleBundle(ctx, book.id))).toBe('exported');
            opened.mockClear();
            expect(await reasonOf(exportBiblePdf(ctx, book.id))).toMatchObject({ status: 429, bound: 'BIBLE_BUILDS_AT_CAPACITY' });
            expect(opened).not.toHaveBeenCalled();
        } finally {
            held.release();
        }
        opened.mockClear();
        expect(await reasonOf(exportBiblePdf(ctx, book.id))).toBe('exported');
        // Laid out once, under the gate.
        expect(opened).toHaveBeenCalledTimes(1);
    });

    it('sends a PDF of many bare entries to the gate before laying it out: each line counted at its size, each kind on pages of its own', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: 'Bare' });
        // Ninety entries with a name and nothing else: some eight pages, where counted as lines at the smallest size they
        // were 180 lines, under five pages of 68, and laid out to the fifth page before being laid out again.
        await runInWorkspaceContext(ctx, (db) =>
            db.bibleElement.createMany({
                data: Array.from({ length: 90 }, (_, i) => ({ workspaceId: ctx.workspaceId, bookId: book.id, kind: 'CHARACTER' as const, name: `Person ${i}`, slug: `person-${String(i).padStart(2, '0')}` })),
            }),
        );
        Object.assign(transfer, { BIBLE_PDF_UNGATED_MAX_PAGES: 5 });
        const held = tryTakeBibleBuild()!;
        try {
            opened.mockClear();
            expect(await reasonOf(exportBiblePdf(ctx, book.id))).toMatchObject({ status: 429, bound: 'BIBLE_BUILDS_AT_CAPACITY' });
            expect(opened).not.toHaveBeenCalled();
        } finally {
            held.release();
        }
        opened.mockClear();
        expect(await reasonOf(exportBiblePdf(ctx, book.id))).toBe('exported');
        expect(opened).toHaveBeenCalledTimes(1);
    });

    it('lays a PDF out again under the gate when its wrapped prose passes the ungated pages only in its layout', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: 'Prose' });
        // Eight summaries of a thousand words, each on one line: a line each to the count before the layout, more than a
        // page each in it.
        for (let i = 0; i < 8; i++) await createElement(ctx, book.id, { kind: 'CHARACTER', name: `Prose ${i}`, summary: 'word '.repeat(990).trimEnd() });
        Object.assign(transfer, { BIBLE_PDF_UNGATED_MAX_PAGES: 5 });
        opened.mockClear();
        expect(await reasonOf(exportBiblePdf(ctx, book.id))).toBe('exported');
        // Laid out to the ungated pages without the gate, then whole under it: twice, the first cut short.
        expect(opened).toHaveBeenCalledTimes(2);
    });

    it('takes the gate for a bible of many relations however few bytes it stores, and exports every relation of a 20,000-relation hub', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: 'Hub' });
        // 2,000 characters, the first storing 20,000 relations (ten types to each other): seeded in the workspace's own
        // context, sealed as the product seals them. No notes: a few hundred KiB stored, the gate's by its relations.
        const ids = Array.from({ length: 2_000 }, (_, i) => `hub${String(i).padStart(4, '0')}${randomBytes(6).toString('hex')}`);
        const types = ['related_to', 'mentor_of', 'parent_of', 'sibling_of', 'loves', 'allied_with', 'opposes', 'answers_to', 'member_of', 'takes_part_in', 'voiced_against'];
        await runInWorkspaceContext(
            ctx,
            async (db) => {
                await db.bibleElement.createMany({
                    data: ids.map((id, i) => ({ id, workspaceId: ctx.workspaceId, bookId: book.id, kind: 'CHARACTER' as const, name: `Person ${i}`, slug: `person-${String(i).padStart(4, '0')}` })),
                });
                const symmetric = (type: string) => {
                    const t = getRelationType('CHARACTER', type);
                    return type === 'related_to' || (t !== undefined && t.label === t.inverseLabel);
                };
                const relations = Array.from({ length: 20_000 }, (_, i) => {
                    const type = types[Math.floor(i / 1_999)];
                    return { workspaceId: ctx.workspaceId, bookId: book.id, fromElementId: ids[0], toElementId: ids[1 + (i % 1_999)], type, symmetric: symmetric(type) };
                });
                for (let i = 0; i < relations.length; i += 2_000) await db.bibleRelation.createMany({ data: relations.slice(i, i + 2_000) });
            },
            { timeout: 120_000 },
        );
        expect(await prisma.$transaction((db) => BibleElementRepository.storedBytesOfBook(db, ctx.workspaceId, book.id))).toBeLessThan(transfer.BIBLE_BUILD_UNGATED_MAX_STORED_BYTES);
        const { result: bytes, replaced } = await relationListReplacements(async () => {
            const exported = exportBibleBundle(ctx, book.id);
            await turnsUntil(() => bibleBuildSnapshot().held === 1, 1_000_000);
            return (await exported).bytes;
        });
        const hub = new TextDecoder().decode(readZip(bytes, transfer.BUNDLE_ZIP_LIMITS).get('character/person-0000.md')!);
        expect(hub.split('\n  - type: ').length - 1).toBe(20_000);
        // The 20,000 relations were grouped by element as they were read, and into lines, onto one list each, never
        // copied to append (a copy was 2.3 s of one turn of the event loop at this hub).
        expect(replaced).toBe(0);
    });

    it('lets the workspace export’s bundle wait its turn, refuses a download while it waits, and builds the download’s bytes', async () => {
        // Every bible takes the gate here, however small.
        Object.assign(transfer, { BIBLE_BUILD_UNGATED_MAX_STORED_BYTES: -1 });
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
        // Asked at that moment, the gate refuses (a download measures its bible first, so the export may be done by
        // the time one asks: what matters is that none takes the build from the export that waited).
        expect(tryTakeBibleBuild()).toBeNull();
        const bundle = await waiting;
        expect(bundle).not.toBe('TOO_LARGE');
        const download = await exportBibleBundle(ctx, book.id);
        expect(Buffer.compare(Buffer.from((bundle as { bytes: Uint8Array }).bytes), Buffer.from(download.bytes))).toBe(0);
    });
});
