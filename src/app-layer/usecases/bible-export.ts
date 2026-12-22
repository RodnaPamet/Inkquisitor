/**
 * A book's bible, exported (Phase 1.3): as a zipped Markdown bundle
 * (`src/lib/bible/bundle-format.ts`) or as one PDF
 * (`src/lib/bible/bible-pdf.ts`). Both need `bible.export` (Phase 7.3, D46
 * answer 11: every full member and a co-author; an editor collaborator and a
 * beta reader read the bible and never take it away), read the whole bible in
 * one transaction, and write an audit row (format and counts, no text).
 *
 * WHAT IS EXPORTED. The book's details; every element with its columns, its
 * filled fields whose keys the kind's CURRENT template has (a value stored
 * under a key a template has since dropped stays in the element's history,
 * not in the export, because an import would refuse the key); every
 * relation, written once, in the file of the element that stores it. Version
 * history is not exported: a bundle is the bible as it stands. And, EXPORT-ONLY
 * (6.H-a, #91), the newest version of each submission material of the book and
 * the workspace's author bio, as Markdown for reading under `materials/` (the
 * materials only for a reader of the book's materials, `bible.view`, and the
 * BIO only for a full member, `workspace.shared`: the bio is the workspace's,
 * and a collaborator never reads it, in a bundle or anywhere else; 7.3): the
 * manifest declares the directory export-only and the import skips it, so a
 * material is never written from a file (it is drafted from its own answers,
 * D40). Query-letter variants are not carried: each is one agent's line over a
 * version, and the letter itself is.
 *
 * BOUNDED, NEVER TRUNCATED. A book with more than `BUNDLE_MAX_ELEMENTS`
 * elements or `BUNDLE_MAX_RELATIONS` relations is refused
 * (`EXPORT_TOO_LARGE`): each read asks for one more than the bound, so a cut
 * is a fact the usecase holds, and an export never silently leaves anything
 * out. So is a bundle whose bytes the import would refuse (past the upload
 * bound, or a file or the whole past the zip reader's inflated bounds): an
 * export is only ever an archive the import takes back. And so, FIRST, is a
 * bible whose stored bytes pass `BIBLE_EXPORT_MAX_STORED_BYTES` (audit
 * A-115): measured in the database before one value is decrypted, so a book
 * too large to export costs a sum, never its whole text in memory.
 *
 * ONE PROCESS, SHARED (audit A-58). Both downloads are built in the web
 * process, so each takes one of the process's export slots
 * (`acquireStreamSlot(…, 'export')`, the workspace export's) for its build,
 * refusing 429 `STREAM_CAPACITY` with `Retry-After` when none is free, and
 * the PDF is laid out in slices that give the event loop back
 * (`renderBiblePdf`): one member's large bible never holds every other
 * workspace's requests behind it.
 *
 * Nothing is stored: the files are built in memory and handed to the
 * response. The bundle's bytes are a function of the bible alone (no time,
 * no id), so exporting an unchanged bible twice gives the same file.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { BibleElementRepository, BibleFieldRepository, BibleRelationFieldRepository, BibleRelationRepository } from '@/app-layer/repositories/bible.repository';
import { WorkspaceRepository } from '@/app-layer/repositories/workspace.repository';
import { BIBLE_EXPORT_MAX_STORED_BYTES, BUNDLE_MAX_ELEMENTS, BUNDLE_MAX_RELATIONS, BUNDLE_UPLOAD_MAX_BYTES, BUNDLE_ZIP_LIMITS } from '@/app-layer/schemas/bible-transfer';
import { readZip, writeZip, ZipRefusal } from '@/lib/archive/zip';
import { renderBiblePdf } from '@/lib/bible/bible-pdf';
import { bylineFor } from '@/lib/export/book-model';
import { ExportReadRepository } from '@/app-layer/repositories/export-file.repository';
import { bundleFiles, materialPath, type BibleBundle, type BundleElement, type BundleMaterial, type BundleRelation } from '@/lib/bible/bundle-format';
import { AuthorBioVersionRepository, MaterialVersionRepository } from '@/app-layer/repositories/materials.repository';
import { BOOK_MATERIAL_KINDS, type MaterialKind } from '@/lib/materials/vocabulary';
import { decodeMaterialContent } from '@/lib/materials/storage';
import { decodeFieldValue, type FieldValue } from '@/lib/bible/field-values';
import type { BibleElementStatus, BookStage } from '@/lib/bible/kinds';
import { slugify } from '@/lib/bible/slug';
import { RELATION_FIELDS_MAX } from '@/lib/bible/template-schema';
import { getFieldDef, getRelationFieldDef } from '@/lib/bible/templates';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { RateLimitedError, ValidationError } from '@/lib/errors/types';
import { acquireStreamSlot, STREAM_RETRY_AFTER_SECONDS } from '@/lib/http/stream-capacity';
import { requireBook } from './bible-common';
import { assertFeature } from './entitlements';

/** Stored field rows read per element (a template has at most a few dozen fields). */
const FIELDS_PER_ELEMENT = 200;
/** Elements whose fields are read in one query. */
const FIELD_READ_BATCH = 200;

