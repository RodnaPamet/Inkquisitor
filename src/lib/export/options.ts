/**
 * An export's kind and options (Phase 6.2, decision D39). Codes only: an export row's `options` column holds exactly
 * what `ExportOptionsSchema` parses, nothing an author typed, so it may be stored and audited in plain JSON.
 *
 *   MANUSCRIPT_DOCX   standard manuscript format; `docxFont` is the author's choice of Times New Roman, Courier New
 *                     or Garamond, 12 pt, NAMED in the file and not embedded (D39).
 *   EPUB              EPUB 3, validated by EPUBCheck; `bookFont` is one of the two bundled SIL OFL families, embedded.
 *   PRINT_PDF         the print interior at `trim`; `bookFont` embedded as in the EPUB.
 *   BIBLE_PDF         the bible as PDF (the 1.3 renderer).
 *   BIBLE_MARKDOWN    the bible's Markdown bundle (the zip the 1.3 import reads).
 *   MANUSCRIPT_MARKDOWN  the manuscript as one plain CommonMark file (6.H-a, #86), from the same recorded version as
 *                     the DOCX, the EPUB and the PDF: the title and byline, part and chapter headings, scenes parted by
 *                     `* * *`, no scene titles (an author's working labels are not printed).
 *
 * Client-safe: no server import, so the exports page builds its form from the same lists.
 */
import { z } from 'zod';
import type { ProjectMedium } from '@/lib/bible/kinds';
import { DEFAULT_TRIM_SIZE, TRIM_SIZE_IDS, type TrimSizeId } from './trim-sizes';

/** The kinds this version builds: what a request offers and an export row it can read holds. */
export const SHIPPED_EXPORT_KINDS = ['MANUSCRIPT_DOCX', 'EPUB', 'PRINT_PDF', 'MANUSCRIPT_MARKDOWN', 'BIBLE_PDF', 'BIBLE_MARKDOWN'] as const;
export type ExportKindCode = (typeof SHIPPED_EXPORT_KINDS)[number];

/**
 * Every kind the database may hold (12.2, D74, D77; `ExportKind`, prisma/schema/enums.prisma): a game's spec, design
 * document and ink beside them. Each joins `SHIPPED_EXPORT_KINDS` with its builder (12.4, 12.9); until then a row of one
 * is an export this version does not know, left out of the page and counted.
 */
export const STORED_EXPORT_KINDS = [...SHIPPED_EXPORT_KINDS, 'GAME_SPEC_JSON', 'GAME_SPEC_MARKDOWN', 'GDD_MARKDOWN', 'GDD_DOCX', 'GDD_PDF', 'INK_SOURCE'] as const;
export type StoredExportKind = (typeof STORED_EXPORT_KINDS)[number];

export function isShippedExportKind(kind: string): kind is ExportKindCode {
    return (SHIPPED_EXPORT_KINDS as readonly string[]).includes(kind);
}

export const EXPORT_STATUSES = ['QUEUED', 'RUNNING', 'READY', 'FAILED', 'EXPIRED'] as const;
export type ExportStatusCode = (typeof EXPORT_STATUSES)[number];

/**
 * What a project of each medium may export (12.1, D74). A game has no store edition and no print interior: its script
 * leaves as DOCX or Markdown and its bible as before.
 */
const NOT_A_GAMES: readonly ExportKindCode[] = ['EPUB', 'PRINT_PDF'];
export function exportKindsForMedium(medium: ProjectMedium): readonly ExportKindCode[] {
    return medium === 'GAME' ? SHIPPED_EXPORT_KINDS.filter((k) => !NOT_A_GAMES.includes(k)) : SHIPPED_EXPORT_KINDS;
}

/** The DOCX fonts (D39): named in the document, not embedded — the reader's word processor supplies them. */
export const DOCX_FONTS = ['TIMES_NEW_ROMAN', 'COURIER_NEW', 'GARAMOND'] as const;
export type DocxFont = (typeof DOCX_FONTS)[number];
export const DOCX_FONT_NAME: Readonly<Record<DocxFont, string>> = { TIMES_NEW_ROMAN: 'Times New Roman', COURIER_NEW: 'Courier New', GARAMOND: 'Garamond' };

/** The bundled book fonts (D39): two SIL OFL serif families, embedded in the EPUB and the print PDF. */
export const BOOK_FONTS = ['EB_GARAMOND', 'LIBRE_BASKERVILLE'] as const;
export type BookFont = (typeof BOOK_FONTS)[number];

/** Which kinds read the manuscript (and so need a scene with words: rule 6) and which the bible. */
export const MANUSCRIPT_KINDS: readonly ExportKindCode[] = ['MANUSCRIPT_DOCX', 'EPUB', 'PRINT_PDF', 'MANUSCRIPT_MARKDOWN'];
export const BIBLE_KINDS: readonly ExportKindCode[] = ['BIBLE_PDF', 'BIBLE_MARKDOWN'];
export function readsManuscript(kind: ExportKindCode): boolean {
    return MANUSCRIPT_KINDS.includes(kind);
}

