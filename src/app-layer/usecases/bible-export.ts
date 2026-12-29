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
 * export is only ever an archive the import takes back. The files are charged
 * against the reader's inflated bounds AS THEY ARE BUILT, and the export is
 * refused at the file that passes one, before the rest is built or anything is
 * zipped (audit A-115). And so, FIRST, is a bible whose stored bytes pass
 * `BIBLE_EXPORT_MAX_STORED_BYTES` (the PDF: the smaller
 * `BIBLE_PDF_MAX_STORED_BYTES`): measured in the database before one value is
 * decrypted, so a book too large to export costs a sum, never its whole text
 * in memory. The PDF holds at most `BIBLE_PDF_MAX_PAGES` pages, which is
 * what bounds its heap (PDFKit keeps every page to the end), and lays out at
 * most `BIBLE_PDF_MAX_LAID_OUT_CHARS` characters (`BiblePdfTooLarge` names
 * which it passed).
 *
 * ONE PROCESS, SHARED (audit A-58, A-115). Both downloads are built in the web
 * process, so each takes one of the process's export slots FIRST
 * (`acquireStreamSlot(…, 'export')`, the workspace export's; in memory, so a
 * download refused for one runs no query) and, for a LARGE bible, ONE BIBLE
 * BUILD (`src/lib/bible/build-gate.ts`: one at a time in the process, so two
 * large bibles are never held in memory at once), refusing 429
 * `STREAM_CAPACITY` with `Retry-After` when either is taken. Every build starts
 * without the bible build, and its read finds a bible large before anything is
 * decrypted: its stored bytes past `BIBLE_BUILD_UNGATED_MAX_STORED_BYTES`, or
 * more than `BIBLE_BUILD_UNGATED_MAX_RELATIONS` relations; the PDF's, also when
 * it needs more than `BIBLE_PDF_UNGATED_MAX_PAGES` pages (counted before its
 * layout, `laidOutAtLeast`, or found in it). A large one is built again under
 * the bible build (`NeedsBibleBuild`); a small one under its slot alone, so it
 * is never refused behind another workspace's large build (audit A-58, third
 * round). The workspace export's bundle waits its turn for the build rather
 * than being refused (`bibleBundleForWorkspaceExport`). The audit row is
 * written once the file is built, so a refused export records nothing.
 *
 * IN SLICES (audit A-58, A-115). The build gives the event loop back as it
 * goes: the bible read with a turn every few thousand relations, the files
 * built one at a time and a file of many relations a slice at a time, zipped by
 * `writeZipPaced` a file at a time, the PDF laid out in slices. Three steps
 * still run whole, each bounded by the export's own bounds rather than sliced:
 * one file's DEFLATE (a file is at most `BUNDLE_ZIP_LIMITS.maxEntryBytes`, a
 * few hundred milliseconds at worst), the check that the import takes the
 * finished zip (`importable`: one `readZip` of the archive, about 0.2 s at the
 * largest bundle measured, a 20,000-relation hub), and the PDF's last flush
 * with its running headers and footers (one pass over the pages it holds,
 * about 0.2 to 0.35 s at 500 to 950 pages; a bible built without the bible
 * build holds at most `BIBLE_PDF_UNGATED_MAX_PAGES`). So no request waits
 * behind one member's bible for more than about one of those.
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
import {
    BIBLE_BUILD_UNGATED_MAX_RELATIONS,
    BIBLE_BUILD_UNGATED_MAX_STORED_BYTES,
    BIBLE_EXPORT_MAX_STORED_BYTES,
    BIBLE_PDF_MAX_STORED_BYTES,
    BIBLE_PDF_UNGATED_MAX_PAGES,
    BUNDLE_MAX_ELEMENTS,
    BUNDLE_STRIP_UNGATED_MAX_INFLATED_BYTES,
    BUNDLE_MAX_RELATIONS,
    BUNDLE_UPLOAD_MAX_BYTES,
    BUNDLE_ZIP_LIMITS,
} from '@/app-layer/schemas/bible-transfer';
import { readZip, readZipDirectory, readZipPaced, writeZip, writeZipPaced, ZipRefusal } from '@/lib/archive/zip';
import { BiblePdfTooLarge, renderBiblePdf } from '@/lib/bible/bible-pdf';
import { BIBLE_PDF_MAX_PAGES } from '@/lib/bible/transfer-limits';
import { takeBibleBuild, tryTakeBibleBuild, type BibleBuildLease } from '@/lib/bible/build-gate';
import { bylineFor } from '@/lib/export/book-model';
import { ExportReadRepository } from '@/app-layer/repositories/export-file.repository';
import { bundleBuildSteps, isBuildPause, materialPath, sortedFiles, type BibleBundle, type BundleElement, type BundleMaterial, type BundleRelation } from '@/lib/bible/bundle-format';
import { AuthorBioVersionRepository, MaterialVersionRepository } from '@/app-layer/repositories/materials.repository';
import { BOOK_MATERIAL_KINDS, type MaterialKind } from '@/lib/materials/vocabulary';
import { decodeMaterialContent } from '@/lib/materials/storage';
import { bundleFieldValue, type BundleFieldValue } from '@/lib/bible/bundle-condition';
import { decodeFieldValue } from '@/lib/bible/field-values';
import { mediumOf, type BibleElementStatus, type BookStage } from '@/lib/bible/kinds';
import { slugify } from '@/lib/bible/slug';
import { RELATION_FIELDS_MAX } from '@/lib/bible/template-schema';
import { getFieldDef, getRelationFieldDef } from '@/lib/bible/templates';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { RateLimitedError, ValidationError } from '@/lib/errors/types';
import { acquireStreamSlot, STREAM_RETRY_AFTER_SECONDS } from '@/lib/http/stream-capacity';
import { requireBook, unknownKindEntries } from './bible-common';
import { assertFeature } from './entitlements';