function tooLarge(what: 'elements' | 'relations' | 'bytes', max: number): ValidationError {
    return new ValidationError('This bible is too large to export in one file.', { reason: 'EXPORT_TOO_LARGE', what, max });
}

/**
 * How a bundle is read. `authorBio: false` leaves the workspace's author bio out whoever reads (a STORED export's
 * reading: its file and recorded version are any `books.export` holder's of the book to download and rebuild, a
 * co-author's included, and the bio is a full member's alone; the A-57 audit). Omitted, the bio goes to a full member.
 */
export interface BibleBundleRead {
    authorBio?: boolean;
}

/** The whole bible of a book, as the bundle's data. The caller has asked `bible.view`. */
export async function readBibleBundle(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, read: BibleBundleRead = {}): Promise<BibleBundle> {
    const book = await requireBook(db, ctx, bookId);
    // Before anything is decrypted (audit A-115): a sum in the database, never the bible read to be measured.
    if ((await BibleElementRepository.storedBytesOfBook(db, ctx.workspaceId, bookId)) > BIBLE_EXPORT_MAX_STORED_BYTES) throw tooLarge('bytes', BIBLE_EXPORT_MAX_STORED_BYTES);
    const rows = await BibleElementRepository.listForExport(db, ctx.workspaceId, bookId, BUNDLE_MAX_ELEMENTS + 1);
    if (rows.length > BUNDLE_MAX_ELEMENTS) throw tooLarge('elements', BUNDLE_MAX_ELEMENTS);

    const fieldsById = new Map<string, Map<string, FieldValue>>(rows.map((r) => [r.id, new Map()]));
    const kindById = new Map(rows.map((r) => [r.id, r.kind] as const));
    for (let i = 0; i < rows.length; i += FIELD_READ_BATCH) {
        const ids = rows.slice(i, i + FIELD_READ_BATCH).map((r) => r.id);
        for (const f of await BibleFieldRepository.listForElements(db, ctx.workspaceId, ids, FIELDS_PER_ELEMENT)) {
            const kind = kindById.get(f.elementId);
            if (kind && getFieldDef(kind, f.key)) fieldsById.get(f.elementId)!.set(f.key, decodeFieldValue(f.value));
        }
    }

    const relations = await BibleRelationRepository.listForBook(db, ctx.workspaceId, bookId, BUNDLE_MAX_RELATIONS + 1);
    if (relations.length > BUNDLE_MAX_RELATIONS) throw tooLarge('relations', BUNDLE_MAX_RELATIONS);
    // Phase 3.3 (D24): each relation's fields, read in batches like the elements' (a key its template no longer has is left out).
    const relationFields = new Map<string, Map<string, FieldValue>>(relations.map((r) => [r.id, new Map()]));
    const relationById = new Map(relations.map((r) => [r.id, r] as const));
    for (let i = 0; i < relations.length; i += FIELD_READ_BATCH) {
        const ids = relations.slice(i, i + FIELD_READ_BATCH).map((r) => r.id);
        for (const f of await BibleRelationFieldRepository.listForRelations(db, ctx.workspaceId, ids, RELATION_FIELDS_MAX)) {
            const r = relationById.get(f.relationId);
            const fromKind = r ? kindById.get(r.fromElementId) : undefined;
            if (r && fromKind && getRelationFieldDef(fromKind, r.type, f.key)) relationFields.get(f.relationId)!.set(f.key, decodeFieldValue(f.value));
        }
    }
    const relationsById = new Map<string, BundleRelation[]>();
    for (const r of relations) {
        relationsById.set(r.fromElementId, [...(relationsById.get(r.fromElementId) ?? []), { type: r.type, to: r.to.slug, note: r.note, fields: relationFields.get(r.id)! }]);
    }

    const elements: BundleElement[] = rows.map((r) => ({
        kind: r.kind,
        name: r.name,
        slug: r.slug,
        status: r.status as BibleElementStatus,
        customLabel: r.customLabel,
        orderRank: r.orderRank,
        summary: r.summary,
        fields: fieldsById.get(r.id)!,
        relations: relationsById.get(r.id) ?? [],
    }));
    const materials = await readBundleMaterials(db, ctx, bookId, read.authorBio !== false);
    return {
        book: {
            title: book.title,
            logline: book.logline,
            // Only when set, so a bundle (and a recorded bible version) of a book with no pen name is unchanged.
            ...(book.penName !== null ? { penName: book.penName } : {}),
            genre: book.genre,
            audience: book.audience,
            targetLength: book.targetLength,
            stage: book.stage as BookStage,
        },
        elements,
        ...(materials.length > 0 ? { materials } : {}),
    };
}

