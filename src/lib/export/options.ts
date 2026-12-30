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
 *   GAME_SPEC_JSON    a game's spec for the tools it is made in (12.4, D77): `language` names the words' language, and
 *                     `detail` says whether the design notes go in (`DATA_ONLY`, the default, leaves them out).
 *   GAME_SPEC_MARKDOWN  the same spec to read, made from the same object. Both hold the game's names and the words a
 *                     player reads, so the first of a game is refused until someone has seen that said (`noticeSeen`).
 *
 *   GDD_MARKDOWN, GDD_DOCX, GDD_PDF  a game's design document (12.9, D74): the whole game in order, to read, in three
 *                     forms that hold the same entries. No option. It holds the game's names and design text, as the
 *                     bible's own exports do.
 *
 *   INK_SOURCE        a game's script as ink source (12.9, D75): a zip of `.ink` files, one knot an encounter, the
 *                     words the author's own and every gap a named blank. No option. Built from a recorded GAME_SCRIPT
 *                     version (the game and the scenes its encounters play), and played back before it is kept.
 *
 * Client-safe: no server import, so the exports page builds its form from the same lists.
 */
import { z } from 'zod';
import type { ProjectMedium } from '@/lib/bible/kinds';
import { SPEC_DETAILS, SPEC_LANGUAGE, SPEC_LANGUAGE_MAX, type SpecDetail } from '@/lib/game/spec/vocabulary';
import { DEFAULT_TRIM_SIZE, TRIM_SIZE_IDS, type TrimSizeId } from './trim-sizes';

/** The kinds this version builds: what a request offers and an export row it can read holds. */
export const SHIPPED_EXPORT_KINDS = ['MANUSCRIPT_DOCX', 'EPUB', 'PRINT_PDF', 'MANUSCRIPT_MARKDOWN', 'BIBLE_PDF', 'BIBLE_MARKDOWN', 'GAME_SPEC_JSON', 'GAME_SPEC_MARKDOWN', 'GDD_MARKDOWN', 'GDD_DOCX', 'GDD_PDF', 'INK_SOURCE'] as const;
export type ExportKindCode = (typeof SHIPPED_EXPORT_KINDS)[number];

/**
 * Every kind the database may hold (12.2, D74, D77; `ExportKind`, prisma/schema/enums.prisma). Since 12.9 shipped a
 * game's ink source, every stored kind is one this version builds; the reader of a row of a kind it does not know stays
 * (`isShippedExportKind`: left out of the page and counted), for the row a later release writes.
 */
export const STORED_EXPORT_KINDS = [...SHIPPED_EXPORT_KINDS] as const;
export type StoredExportKind = (typeof STORED_EXPORT_KINDS)[number];

export function isShippedExportKind(kind: string): kind is ExportKindCode {
    return (SHIPPED_EXPORT_KINDS as readonly string[]).includes(kind);
}

export const EXPORT_STATUSES = ['QUEUED', 'RUNNING', 'READY', 'FAILED', 'EXPIRED'] as const;
export type ExportStatusCode = (typeof EXPORT_STATUSES)[number];

/**
 * What a project of each medium may export (12.1, D74). A game has no store edition and no print interior: its script
 * leaves as DOCX or Markdown and its bible as before. Its spec is a game's alone (12.4): a book has none.
 */
const NOT_A_GAMES: readonly ExportKindCode[] = ['EPUB', 'PRINT_PDF'];
/** A game's spec, in its two forms (12.4). */
export const SPEC_KINDS = ['GAME_SPEC_JSON', 'GAME_SPEC_MARKDOWN'] as const satisfies readonly ExportKindCode[];
export type SpecKind = (typeof SPEC_KINDS)[number];
export function isSpecKind(kind: ExportKindCode): kind is SpecKind {
    return (SPEC_KINDS as readonly ExportKindCode[]).includes(kind);
}
/**
 * A game's design document, in its three forms (12.9, D74): the whole game to read, from the same recorded version as
 * its spec. It takes no option, and it is made of a game whose conditions are broken too: it says so under "Still open".
 */