export interface ExportOptions {
    docxFont?: DocxFont;
    bookFont?: BookFont;
    trim?: TrimSizeId;
    /** EPUB: carry the book's current cover (when it has one). */
    cover?: boolean;
}

/** The request body: a kind and the options that kind takes (others refused, so nothing silent is stored). */
export const ExportRequestSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('MANUSCRIPT_DOCX'), docxFont: z.enum(DOCX_FONTS).default('TIMES_NEW_ROMAN') }).strict(),
    z.object({ kind: z.literal('EPUB'), bookFont: z.enum(BOOK_FONTS).default('EB_GARAMOND'), cover: z.boolean().default(true) }).strict(),
    z.object({ kind: z.literal('PRINT_PDF'), bookFont: z.enum(BOOK_FONTS).default('EB_GARAMOND'), trim: z.enum(TRIM_SIZE_IDS).default(DEFAULT_TRIM_SIZE) }).strict(),
    z.object({ kind: z.literal('MANUSCRIPT_MARKDOWN') }).strict(),
    z.object({ kind: z.literal('BIBLE_PDF') }).strict(),
    z.object({ kind: z.literal('BIBLE_MARKDOWN') }).strict(),
]);
export type ExportRequest = z.infer<typeof ExportRequestSchema>;

/** The options a parsed request stores (the kind is its own column). */
export function optionsOf(request: ExportRequest): ExportOptions {
    const options: Record<string, unknown> = { ...request };
    delete options.kind;
    return options as ExportOptions;
}

/** Read stored options back, refusing anything that is not a known code (a row is never trusted to hold a path). */
export function storedOptions(kind: ExportKindCode, value: unknown): ExportOptions {
    const parsed = ExportRequestSchema.safeParse({ ...(value && typeof value === 'object' ? value : {}), kind });
    if (!parsed.success) throw new Error('storedOptions: an export row holds options its kind does not take');
    return optionsOf(parsed.data);
}

/** Why an export failed: codes the page names through the message catalogue. */
export const EXPORT_FAILURE_REASONS = [
    /** The manuscript has no live scene with words (rule 6: zero is never complete). */
    'EMPTY_MANUSCRIPT',
    /** The bible has no element. */
    'EMPTY_BIBLE',
    /** The bible is past the bundle's bounds. */
    'BIBLE_TOO_LARGE',
    /** The recorded version is gone (a purge took a scene it held): the export cannot be rebuilt. */
    'VERSION_GONE',
    /** The cover the export named was deleted (a book keeps its newest covers; owner decision 2026-12-22). */
    'COVER_GONE',
    /** 12.2: the row names a kind this exporter does not build (a later release queued it). */
    'KIND_NOT_KNOWN',
    /** The virus scan found a threat in the built file. */
    'SCAN_INFECTED',
    /** The virus scan could not run and the scan mode is strict. */
    'SCAN_UNAVAILABLE',
    /** Chromium could not be started, or the interior did not render in time. */
    'RENDER_FAILED',
    /** The renderer's processes went over their memory cap and were stopped (6.H-b). */
    'RENDER_MEMORY_LIMIT',
    /** The renderer's processes went over their CPU-time cap and were stopped (6.H-b). */
    'RENDER_CPU_LIMIT',
    /** EPUBCheck went over its memory cap and was stopped (6.H-b): the file is not handed out unvalidated. */
    'VALIDATOR_MEMORY_LIMIT',
    /** EPUBCheck went over its CPU-time cap and was stopped (6.H-b). */
    'VALIDATOR_CPU_LIMIT',
    /** The renderer filled its private directory (a tmpfs of its own size, issue #96) and was stopped. */
    'RENDER_OUT_OF_SPACE',
    /** EPUBCheck filled its private directory (or the exporter's own temporary space) and was stopped (issue #96). */
    'VALIDATOR_OUT_OF_SPACE',
    /** The tools' sandbox (bubblewrap) could not run here, so neither tool was started (6.H-b). */
    'SANDBOX_UNAVAILABLE',
    /** The book was deleted while the export waited. */
    'BOOK_GONE',
    /** The built file was larger than an export may be. */
    'TOO_LARGE',
    /** The exporter stopped (shut down, or the job was lost) before the file was ready. */
    'INTERRUPTED',
    /** The job could not be queued (the queue did not answer). */
    'QUEUE_UNAVAILABLE',
    /** The person who asked may no longer export (left the workspace, or lost the permission) by the time it ran. */
    'REQUESTER_NOT_PERMITTED',
    /** Anything else (logged with the export's id). */
    'INTERNAL_ERROR',
] as const;
export type ExportFailureReason = (typeof EXPORT_FAILURE_REASONS)[number];

/**
 * Warnings a READY export may carry (6.H-b, D42): what its file could not do, said, never a failure.
 *   GLYPHS_NOT_COVERED  the book holds characters neither its font nor a bundled fallback draws (the count is on the
 *                       row as `uncoveredGlyphs`; a reader shows its own font or a box for them).
 */
export const EXPORT_WARNINGS = ['GLYPHS_NOT_COVERED'] as const;
export type ExportWarning = (typeof EXPORT_WARNINGS)[number];