/**
 * The newest version of each of the book's materials, in the kinds' order, then the workspace's author bio (6.H-a,
 * #91) — each only for a caller who may read it anywhere else (Phase 7.3): the materials under `bible.view` (the
 * materials page's key), the bio under `workspace.shared` (a full member's; never a collaborator's).
 */
async function readBundleMaterials(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, authorBio: boolean): Promise<BundleMaterial[]> {
    if (!ctx.permissions.bible.view) return [];
    const newest = new Map((await MaterialVersionRepository.latestOfEach(db, ctx.workspaceId, bookId)).map((v) => [v.kind as MaterialKind, v] as const));
    const out: BundleMaterial[] = [];
    const add = (kind: MaterialKind, versionNumber: number, content: string) =>
        out.push({ kind, versionNumber, items: decodeMaterialContent(kind, content).map((i) => ({ text: i.text, para: i.para })) });
    for (const kind of BOOK_MATERIAL_KINDS) {
        const v = newest.get(kind);
        if (v) add(kind, v.versionNumber, v.content);
    }
    const bio = authorBio && ctx.permissions.workspace.shared ? await AuthorBioVersionRepository.latest(db, ctx.workspaceId) : null;
    if (bio) add('AUTHOR_BIO', bio.versionNumber, bio.content);
    return out;
}

export interface BibleExport {
    fileName: string;
    contentType: string;
    bytes: Uint8Array;
}

/** `<book slug>-bible.<ext>`, ASCII; "book" when the title leaves nothing. */
function fileNameFor(title: string, ext: string): string {
    return `${slugify(title) || 'book'}-bible.${ext}`;
}

/**
 * One of the process's export slots for a download built here (audit A-58), or 429 `STREAM_CAPACITY` with
 * `Retry-After`: the same slots, and the same refusal, as the workspace export's.
 */
function takeExportSlot(ctx: WorkspaceRequestContext): { release(): void } {
    const lease = acquireStreamSlot(ctx.workspaceId, 'export');
    if (typeof lease === 'string') throw new RateLimitedError('Too many downloads are running.', { reason: 'STREAM_CAPACITY', bound: lease, retryAfterSeconds: STREAM_RETRY_AFTER_SECONDS });
    return lease;
}

export async function exportBibleBundle(ctx: WorkspaceRequestContext, bookId: string): Promise<BibleExport> {
    await assertPermission(ctx, 'bible.export');
    const lease = takeExportSlot(ctx);
    try {
        return await buildBibleBundle(ctx, bookId);
    } finally {
        lease.release();
    }
}

async function buildBibleBundle(ctx: WorkspaceRequestContext, bookId: string): Promise<BibleExport> {
    const bundle = await runInWorkspaceContext(ctx, async (db) => {
        const data = await readBibleBundle(db, ctx, bookId);
        await logEvent(
            ctx,
            {
                action: 'BIBLE_EXPORTED',
                entityType: 'Book',
                entityId: bookId,
                details: { format: 'markdown-bundle', elementCount: data.elements.length, relationCount: data.elements.reduce((n, e) => n + e.relations.length, 0) },
            },
            { db },
        );
        return data;
    });
    return { fileName: fileNameFor(bundle.book.title, 'zip'), contentType: 'application/zip', bytes: importableZip(bundleFiles(bundle)) };
}

/**
 * The book's bundle, exactly as `exportBibleBundle` writes it (the same bytes: Phase 5.H-a's full export carries it
 * unchanged), in the caller's transaction, with no permission check and no audit row of its own: the caller (the full
 * export, `workspace.export`) asks and audits. `TOO_LARGE` when the import's bounds would refuse it (the full export
 * says so in its README rather than failing: the book's whole history is in the archive beside it).
 */
export async function bibleBundleBytesInTx(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string): Promise<{ fileName: string; bytes: Uint8Array } | 'TOO_LARGE'> {
    try {
        const bundle = await readBibleBundle(db, ctx, bookId);
        return { fileName: fileNameFor(bundle.book.title, 'zip'), bytes: importableZip(bundleFiles(bundle)) };
    } catch (err) {
        if (err instanceof ValidationError && (err.details as { reason?: string } | undefined)?.reason === 'EXPORT_TOO_LARGE') return 'TOO_LARGE';
        throw err;
    }
}

