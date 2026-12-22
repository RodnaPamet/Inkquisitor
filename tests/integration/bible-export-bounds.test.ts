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

import { randomBytes } from 'node:crypto';
import { prisma } from '@/lib/db';
import { BibleElementRepository, BibleFieldRepository, BibleRelationRepository } from '@/app-layer/repositories/bible.repository';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { addRelation } from '@/app-layer/usecases/bible-relations';
import { createBook } from '@/app-layer/usecases/books';
import { exportBibleBundle, exportBiblePdf } from '@/app-layer/usecases/bible-export';
import { __resetStreamCapacity, acquireStreamSlot, MAX_STREAMS_PER_WORKSPACE, streamCapacitySnapshot } from '@/lib/http/stream-capacity';
import { AppError } from '@/lib/errors/types';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

type Transfer = typeof import('@/app-layer/schemas/bible-transfer');
const transfer = jest.requireMock<Transfer>('@/app-layer/schemas/bible-transfer');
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
    expect(await reasonOf(exportBibleBundle(ctx, book.id))).toMatchObject({ status: 400, reason: 'EXPORT_TOO_LARGE', what: 'bytes' });
});

describe('the stored-byte bound, measured before anything is decrypted (audit A-115)', () => {
    const realStored = transfer.BIBLE_EXPORT_MAX_STORED_BYTES;
    afterEach(() => {
        Object.assign(transfer, { BIBLE_EXPORT_MAX_STORED_BYTES: realStored });
        jest.restoreAllMocks();
    });

    it('refuses the bundle and the PDF of a bible past it, without reading one field or relation', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: 'Stored' });
        const value = `<p>${randomBytes(6_000).toString('base64')}</p>`;
        await createElement(ctx, book.id, { kind: 'THEME', name: 'Weight', summary: 'A summary.', fields: [{ key: 'stance', value }] });
        expect(await reasonOf(exportBibleBundle(ctx, book.id))).toBe('exported');

        // Below the ciphertext of the one field: the bible is refused by the sum, not by reading it.
        Object.assign(transfer, { BIBLE_EXPORT_MAX_STORED_BYTES: value.length });
        const fields = jest.spyOn(BibleFieldRepository, 'listForElements');
        const relations = jest.spyOn(BibleRelationRepository, 'listForBook');
        const elements = jest.spyOn(BibleElementRepository, 'listForExport');
        for (const exported of [exportBibleBundle(ctx, book.id), exportBiblePdf(ctx, book.id)]) {
            expect(await reasonOf(exported)).toMatchObject({ status: 400, reason: 'EXPORT_TOO_LARGE', what: 'bytes', max: value.length });
        }
        expect(elements).not.toHaveBeenCalled();
        expect(fields).not.toHaveBeenCalled();
        expect(relations).not.toHaveBeenCalled();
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
        for (const exported of [exportBibleBundle(ctx, book.id), exportBiblePdf(ctx, book.id)]) {
            expect(await reasonOf(exported)).toMatchObject({ status: 429, reason: 'STREAM_CAPACITY', bound: 'WORKSPACE_AT_CAPACITY', retryAfterSeconds: expect.any(Number) });
        }
        for (const lease of held) if (typeof lease !== 'string') lease.release();
        expect(await reasonOf(exportBibleBundle(ctx, book.id))).toBe('exported');
        expect(await reasonOf(exportBiblePdf(ctx, book.id))).toBe('exported');
        // A refusal after the slot was taken frees it too.
        expect(await reasonOf(exportBiblePdf(ctx, 'no-such-book'))).toMatchObject({ status: 404 });
        expect(streamCapacitySnapshot()).toMatchObject({ total: 0, exports: 0 });
    });
});