/** Why an EPUB is not store-ready. */
export const STORE_READY_REASONS = ['EPUBCHECK_FAILED', 'NOT_VALIDATED', 'NO_COVER', 'COVER_BELOW_STORE_MINIMUM'] as const;
export type StoreReadyReason = (typeof STORE_READY_REASONS)[number];

export const EXPORT_CONTENT_TYPE: Readonly<Record<ExportKindCode, string>> = {
    MANUSCRIPT_DOCX: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    EPUB: 'application/epub+zip',
    PRINT_PDF: 'application/pdf',
    MANUSCRIPT_MARKDOWN: 'text/markdown; charset=utf-8',
    BIBLE_PDF: 'application/pdf',
    BIBLE_MARKDOWN: 'application/zip',
};

const SUFFIX: Readonly<Record<ExportKindCode, string>> = {
    MANUSCRIPT_DOCX: '-manuscript.docx',
    EPUB: '.epub',
    PRINT_PDF: '-print.pdf',
    MANUSCRIPT_MARKDOWN: '-manuscript.md',
    BIBLE_PDF: '-bible.pdf',
    BIBLE_MARKDOWN: '-bible.zip',
};

/** `<book slug><suffix>`, ASCII ("book" when the title leaves nothing). */
export function exportFileName(slug: string, kind: ExportKindCode): string {
    return `${slug || 'book'}${SUFFIX[kind]}`;
}

/** An export file may be at most this large (a 150,000-word book's PDF is a few megabytes). */
export const EXPORT_MAX_BYTES = 200 * 1024 * 1024;
/** A cover upload may be at most this large. */
export const COVER_MAX_BYTES = 10 * 1024 * 1024;
/** Days a ready file is kept (D39: the newest of each kind per book, 30 days). */
export const EXPORT_RETENTION_DAYS = 30;
/**
 * Days a recorded version (`ExportSnapshot`) is kept from its LAST USE (owner decision 2026-12-04, #88: its creation,
 * and every later export that names it — a build of equal content or a rebuild — renews the year), whatever its
 * exports' files do: the daily retention job deletes a version unused for longer that no unexpired export (queued,
 * running, or ready with its file kept) names. An export whose version is gone can no longer be rebuilt exactly.
 */
export const EXPORT_SNAPSHOT_RETENTION_DAYS = 365;

/**
 * Covers a book keeps at most, its current one included (owner decision 2026-12-22). Adding one past it deletes the
 * oldest REMOVED covers (never the current one, never one a live build names), and an export that carried a deleted
 * cover can no longer be rebuilt: the rebuild fails `COVER_GONE`. Besides, the daily retention deletes a removed cover
 * once no export naming it can still be rebuilt (each one's version gone or past `EXPORT_SNAPSHOT_RETENTION_DAYS`).
 */
export const COVERS_KEPT_PER_BOOK_MAX = 20;

/** When a version last used at `lastUsedAt` is deleted at the earliest. */
export function snapshotKeptUntil(lastUsedAt: Date): Date {
    return new Date(lastUsedAt.getTime() + EXPORT_SNAPSHOT_RETENTION_DAYS * 24 * 3600 * 1000);
}

/** Exports listed on the page at most (newest first). */
export const EXPORTS_LISTED_MAX = 50;
/** A book may have this many exports queued or running at once. */
export const EXPORTS_IN_FLIGHT_MAX = 5;
/**
 * A WORKSPACE may have this many exports queued or running at once, across its books (owner decision 2026-12-22, A-59):
 * the exporter serves every workspace from one queue a build at a time, so a bound per book alone let a workspace with
 * many books hold the queue past `EXPORT_QUEUED_STALE_MS` and every other workspace's exports failed unbuilt.
 */
export const EXPORTS_IN_FLIGHT_WORKSPACE_MAX = 5;
/** A RUNNING export older than this reads FAILED INTERRUPTED (its exporter died: the render's own bound is 15 minutes). */
export const EXPORT_RUNNING_STALE_MS = 30 * 60 * 1000;
/** A QUEUED export older than this reads FAILED INTERRUPTED (no exporter took it), and the exporter will not start it. */
export const EXPORT_QUEUED_STALE_MS = 6 * 60 * 60 * 1000;

/**
 * What a row's status READS as, now: a running or queued export past its bound is FAILED INTERRUPTED, so the page
 * never shows a build that will not finish as one that will (and the in-flight count does not keep it).
 */
export function effectiveExportState(row: { status: ExportStatusCode; failureReason: string | null; startedAt: Date | null; createdAt: Date }, now: number = Date.now()): { status: ExportStatusCode; failureReason: string | null } {
    if (row.status === 'RUNNING' && now - (row.startedAt ?? row.createdAt).getTime() > EXPORT_RUNNING_STALE_MS) return { status: 'FAILED', failureReason: 'INTERRUPTED' };
    if (row.status === 'QUEUED' && now - row.createdAt.getTime() > EXPORT_QUEUED_STALE_MS) return { status: 'FAILED', failureReason: 'INTERRUPTED' };
    return { status: row.status, failureReason: row.failureReason };
}