/**
 * The bundle's files zipped, refused (`EXPORT_TOO_LARGE`, `what: 'bytes'`)
 * unless the import would take the archive: within the upload bound, and
 * read by `readZip` under the import's own limits (each file's and the total
 * inflated size; an entry that would deflate past the ratio is stored by the
 * writer instead). The reader is the oracle, so the two cannot drift apart.
 */
/** A read bundle as the importable zip (the 6.2 exporter builds it from a recorded version, D39). */
export function bibleBundleZip(bundle: BibleBundle): Uint8Array {
    return importableZip(bundleFiles(bundle));
}

/**
 * The bundle with the workspace's author bio left out (A-57): what a STORED export carries, whoever requested it, since
 * its file is any `books.export` holder's of the book to download or rebuild. A version recorded before stored exports
 * stopped reading the bio may still hold one; the build strips it here, so a rebuild of it does not write it again.
 */
export function bundleWithoutAuthorBio(bundle: BibleBundle): BibleBundle {
    const kept = (bundle.materials ?? []).filter((m) => m.kind !== 'AUTHOR_BIO');
    return { book: bundle.book, elements: bundle.elements, ...(kept.length > 0 ? { materials: kept } : {}) };
}

/**
 * A stored bundle's bytes as a viewer who may not read the author bio (`workspace.shared`: a collaborator) receives
 * them (A-57): `materials/author-bio.md` left out, or the bytes unchanged when the archive holds none. A file built
 * before stored exports stopped carrying the bio may hold it, and a co-author downloads any of the book's exports.
 */
export function bundleZipWithoutAuthorBio(bytes: Uint8Array): Uint8Array {
    const files = readZip(bytes, BUNDLE_ZIP_LIMITS);
    const bio = materialPath('AUTHOR_BIO');
    if (!files.has(bio)) return bytes;
    files.delete(bio);
    return writeZip(files, { maxRatio: BUNDLE_ZIP_LIMITS.maxRatio });
}

function importableZip(files: ReadonlyMap<string, string>): Uint8Array {
    const bytes = writeZip(files, { maxRatio: BUNDLE_ZIP_LIMITS.maxRatio });
    if (bytes.byteLength > BUNDLE_UPLOAD_MAX_BYTES) throw tooLarge('bytes', BUNDLE_UPLOAD_MAX_BYTES);
    try {
        readZip(bytes, BUNDLE_ZIP_LIMITS);
    } catch (err) {
        if (err instanceof ZipRefusal) throw tooLarge('bytes', BUNDLE_ZIP_LIMITS.maxTotalBytes);
        throw err;
    }
    return bytes;
}

export async function exportBiblePdf(ctx: WorkspaceRequestContext, bookId: string, now: Date = new Date()): Promise<BibleExport> {
    await assertPermission(ctx, 'bible.export');
    const lease = takeExportSlot(ctx);
    try {
        return await buildBiblePdf(ctx, bookId, now);
    } finally {
        lease.release();
    }
}

async function buildBiblePdf(ctx: WorkspaceRequestContext, bookId: string, now: Date): Promise<BibleExport> {
    const { bundle, workspaceName, byline } = await runInWorkspaceContext(ctx, async (db) => {
        // Phase 7.1 (D43): the bible as a PDF is a paid plan's export; its Markdown bundle is every plan's.
        await assertFeature(db, ctx, 'EXPORTS_ALL');
        const data = await readBibleBundle(db, ctx, bookId);
        const name = (await WorkspaceRepository.findName(db, ctx.workspaceId)) ?? ctx.workspaceSlug;
        await logEvent(
            ctx,
            {
                action: 'BIBLE_EXPORTED',
                entityType: 'Book',
                entityId: bookId,
                details: { format: 'pdf', elementCount: data.elements.length, relationCount: data.elements.reduce((n, e) => n + e.relations.length, 0) },
            },
            { db },
        );
        // The byline (6.2, owner decision 2026-12-04): the pen name, else the workspace OWNER's account name.
        const byline = bylineFor(data.book.penName, await ExportReadRepository.ownerName(db, ctx.workspaceId));
        return { bundle: data, workspaceName: name, byline };
    });
    const bytes = await renderBiblePdf(bundle, { workspaceName, byline, generatedAt: now.toISOString() });
    return { fileName: fileNameFor(bundle.book.title, 'pdf'), contentType: 'application/pdf', bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) };
}