/** Stored field rows read per element (a template has at most a few dozen fields). */
const FIELDS_PER_ELEMENT = 200;
/** Elements whose fields are read in one query. */
const FIELD_READ_BATCH = 200;

/** Characters of the bundle's files built between two returns to the event loop (a few ms of YAML). */
const BUNDLE_YIELD_CHARS = 200_000;
/** Relations grouped by element between two returns to the event loop, as the bible is read (a few ms). */
const READ_RELATIONS_PER_TURN = 5_000;

function tooLarge(what: 'elements' | 'relations' | 'bytes' | 'characters' | 'pages', max: number): ValidationError {
    return new ValidationError('This bible is too large to export in one file.', { reason: 'EXPORT_TOO_LARGE', what, max });
}

/**
 * A build begun without the bible build that turned out large (audit A-58, third round): its stored bytes past
 * `BIBLE_BUILD_UNGATED_MAX_STORED_BYTES`, its relations past `BIBLE_BUILD_UNGATED_MAX_RELATIONS` (both found by the read
 * before anything is decrypted), or its PDF past `BIBLE_PDF_UNGATED_MAX_PAGES`. Caught by the caller, which builds it
 * again under the bible build; never answered to a request.
 */
class NeedsBibleBuild extends Error {
    constructor() {
        super('This bible is built under the process’s bible build.');
        this.name = 'NeedsBibleBuild';
    }
}

/** Is this the refusal `tooLarge` throws? */
export function isExportTooLarge(err: unknown): boolean {
    return err instanceof ValidationError && (err.details as { reason?: string } | undefined)?.reason === 'EXPORT_TOO_LARGE';
}

/** The event loop's turn: every callback already waiting runs before the build goes on. */
function nextTurn(): Promise<void> {
    return new Promise((resolve) => setImmediate(resolve));
}