export const DESIGN_DOCUMENT_KINDS = ['GDD_MARKDOWN', 'GDD_DOCX', 'GDD_PDF'] as const satisfies readonly ExportKindCode[];
export type DesignDocumentKind = (typeof DESIGN_DOCUMENT_KINDS)[number];
export function isDesignDocumentKind(kind: ExportKindCode): kind is DesignDocumentKind {
    return (DESIGN_DOCUMENT_KINDS as readonly ExportKindCode[]).includes(kind);
}
/** A game's script as ink source (12.9, D75). */
export const INK_KIND = 'INK_SOURCE' as const satisfies ExportKindCode;
/** The kinds only a game has: its spec, its design document and its ink. Worded in a game's own catalogue (`game.exports`). */
export function isGameOnlyKind(kind: ExportKindCode): kind is SpecKind | DesignDocumentKind | typeof INK_KIND {
    return isSpecKind(kind) || isDesignDocumentKind(kind) || kind === INK_KIND;
}
export function exportKindsForMedium(medium: ProjectMedium): readonly ExportKindCode[] {
    return SHIPPED_EXPORT_KINDS.filter((k) => (medium === 'GAME' ? !NOT_A_GAMES.includes(k) : !isGameOnlyKind(k)));
}

/** The DOCX fonts (D39): named in the document, not embedded — the reader's word processor supplies them. */
export const DOCX_FONTS = ['TIMES_NEW_ROMAN', 'COURIER_NEW', 'GARAMOND'] as const;
export type DocxFont = (typeof DOCX_FONTS)[number];
export const DOCX_FONT_NAME: Readonly<Record<DocxFont, string>> = { TIMES_NEW_ROMAN: 'Times New Roman', COURIER_NEW: 'Courier New', GARAMOND: 'Garamond' };

/** The bundled book fonts (D39): two SIL OFL serif families, embedded in the EPUB and the print PDF. */
export const BOOK_FONTS = ['EB_GARAMOND', 'LIBRE_BASKERVILLE'] as const;
export type BookFont = (typeof BOOK_FONTS)[number];

/**
 * The recorded version each kind is built from: the manuscript (so it needs a scene with words: rule 6), the bible's
 * bundle, the whole game (12.4), or the game with the scenes its encounters play (12.9: ink). Every shipped kind is
 * named, so `tsc` asks for a new one's.
 */
export type ExportReads = 'MANUSCRIPT' | 'BIBLE' | 'GAME' | 'GAME_SCRIPT';
const READS: Readonly<Record<ExportKindCode, ExportReads>> = {
    MANUSCRIPT_DOCX: 'MANUSCRIPT',
    EPUB: 'MANUSCRIPT',
    PRINT_PDF: 'MANUSCRIPT',
    MANUSCRIPT_MARKDOWN: 'MANUSCRIPT',
    BIBLE_PDF: 'BIBLE',
    BIBLE_MARKDOWN: 'BIBLE',
    GAME_SPEC_JSON: 'GAME',
    GAME_SPEC_MARKDOWN: 'GAME',
    GDD_MARKDOWN: 'GAME',
    GDD_DOCX: 'GAME',
    GDD_PDF: 'GAME',
    INK_SOURCE: 'GAME_SCRIPT',
};
export function exportReads(kind: ExportKindCode): ExportReads {
    return READS[kind];
}

export interface ExportOptions {
    docxFont?: DocxFont;
    bookFont?: BookFont;
    trim?: TrimSizeId;
    /** EPUB: carry the book's current cover (when it has one). */
    cover?: boolean;
    /** A game's spec (12.4): the language its words are in, a code such as `en` or `pt-BR`. */
    language?: string;
    /** A game's spec: whether the design notes go in. */
    detail?: SpecDetail;
    /** A game's spec: whoever asked had been told that the file holds the game's names and the words players read. */
    noticeSeen?: boolean;
}

const specOptions = {
    language: z.string().max(SPEC_LANGUAGE_MAX).regex(SPEC_LANGUAGE).default('en'),
    detail: z.enum(SPEC_DETAILS).default('DATA_ONLY'),
    noticeSeen: z.boolean().default(false),
    /** 12.9, the request's alone (`optionsOf` leaves it out): the milestone whose recorded version the spec is made from. */
    milestoneId: z.string().regex(/^[a-z0-9]{20,40}$/).optional(),
};

/** The request body: a kind and the options that kind takes (others refused, so nothing silent is stored). */
export const ExportRequestSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('MANUSCRIPT_DOCX'), docxFont: z.enum(DOCX_FONTS).default('TIMES_NEW_ROMAN') }).strict(),
    z.object({ kind: z.literal('EPUB'), bookFont: z.enum(BOOK_FONTS).default('EB_GARAMOND'), cover: z.boolean().default(true) }).strict(),
    z.object({ kind: z.literal('PRINT_PDF'), bookFont: z.enum(BOOK_FONTS).default('EB_GARAMOND'), trim: z.enum(TRIM_SIZE_IDS).default(DEFAULT_TRIM_SIZE) }).strict(),
    z.object({ kind: z.literal('MANUSCRIPT_MARKDOWN') }).strict(),
    z.object({ kind: z.literal('BIBLE_PDF') }).strict(),
    z.object({ kind: z.literal('BIBLE_MARKDOWN') }).strict(),
    z.object({ kind: z.literal('GAME_SPEC_JSON'), ...specOptions }).strict(),
    z.object({ kind: z.literal('GAME_SPEC_MARKDOWN'), ...specOptions }).strict(),
    z.object({ kind: z.literal('GDD_MARKDOWN') }).strict(),
    z.object({ kind: z.literal('GDD_DOCX') }).strict(),
    z.object({ kind: z.literal('GDD_PDF') }).strict(),
    z.object({ kind: z.literal('INK_SOURCE') }).strict(),
]);
export type ExportRequest = z.infer<typeof ExportRequestSchema>;