/**
 * How a bundle is read. `authorBio: false` leaves the workspace's author bio out whoever reads (a STORED export's
 * reading: its file and recorded version are any `books.export` holder's of the book to download and rebuild, a
 * co-author's included, and the bio is a full member's alone; the A-57 audit). Omitted, the bio goes to a full member.
 * `maxStoredBytes` bounds the stored bible read (the bundle's `BIBLE_EXPORT_MAX_STORED_BYTES`, the default; the PDF's
 * `BIBLE_PDF_MAX_STORED_BYTES`). `ungated` is a read for a build without the bible build: past
 * `BIBLE_BUILD_UNGATED_MAX_STORED_BYTES` stored bytes or `BIBLE_BUILD_UNGATED_MAX_RELATIONS` relations it stops before
 * anything is decrypted (`NeedsBibleBuild`).
 */
export interface BibleBundleRead {
    authorBio?: boolean;
    maxStoredBytes?: number;
    ungated?: boolean;
}

/** The whole bible of a book, as the bundle's data. The caller has asked `bible.view`. Refused past `maxStoredBytes`. */
export async function readBibleBundle(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, read: BibleBundleRead = {}): Promise<BibleBundle> {
    const maxStoredBytes = read.maxStoredBytes ?? BIBLE_EXPORT_MAX_STORED_BYTES;
    const book = await requireBook(db, ctx, bookId);
    // Before anything is decrypted (audit A-115): a sum in the database, never the bible read to be measured.
    const storedBytes = await BibleElementRepository.storedBytesOfBook(db, ctx.workspaceId, bookId);
    if (storedBytes > maxStoredBytes) throw tooLarge('bytes', maxStoredBytes);
    if (read.ungated) {
        // A bible of many relations stores few bytes and still builds many megabytes: counted before one is read.
        if (storedBytes > BIBLE_BUILD_UNGATED_MAX_STORED_BYTES) throw new NeedsBibleBuild();
        if ((await BibleRelationRepository.countForBook(db, ctx.workspaceId, bookId, BIBLE_BUILD_UNGATED_MAX_RELATIONS)) > BIBLE_BUILD_UNGATED_MAX_RELATIONS) throw new NeedsBibleBuild();
    }
    const rows = await BibleElementRepository.listForExport(db, ctx.workspaceId, bookId, BUNDLE_MAX_ELEMENTS + 1);
    if (rows.length > BUNDLE_MAX_ELEMENTS) throw tooLarge('elements', BUNDLE_MAX_ELEMENTS);

    // 12.3: a condition names its entries by slug in a bundle; every element of the bible is in hand here, so one with no
    // slug among them was deleted.
    const slugById = new Map(rows.map((r) => [r.id, r.slug] as const));
    const bundled = (stored: string) => bundleFieldValue(decodeFieldValue(stored), (id) => slugById.get(id));
    const fieldsById = new Map<string, Map<string, BundleFieldValue>>(rows.map((r) => [r.id, new Map()]));
    const kindById = new Map(rows.map((r) => [r.id, r.kind] as const));
    for (let i = 0; i < rows.length; i += FIELD_READ_BATCH) {
        const ids = rows.slice(i, i + FIELD_READ_BATCH).map((r) => r.id);
        for (const f of await BibleFieldRepository.listForElements(db, ctx.workspaceId, ids, FIELDS_PER_ELEMENT)) {
            const kind = kindById.get(f.elementId);
            if (kind && getFieldDef(kind, f.key)) fieldsById.get(f.elementId)!.set(f.key, bundled(f.value));
        }
    }

    const readRelations = await BibleRelationRepository.listForBook(db, ctx.workspaceId, bookId, BUNDLE_MAX_RELATIONS + 1);
    if (readRelations.length > BUNDLE_MAX_RELATIONS) throw tooLarge('relations', BUNDLE_MAX_RELATIONS);
    // Counted above; read again, since a relation may have been added in between.
    if (read.ungated && readRelations.length > BIBLE_BUILD_UNGATED_MAX_RELATIONS) throw new NeedsBibleBuild();
    // A relation goes with its ends: one to an entry this version does not know (12.2) names a file the bundle has not.
    const relations = readRelations.filter((r) => kindById.has(r.fromElementId) && kindById.has(r.toElementId));
    // Phase 3.3 (D24): each relation's fields, read in batches like the elements' (a key its template no longer has is left out).
    const relationFields = new Map<string, Map<string, BundleFieldValue>>(relations.map((r) => [r.id, new Map()]));
    const relationById = new Map(relations.map((r) => [r.id, r] as const));
    for (let i = 0; i < relations.length; i += FIELD_READ_BATCH) {
        const ids = relations.slice(i, i + FIELD_READ_BATCH).map((r) => r.id);
        for (const f of await BibleRelationFieldRepository.listForRelations(db, ctx.workspaceId, ids, RELATION_FIELDS_MAX)) {
            const r = relationById.get(f.relationId);
            const fromKind = r ? kindById.get(r.fromElementId) : undefined;
            if (r && fromKind && getRelationFieldDef(fromKind, r.type, f.key)) relationFields.get(f.relationId)!.set(f.key, bundled(f.value));
        }
    }
    // Pushed onto the element's own list, never copied into a new one (audit A-58, third round): a copy is quadratic in
    // an element's relations, 2.3 s for the 20,000 one element may store.
    const relationsById = new Map<string, BundleRelation[]>();
    for (let i = 0; i < relations.length; i++) {
        const r = relations[i];
        const relation: BundleRelation = { type: r.type, to: r.to.slug, note: r.note, fields: relationFields.get(r.id)! };
        const list = relationsById.get(r.fromElementId);
        if (list) list.push(relation);
        else relationsById.set(r.fromElementId, [relation]);
        if ((i + 1) % READ_RELATIONS_PER_TURN === 0) await nextTurn();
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
    const unknown = await unknownKindEntries(db, ctx.workspaceId, book);
    return {
        ...(mediumOf(book.medium) === 'GAME' ? { medium: 'GAME' as const } : {}),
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
        ...(unknown > 0 ? { unknownKindEntries: unknown } : {}),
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

/** A download refused because the process is busy: 429 `STREAM_CAPACITY`, the workspace export's refusal. */
function busy(bound: string): RateLimitedError {
    return new RateLimitedError('Too many downloads are running.', { reason: 'STREAM_CAPACITY', bound, retryAfterSeconds: STREAM_RETRY_AFTER_SECONDS });
}

/**
 * A download built here, holding one of the process's export slots for its whole build and, for a large bible, one
 * bible build (`build-gate.ts`; audit A-58, A-115), or refused 429 `STREAM_CAPACITY` with `Retry-After` when either is
 * taken. The slot is taken first, before any query, so a download refused for it costs nothing and the reads of the
 * bibles being measured are bounded by the slots. Every build starts without the bible build (`ungated`); one whose
 * read finds it large (`NeedsBibleBuild`, before anything is decrypted, or before the PDF's layout when its pages are
 * counted past the bound) is built again under the bible build, or refused when it is taken.
 */
async function asDownload<T>(ctx: WorkspaceRequestContext, work: (ungated: boolean) => Promise<T>): Promise<T> {
    const lease = acquireStreamSlot(ctx.workspaceId, 'export');
    if (typeof lease === 'string') throw busy(lease);
    let build: BibleBuildLease | null = null;
    try {
        try {
            return await work(true);
        } catch (err) {
            if (!(err instanceof NeedsBibleBuild)) throw err;
        }
        build = tryTakeBibleBuild();
        if (!build) throw busy('BIBLE_BUILDS_AT_CAPACITY');
        return await work(false);
    } finally {
        lease.release();
        build?.release();
    }
}

/** The download's audit row: written once its file is built, so a refusal records nothing. */
function auditExport(ctx: WorkspaceRequestContext, bookId: string, format: 'markdown-bundle' | 'pdf', data: BibleBundle): Promise<void> {
    return logEvent(ctx, {
        action: 'BIBLE_EXPORTED',
        entityType: 'Book',
        entityId: bookId,
        details: { format, elementCount: data.elements.length, relationCount: data.elements.reduce((n, e) => n + e.relations.length, 0) },
    });
}

export async function exportBibleBundle(ctx: WorkspaceRequestContext, bookId: string): Promise<BibleExport> {
    await assertPermission(ctx, 'bible.export');
    return asDownload(ctx, async (ungated) => {
        const bundle = await runInWorkspaceContext(ctx, (db) => readBibleBundle(db, ctx, bookId, { ungated }));
        const bytes = await bibleBundleZipPaced(bundle);
        await auditExport(ctx, bookId, 'markdown-bundle', bundle);
        return { fileName: fileNameFor(bundle.book.title, 'zip'), contentType: 'application/zip', bytes };
    });
}

/**
 * The book's bundle for the full workspace export, exactly as `exportBibleBundle` writes it (the same bytes: Phase
 * 5.H-a's full export carries it unchanged), with no permission check and no audit row of its own: the caller (the
 * full export, `workspace.export`) asks and audits. It WAITS its turn for the bible build (`takeBibleBuild`), never
 * refused for it: the archive is already streaming. Read in a transaction of its own and built after it, so no
 * transaction is open while the build waits or works. `TOO_LARGE` when the import's bounds would refuse it (the full
 * export says so in its README rather than failing: the book's whole history is in the archive beside it).
 */
export async function bibleBundleForWorkspaceExport(ctx: WorkspaceRequestContext, bookId: string): Promise<{ fileName: string; bytes: Uint8Array } | 'TOO_LARGE'> {
    // A small bible is built under the archive's own export slot alone, as a download is (audit A-58, third round); a
    // large one, found by the read before anything is decrypted, waits its turn for the bible build.
    let build: BibleBuildLease | null = null;
    const built = async (ungated: boolean) => {
        const bundle = await runInWorkspaceContext(ctx, (db) => readBibleBundle(db, ctx, bookId, { ungated }));
        return { fileName: fileNameFor(bundle.book.title, 'zip'), bytes: await bibleBundleZipPaced(bundle) };
    };
    try {
        try {
            return await built(true);
        } catch (err) {
            if (!(err instanceof NeedsBibleBuild)) throw err;
        }
        build = await takeBibleBuild();
        return await built(false);
    } catch (err) {
        if (isExportTooLarge(err)) return 'TOO_LARGE';
        throw err;
    } finally {
        build?.release();
    }
}

/** The running size of the files built so far, against the zip reader's inflated bounds. */
interface FilesBudget {
    total: number;
}

/**
 * The bundle with the workspace's author bio left out (A-57): what a STORED export carries, whoever requested it, since
 * its file is any `books.export` holder's of the book to download or rebuild. A version recorded before stored exports
 * stopped reading the bio may still hold one; the build strips it here, so a rebuild of it does not write it again.
 */
export function bundleWithoutAuthorBio(bundle: BibleBundle): BibleBundle {
    const kept = (bundle.materials ?? []).filter((m) => m.kind !== 'AUTHOR_BIO');
    const rest = { ...bundle };
    delete rest.materials;
    return kept.length > 0 ? { ...rest, materials: kept } : rest;
}

/**
 * A stored bundle's bytes as a viewer who may not read the author bio (`workspace.shared`: a collaborator) receives
 * them (A-57): `materials/author-bio.md` left out, or the bytes unchanged when the archive holds none. A file built
 * before stored exports stopped carrying the bio may hold it, and a co-author downloads any of the book's exports.
 *
 * Bounded as a download built here is (the final review's exports-2): whether the archive holds the bio is read from
 * its central directory alone (`readZipDirectory`), so a file without one, every file built since A-57, costs no
 * inflate; one with it is read and zipped again in slices that give the event loop back (`readZipPaced`,
 * `writeZipPaced`) under one of the process's export slots, and, past `BUNDLE_STRIP_UNGATED_MAX_INFLATED_BYTES`, the
 * process's one bible build, or refused 429 `STREAM_CAPACITY` with `Retry-After` while either is taken. Synchronous,
 * a large one held every workspace's requests behind it for seconds, on every download of it.
 */
export async function bundleZipWithoutAuthorBio(ctx: WorkspaceRequestContext, bytes: Uint8Array): Promise<Uint8Array> {
    const bio = materialPath('AUTHOR_BIO');
    const entries = readZipDirectory(bytes, BUNDLE_ZIP_LIMITS);
    if (!entries.some((e) => e.name === bio)) return bytes;
    const inflated = entries.reduce((n, e) => n + e.size, 0);
    return asDownload(ctx, async (ungated) => {
        if (ungated && inflated > BUNDLE_STRIP_UNGATED_MAX_INFLATED_BYTES) throw new NeedsBibleBuild();
        const files = await readZipPaced(bytes, BUNDLE_ZIP_LIMITS);
        files.delete(bio);
        return writeZipPaced(files, { maxRatio: BUNDLE_ZIP_LIMITS.maxRatio });
    });
}

/**
 * One built file charged to the bundle, refused (`EXPORT_TOO_LARGE`, `what: 'bytes'`) when it passes a bound the zip
 * reader holds the import to: the file alone past `maxEntryBytes`, or the files so far past `maxTotalBytes`. Charged
 * as each file is built, so a bible too large for the bundle stops at the file that passes, before the rest is built
 * or anything is zipped (audit A-115).
 */
function chargeFile(budget: FilesBudget, content: string): void {
    const limits = BUNDLE_ZIP_LIMITS;
    const bytes = Buffer.byteLength(content, 'utf8');
    if (bytes > limits.maxEntryBytes) throw tooLarge('bytes', limits.maxEntryBytes);
    budget.total += bytes;
    if (budget.total > limits.maxTotalBytes) throw tooLarge('bytes', limits.maxTotalBytes);
}

/**
 * The part of a file built so far, against the same bounds (audit A-115, third round): an element of many relations
 * is built a slice at a time (`BundleBuildPause`), and refused at the slice whose bytes pass a bound, before the rest
 * of it is built. The pause never counts more than the finished file holds, so a file the bounds take is never refused.
 */
function chargePartial(budget: FilesBudget, fileBytes: number): void {
    const limits = BUNDLE_ZIP_LIMITS;
    if (fileBytes > limits.maxEntryBytes) throw tooLarge('bytes', limits.maxEntryBytes);
    if (budget.total + fileBytes > limits.maxTotalBytes) throw tooLarge('bytes', limits.maxTotalBytes);
}

/**
 * A read bundle as the importable zip, at once (the built-in sample book, `onboarding.ts`). Bounded as
 * `bibleBundleZipPaced` is, and the same bytes; a download uses that one.
 */
export function bibleBundleZip(bundle: BibleBundle): Uint8Array {
    const budget: FilesBudget = { total: 0 };
    const built: Array<readonly [string, string]> = [];
    for (const step of bundleBuildSteps(bundle)) {
        if (isBuildPause(step)) {
            chargePartial(budget, step.fileBytes);
            continue;
        }
        chargeFile(budget, step[1]);
        built.push(step);
    }
    return importable(writeZip(sortedFiles(built), { maxRatio: BUNDLE_ZIP_LIMITS.maxRatio }));
}

/**
 * A read bundle's files, built in slices that give the event loop back (audit A-58, A-115): the files
 * one at a time (a turn after every `BUNDLE_YIELD_CHARS` characters, and at every pause the build makes inside a long
 * part: the relation lines, an element file of many relations), each charged to the zip reader's bounds as it is
 * built. `bibleBundleZipPaced` zips them by `writeZipPaced` (the bytes `writeZip` writes): every download and the
 * exporter's bundle. The tool host writes them into a linked project's folder as they are (Phase 13.2).
 */
export async function bibleBundleFilesPaced(bundle: BibleBundle): Promise<Map<string, string>> {
    const budget: FilesBudget = { total: 0 };
    const built: Array<readonly [string, string]> = [];
    let sinceTurn = 0;
    for (const step of bundleBuildSteps(bundle)) {
        if (isBuildPause(step)) {
            chargePartial(budget, step.fileBytes);
            sinceTurn = 0;
            await nextTurn();
            continue;
        }
        const entry = step;
        chargeFile(budget, entry[1]);
        built.push(entry);
        sinceTurn += entry[1].length;
        if (sinceTurn >= BUNDLE_YIELD_CHARS) {
            sinceTurn = 0;
            await nextTurn();
        }
    }
    return sortedFiles(built);
}

/** The same files as the importable zip. */
export async function bibleBundleZipPaced(bundle: BibleBundle): Promise<Uint8Array> {
    return importable(await writeZipPaced(await bibleBundleFilesPaced(bundle), { maxRatio: BUNDLE_ZIP_LIMITS.maxRatio }));
}

/**
 * The zip, refused (`EXPORT_TOO_LARGE`, `what: 'bytes'`) unless the import would take the archive: within the upload
 * bound, and read by `readZip` under the import's own limits (each file's and the total inflated size, the entry
 * count; an entry that would deflate past the ratio is stored by the writer instead). The reader is the oracle, so the
 * two cannot drift apart; the files' bounds were charged as they were built, so what reaches it is within them.
 */
function importable(bytes: Uint8Array): Uint8Array {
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
    return asDownload(ctx, async (ungated) => {
        const { bundle, workspaceName, byline } = await runInWorkspaceContext(ctx, async (db) => {
            // Phase 7.1 (D43): the bible as a PDF is a paid plan's export; its Markdown bundle is every plan's.
            await assertFeature(db, ctx, 'EXPORTS_ALL');
            const data = await readBibleBundle(db, ctx, bookId, { maxStoredBytes: BIBLE_PDF_MAX_STORED_BYTES, ungated });
            const name = (await WorkspaceRepository.findName(db, ctx.workspaceId)) ?? ctx.workspaceSlug;
            // The byline (6.2, owner decision 2026-12-04): the pen name, else the workspace OWNER's account name.
            const byline = bylineFor(data.book.penName, await ExportReadRepository.ownerName(db, ctx.workspaceId));
            return { bundle: data, workspaceName: name, byline };
        });
        let bytes: Buffer;
        // Without the bible build, the pages a small bible's PDF may hold (read at call time, so a test may lower them):
        // counted before the layout, so a bible of many entries goes to the bible build without being laid out twice.
        const maxPages = ungated ? Math.min(BIBLE_PDF_UNGATED_MAX_PAGES, BIBLE_PDF_MAX_PAGES) : undefined;
        try {
            bytes = await renderBiblePdf(bundle, { workspaceName, byline, generatedAt: now.toISOString() }, { maxPages });
        } catch (err) {
            if (err instanceof BiblePdfTooLarge) {
                // Past the ungated pages but not the PDF's own: built again under the bible build.
                if (maxPages !== undefined && err.what === 'pages' && maxPages < BIBLE_PDF_MAX_PAGES) throw new NeedsBibleBuild();
                throw tooLarge(err.what, err.max);
            }
            throw err;
        }
        await auditExport(ctx, bookId, 'pdf', bundle);
        return { fileName: fileNameFor(bundle.book.title, 'pdf'), contentType: 'application/pdf', bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) };
    });
}