/**
 * The options a parsed request stores (the kind is its own column). A spec's `milestoneId` (12.9) is the REQUEST's, never
 * stored here: the row names the version to build from (`snapshotId`) and says `fromMilestone`. The release before 12.9
 * reads a stored options row with its own strict schema, so a member it does not know would fail its Exports page and
 * its exporter after a rollback: what is stored for a kind keeps the members that release knew.
 */
export function optionsOf(request: ExportRequest): ExportOptions {
    const options: Record<string, unknown> = { ...request };
    delete options.kind;
    delete options.milestoneId;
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
    /** The game has no entry of its own (12.4): a spec would hold no row. */
    'EMPTY_GAME',
    /** Something in the game needs an entry that was deleted (12.4): the author settles it first. */
    'SPEC_NOT_READY',
    /** The spec we built failed our own check (12.4): a fault of ours, so no file is handed out. */
    'SPEC_INVALID',
    /** The game has no encounter (12.9): its ink source would hold no knot. */
    'NO_ENCOUNTERS',
    /** A choice of an encounter cannot be one line of ink (12.9): it is never changed to fit. */
    'INK_LINE_UNSAFE',
    /** The ink source we wrote did not compile (12.9): a fault of ours, so no file is handed out. */
    'INK_COMPILE_FAILED',
    /** Played back, the ink source did not give the author's words as written (12.9): no file is handed out. */
    'INK_TEXT_CHANGED',
    /** The playback ran past its time, its memory or its turns (12.9), so nothing was proved: no file is handed out. */
    'INK_CHECK_STOPPED',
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
 *   WINDOWS_RESERVED_NAME  a game's ink source (12.9; owner, 2026-12-30) holds a quest's file whose name Windows keeps for
 *                       a device (`quests/con.ink`, `src/lib/game/ink/windows-names.ts`); the quests are on the row as
 *                       `windowsReservedQuestIds`, and the page names each by its name.
 * The database holds the list too (CHECK `Export_warnings_known`): a new warning is a forward migration widening that CHECK
 * in the change that adds it here (`tests/unit/export/export-warnings-check.test.ts`).
 */
export const EXPORT_WARNINGS = ['GLYPHS_NOT_COVERED', 'WINDOWS_RESERVED_NAME'] as const;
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
    GAME_SPEC_JSON: 'application/json; charset=utf-8',
    GAME_SPEC_MARKDOWN: 'text/markdown; charset=utf-8',
    GDD_MARKDOWN: 'text/markdown; charset=utf-8',
    GDD_DOCX: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    GDD_PDF: 'application/pdf',
    INK_SOURCE: 'application/zip',
};

const SUFFIX: Readonly<Record<ExportKindCode, string>> = {
    MANUSCRIPT_DOCX: '-manuscript.docx',
    EPUB: '.epub',
    PRINT_PDF: '-print.pdf',
    MANUSCRIPT_MARKDOWN: '-manuscript.md',
    BIBLE_PDF: '-bible.pdf',
    BIBLE_MARKDOWN: '-bible.zip',
    GAME_SPEC_JSON: '-game-spec.json',
    GAME_SPEC_MARKDOWN: '-game-spec.md',
    GDD_MARKDOWN: '-design.md',
    GDD_DOCX: '-design.docx',
    GDD_PDF: '-design.pdf',
    INK_SOURCE: '-ink.zip',
};

/**
 * `<book slug><suffix>`, ASCII ("book" when the title leaves nothing). A game's spec is named by its SHA-256 too (12.4):
 * the first `SPEC_NAME_HEX` characters before the extension, so two files of one name are one file.
 */
export function exportFileName(slug: string, kind: ExportKindCode, specSha256?: string): string {
    const suffix = SUFFIX[kind];
    const dot = suffix.lastIndexOf('.');
    return `${slug || 'book'}${specSha256 ? `${suffix.slice(0, dot)}-${specSha256.slice(0, SPEC_NAME_HEX)}${suffix.slice(dot)}` : suffix}`;
}
export const SPEC_NAME_HEX = 12;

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
