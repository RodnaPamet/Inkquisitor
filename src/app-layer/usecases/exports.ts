/**
 * EXPORTS, ON THE REQUEST PATH (Phase 6.2, D39). The files themselves are built by the separate exporter process
 * (`export-build.ts`, never imported here: the web tier loads no EPUB writer, no Chromium and no Java); this module
 * reads the page, takes requests, issues and serves downloads, and keeps the book's cover.
 *
 *   PERMISSION  `books.export` (OWNER and EDITOR; a READER may neither export nor download, D39) on every verb, read
 *               included: the list shows validation messages that may quote the book.
 *   REQUEST     a kind and its options (codes only, `ExportRequestSchema`), refused before anything is written when
 *               there is nothing to export (rule 6: zero is never complete): a manuscript kind needs a live scene
 *               with words (`EMPTY_MANUSCRIPT`), a bible kind an element (`EMPTY_BIBLE`) — both counted by aggregate,
 *               nothing decrypted. A game's spec (12.4) needs an entry of the game's own (409 `EMPTY_GAME`), no
 *               condition that needs an entry which was deleted (409 `SPEC_NOT_READY` with its `problems`), and someone
 *               who has seen what the file holds (409 `SPEC_NOTICE_NOT_SEEN`, until one spec export of the game says
 *               `noticeSeen`). A game's ink source (12.9) needs an encounter (409 `NO_ENCOUNTERS`: it would hold no
 *               knot). At most `EXPORTS_IN_FLIGHT_MAX` queued or running a book (409
 *               `EXPORTS_IN_FLIGHT`), and `EXPORTS_IN_FLIGHT_WORKSPACE_MAX` a workspace across its books (409
 *               `EXPORTS_IN_FLIGHT_WORKSPACE`, A-59: one exporter queue serves every workspace), counted under the
 *               workspace's request lock and then the book's. An EPUB with `cover` names the book's current cover.
 *               The row is written QUEUED and audited (`EXPORT_REQUESTED`: ids and codes), then one `export-build`
 *               job names it by id; a job that cannot be queued ends the row FAILED `QUEUE_UNAVAILABLE` at once.
 *   REBUILD     a new row of the same kind and options naming the SAME recorded version (`snapshotId`) and cover, so
 *               it builds the same file; refused (409 `NOT_REBUILDABLE`) for an export that recorded no version. One
 *               whose cover was deleted since (`coverGone`, owner decision 2026-12-22) cannot be built as it was: its
 *               view reads `rebuildable: false`, and a rebuild asked for anyway is written FAILED `COVER_GONE` at once,
 *               audited, and no job is queued.
 *   DOWNLOAD    two steps. POST issues a URL (`publicBaseUrl()`, never the request's host) signed for the caller
 *               and five minutes (`download-token.ts`); GET serves it — after the session, the membership and
 *               `books.export` again, the signature for THIS caller, the row READY with its file kept and its scan
 *               verdict downloadable — the stored object opened (`file-seal.ts`) and checked against the row's
 *               SHA-256. Audited `EXPORT_DOWNLOADED` (ids only). A stored bible bundle carries no author bio (the
 *               build never records it), and one built before that is served to a viewer without `workspace.shared`
 *               with its bio file left out (A-57).
 *   COVER       a JPEG or PNG through the bounded, virus-scanned upload path (`assertUploadClean`), recognised by its
 *               magic bytes and measured (`cover-image.ts`), stored sealed; the page shows which store minimums it
 *               meets (`store-cover-minimums.ts`). Replacing or removing it keeps the row and the file while an export
 *               names it (that export rebuilds with it, while the cover is stored), and deletes both when none does
 *               (A-60, under the book's request lock, the object after commit). A book keeps at most
 *               `COVERS_KEPT_PER_BOOK_MAX` covers (owner decision
 *               2026-12-22): adding one past it deletes the oldest removed covers in the same transaction (never the
 *               current one, never one a live build names; objects after commit), and the exports that carried them read
 *               `coverGone`. The daily retention deletes a removed cover once no export naming it can still be rebuilt
 *               (`export-retention.ts`); the book purge deletes the rest.
 */
import { createHash, randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { enqueue } from '@/app-layer/jobs/queue';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { ExportCoverRepository, ExportFileRepository, ExportReadRepository, ExportSnapshotRepository, type CoverRow, type ExportRow } from '@/app-layer/repositories/export-file.repository';
import { BibleElementRepository } from '@/app-layer/repositories/bible.repository';
import { mediumOf, type ProjectMedium } from '@/lib/bible/kinds';
import { questFile } from '@/lib/game/ink/write';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { AppError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors/types';
import { coverObjectKey, decodeValidationMessages } from '@/lib/export/storage';
import { sniffCover } from '@/lib/export/cover-image';
import { DOWNLOAD_URL_TTL_SECONDS, signDownload, verifyDownload } from '@/lib/export/download-token';
import { newFileKey, openFile, sealFile } from '@/lib/export/file-seal';
import {
    COVERS_KEPT_PER_BOOK_MAX,
    effectiveExportState,
    EXPORTS_IN_FLIGHT_MAX,
    EXPORTS_IN_FLIGHT_WORKSPACE_MAX,
    EXPORTS_LISTED_MAX,
    exportKindsForMedium,
    ExportRequestSchema,
    isShippedExportKind,
    optionsOf,
    exportReads,
    isDesignDocumentKind,
    isGameOnlyKind,
    INK_KIND,
    snapshotKeptUntil,
    storedOptions,
    type ExportKindCode,
    type ExportOptions,
    type ExportStatusCode,
} from '@/lib/export/options';
import { COVER_MINIMUMS_AS_OF, RECOMMENDED_COVER, storesBelowMinimum, type StoreCoverMinimum } from '@/lib/export/store-cover-minimums';
import { logger } from '@/lib/observability/logger';
import { getStorageProvider, assertWorkspaceKey } from '@/lib/storage';
import { isDownloadAllowed } from '@/lib/storage/av-scan';
import type { StorageProvider } from '@/lib/storage/types';
import { assertUploadClean, type ImportDeps } from './bible-import';
import { bundleZipWithoutAuthorBio } from './bible-export';
import { requireBook, requireNovel } from './bible-common';
import { assertFeature } from './entitlements';
import { milestoneSnapshotForExport, milestoneViews } from './game-milestones';
import type { GameMilestoneView } from '@/lib/game/readiness/vocabulary';
import { readSpecProblems } from './game-snapshot';
import { exportKindFeature } from '@/lib/billing/plans';

/**
 * 12.1 (D74): a game has no EPUB and no print interior, and a book no game spec (12.4); refused by name, whatever the
 * plan, and nothing is written.
 */
function assertExportKindOfMedium(medium: string, kind: ExportKindCode): void {
    if (exportKindsForMedium(mediumOf(medium)).includes(kind)) return;
    if (isGameOnlyKind(kind)) throw new ConflictError('A book has no export of that kind.', { reason: 'EXPORT_KIND_NOT_FOR_BOOK', kind });
    throw new ConflictError('A game has no export of that kind.', { reason: 'EXPORT_KIND_NOT_FOR_GAME', kind });
}

/** A game with no entry of its own has nothing to export (rule 6): 409 `EMPTY_GAME`. */
async function assertGameHasEntries(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string): Promise<void> {
    if ((await ExportReadRepository.gameEntries(db, ctx.workspaceId, bookId)) === 0) throw new ConflictError('The game has no entries of its own to export yet.', { reason: 'EMPTY_GAME' });
}

/** A game with no encounter has no ink source to write (12.9; rule 6): 409 `NO_ENCOUNTERS`. */
async function assertGameHasEncounters(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string): Promise<void> {
    if ((await ExportReadRepository.encounters(db, ctx.workspaceId, bookId)) === 0) throw new ConflictError('The game has no encounters to write as ink yet.', { reason: 'NO_ENCOUNTERS' });
}

/** The first spec of a game is refused until someone has said they saw what the file holds (12.4). */
async function assertSpecNoticeSeen(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, noticeSeen: boolean): Promise<void> {
    if (!noticeSeen && !(await ExportReadRepository.specNoticeSeen(db, ctx.workspaceId, bookId))) {
        throw new ConflictError('Say that you have seen what this file holds.', { reason: 'SPEC_NOTICE_NOT_SEEN' });
    }
}

/** 12.4: what a game's spec needs before one is asked for; every refusal before a row is written. */
async function assertSpecReady(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, noticeSeen: boolean): Promise<void> {
    await assertGameHasEntries(db, ctx, bookId);
    const { problems, total } = await readSpecProblems(db, ctx, bookId);
    if (total > 0) throw new ConflictError('Something in the game needs an entry that was deleted.', { reason: 'SPEC_NOT_READY', problems, total, truncated: total > problems.length });
    await assertSpecNoticeSeen(db, ctx, bookId, noticeSeen);
}

/** Phase 7.1 (D43): 403 PLAN_FEATURE_REQUIRED for an export kind the workspace's plan does not include. */
async function assertExportKindAllowed(db: PrismaTx, ctx: WorkspaceRequestContext, kind: string): Promise<void> {
    const feature = exportKindFeature(kind);
    if (feature) await assertFeature(db, ctx, feature);
}

// ─── The page ───────────────────────────────────────────────────────

export interface ExportValidationView {
    passed: boolean;
    version: string | null;
    counts: { fatal: number; error: number; warning: number; usage: number };
    /** Each message: EPUBCheck's id and severity, where it is, and its sentence (decrypted for this read only). */
    messages: Array<{ id: string; severity: string; path: string | null; line: number | null; column: number | null; text: string | null }>;
    /** More messages than were kept. */
    cut: boolean;
}

export interface ExportView {
    id: string;
    kind: ExportKindCode;
    status: ExportStatusCode;
    options: ExportOptions;
    failureReason: string | null;
    storeReady: boolean;
    storeReadyReasons: string[];
    validation: ExportValidationView | null;
    fileName: string | null;
    sizeBytes: number | null;
    pages: number | null;
    /** Non-failing warnings on a ready file (codes, `EXPORT_WARNINGS`; 6.H-b). */
    warnings: string[];
    /** With GLYPHS_NOT_COVERED: how many distinct characters no embedded font draws. */
    uncoveredGlyphs: number | null;
    /** 12.9: the blanks a game's ink source holds, once it is built; null for every other kind. */
    inkBlanks: number | null;
    /**
     * 12.9 (owner, 2026-12-30), with WINDOWS_RESERVED_NAME: each quest whose file in this ink source has a name Windows keeps
     * for a device: the file THIS EXPORT HOLDS (`quests/con.ink`, from the name the build stored, never from the address as it
     * stands now), the quest's name as it stands (null: deleted since) and whether its address has moved since.
     */
    windowsReservedQuests: WindowsReservedQuestView[];
    hasCover: boolean;
    /** The cover it carried was deleted since (owner decision 2026-12-22): a rebuild of it fails COVER_GONE. */
    coverGone: boolean;
    /** The file is kept and may be downloaded now. */
    downloadable: boolean;
    /** It recorded a version and the cover it carried is still stored, so it can be built again exactly. */
    rebuildable: boolean;
    rebuildOfId: string | null;
    /** 12.9: a game's spec asked from a milestone: made of the design as that milestone recorded it, not as it stood. */
    fromMilestone: boolean;
    createdAt: string;
    finishedAt: string | null;
    expiresAt: string | null;
    /** Its recorded version is kept until then (a year from when it was recorded); null: it has none. */
    versionKeptUntil: string | null;
    /** It was built from a version that is gone (a year old, or a purged scene's): it cannot be rebuilt exactly. */
    versionGone: boolean;
}

export interface WindowsReservedQuestView {
    id: string;
    /** The quest's name as it stands; null: deleted since. */
    name: string | null;
    /** The file this export holds, as the build wrote it (`quests/con.ink`). */
    file: string;
    /** The quest's address is no longer the one this file was named by: a new export names its file by the new one. */
    addressChanged: boolean;
}

/** The quests the listed rows name, as they stand: their names and addresses (one read for the page). */
export type QuestsNamed = ReadonlyMap<string, { name: string; slug: string }>;

async function questsNamed(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, rows: readonly ExportRow[]): Promise<QuestsNamed> {
    const ids = [...new Set(rows.flatMap((r) => r.windowsReservedQuestIds))];
    if (ids.length === 0) return new Map();
    return new Map((await BibleElementRepository.namesByIds(db, ctx.workspaceId, bookId, ids)).filter((e) => e.kind === 'QUEST').map((e) => [e.id, { name: e.name, slug: e.slug }] as const));
}

function windowsReservedQuests(row: ExportRow, quests: QuestsNamed): WindowsReservedQuestView[] {
    if (!row.warnings.includes('WINDOWS_RESERVED_NAME')) return [];
    // The file is the one the build wrote: the name it stored beside each id, never the address as it stands now, which may
    // have moved to another name Windows keeps (`con` to `nul`) and would name a file this export does not hold.
    return row.windowsReservedQuestIds.map((id, i) => {
        const built = row.windowsReservedNames[i];
        const file = questFile(built);
        const quest = quests.get(id);
        if (!quest) return { id, name: null, file, addressChanged: false };
        return { id, name: quest.name, file, addressChanged: quest.slug !== built };
    });
}

export interface CoverView {
    id: string;
    mediaType: string;
    width: number;
    height: number;
    sizeBytes: number;
    /** The stores whose minimum this image does not meet (empty: every one). */
    belowStores: StoreCoverMinimum['store'][];
    createdAt: string;
}

export interface ExportsPageView {
    book: { id: string; title: string; medium: ProjectMedium };
    exports: ExportView[];
    /** 12.2: exports among those read of a kind this version does not know, left out of `exports`. */
    unknownKindExports: number;
    /** More exports than are listed. */
    truncated: boolean;
    cover: CoverView | null;
    coverMinimums: { asOf: string; recommended: { width: number; height: number } };
    /** What the book holds, by aggregate: what the request refuses at zero (rule 6). */
    holds: { words: number; scenes: number; elements: number };
    /**
     * 12.4, a game's alone (null for a book): whether someone has said they read what a spec file of it holds; and, 12.9,
     * its milestones, newest first, any of which a spec may be asked from.
     */
    game: { specNoticeSeen: boolean; milestones: GameMilestoneView[] } | null;
}

function coverView(c: CoverRow | null): CoverView | null {
    if (!c) return null;
    return { id: c.id, mediaType: c.mediaType, width: c.width, height: c.height, sizeBytes: c.sizeBytes, belowStores: storesBelowMinimum(c.width, c.height), createdAt: c.createdAt.toISOString() };
}

interface StoredValidation {
    checker?: string;
    version?: string | null;
    passed?: boolean;
    counts?: { fatal: number; error: number; warning: number; usage: number };
    messages?: Array<{ id: string; severity: string; path?: string | null; line?: number | null; column?: number | null }>;
    cut?: boolean;
}

function validationView(stored: Prisma.JsonValue | null, sentences: string[]): ExportValidationView | null {
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return null;
    const v = stored as StoredValidation;
    return {
        passed: v.passed === true,
        version: v.version ?? null,
        counts: v.counts ?? { fatal: 0, error: 0, warning: 0, usage: 0 },
        messages: (v.messages ?? []).map((m, i) => ({ id: m.id, severity: m.severity, path: m.path ?? null, line: m.line ?? null, column: m.column ?? null, text: sentences[i] ?? null })),
        cut: v.cut === true,
    };
}

/** An export of a kind this version builds (12.2: a later release's row may name another). */
type KnownExportRow = ExportRow & { kind: ExportKindCode };
function isKnownExport(row: ExportRow): row is KnownExportRow {
    return isShippedExportKind(row.kind);
}

const EXPORT_KIND_NOT_KNOWN = { reason: 'EXPORT_KIND_NOT_KNOWN' } as const;

export function exportView(row: KnownExportRow, sentences: string[], now: number = Date.now(), quests: QuestsNamed = new Map()): ExportView {
    const state = effectiveExportState(row, now);
    return {
        id: row.id,
        kind: row.kind,
        status: state.status,
        options: storedOptions(row.kind, row.options),
        failureReason: state.failureReason,
        storeReady: row.storeReady,
        storeReadyReasons: row.storeReadyReasons,
        validation: validationView(row.validation, sentences),
        fileName: row.fileName,
        sizeBytes: row.sizeBytes,
        pages: row.pages,
        warnings: row.warnings,
        uncoveredGlyphs: row.uncoveredGlyphs,
        inkBlanks: row.inkBlanks,
        windowsReservedQuests: windowsReservedQuests(row, quests),
        hasCover: row.coverId !== null || row.coverGone,
        coverGone: row.coverGone,
        downloadable: state.status === 'READY' && row.objectKey !== null && isDownloadAllowed(row.scanStatus),
        // A coverGone export is not rebuildable (owner decision 2026-12-22): its rebuild can only fail COVER_GONE, so
        // the view never offers one; the rebuild route still answers a direct call with that named failure.
        rebuildable: row.snapshotId !== null && !row.coverGone && (state.status === 'READY' || state.status === 'EXPIRED' || state.status === 'FAILED'),
        rebuildOfId: row.rebuildOfId,
        fromMilestone: row.fromMilestone,
        createdAt: row.createdAt.toISOString(),
        finishedAt: row.finishedAt?.toISOString() ?? null,
        expiresAt: row.expiresAt?.toISOString() ?? null,
        versionKeptUntil: row.snapshot ? snapshotKeptUntil(row.snapshot.lastUsedAt).toISOString() : null,
        versionGone: row.snapshotId === null && (state.status === 'READY' || state.status === 'EXPIRED'),
    };
}

export async function getExportsPage(ctx: WorkspaceRequestContext, bookId: string): Promise<ExportsPageView> {
    await assertPermission(ctx, 'books.export');
    return runInWorkspaceContext(ctx, async (db) => {
        const book = await requireBook(db, ctx, bookId);
        const rows = await ExportFileRepository.list(db, ctx.workspaceId, bookId, EXPORTS_LISTED_MAX + 1);
        const listed = rows.slice(0, EXPORTS_LISTED_MAX);
        const messages = new Map((await ExportFileRepository.messagesOf(db, ctx.workspaceId, listed.map((r) => r.id))).map((m) => [m.id, decodeValidationMessages(m.validationMessages)] as const));
        const holds = await ExportReadRepository.holds(db, ctx.workspaceId, bookId);
        const quests = await questsNamed(db, ctx, bookId, listed);
        const game = mediumOf(book.medium) === 'GAME' ? { specNoticeSeen: await ExportReadRepository.specNoticeSeen(db, ctx.workspaceId, bookId), milestones: await milestoneViews(db, ctx, bookId) } : null;
        return {
            book: { id: book.id, title: book.title, medium: mediumOf(book.medium) },
            exports: listed.filter(isKnownExport).map((r) => exportView(r, messages.get(r.id) ?? [], Date.now(), quests)),
            unknownKindExports: listed.filter((r) => !isKnownExport(r)).length,
            truncated: rows.length > EXPORTS_LISTED_MAX,
            cover: coverView(await ExportCoverRepository.current(db, ctx.workspaceId, bookId)),
            coverMinimums: { asOf: COVER_MINIMUMS_AS_OF, recommended: { ...RECOMMENDED_COVER } },
            holds,
            game,
        };
    });
}

/** One export as the page polls it. */
export async function getExport(ctx: WorkspaceRequestContext, bookId: string, exportId: string): Promise<ExportView> {
    await assertPermission(ctx, 'books.export');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireBook(db, ctx, bookId);
        const row = await ExportFileRepository.find(db, ctx.workspaceId, bookId, exportId);
        if (!row) throw new NotFoundError('Export not found.');
        if (!isKnownExport(row)) throw new NotFoundError('Export not found.', EXPORT_KIND_NOT_KNOWN);
        const m = await ExportFileRepository.messagesOf(db, ctx.workspaceId, [row.id]);
        return exportView(row, decodeValidationMessages(m[0]?.validationMessages ?? null), Date.now(), await questsNamed(db, ctx, bookId, [row]));
    });
}

// ─── Requests ───────────────────────────────────────────────────────

export interface ExportRequestDeps {
    /** The enqueue (tests: a spy, or a queue of their own). */
    enqueue?: (payload: { workspaceId: string; exportId: string }, jobId: string) => Promise<unknown>;
}

async function queueBuild(ctx: WorkspaceRequestContext, row: ExportRow, deps: ExportRequestDeps): Promise<void> {
    const payload = { workspaceId: ctx.workspaceId, exportId: row.id };
    try {
        await (deps.enqueue ?? ((p, jobId) => enqueue('export-build', p, { jobId })))(payload, `export-build-${row.id}`);
    } catch (err) {
        logger.error('export.enqueue_failed', { component: 'exports', exportId: row.id, error: err instanceof AppError ? err.code : 'unknown' });
        await runInWorkspaceContext(ctx, (db) => ExportFileRepository.markFailed(db, ctx.workspaceId, row.id, 'QUEUE_UNAVAILABLE', new Date(), null));
        throw err;
    }
}

/**
 * The request locks, in their one order (A-59): the workspace's, then the book's. Every request and rebuild takes them
 * this way; the retention takes the book's alone, so no path holds the book's while it waits for the workspace's.
 */
async function lockExportRequests(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string): Promise<void> {
    await ExportFileRepository.lockWorkspaceRequests(db, ctx.workspaceId);
    await ExportFileRepository.lockRequests(db, bookId);
}

async function assertRoomInFlight(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string): Promise<void> {
    // The counts and the insert after them are one decision: held to commit, so a sixth request waits and then counts five.
    await lockExportRequests(db, ctx, bookId);
    // Counted in SQL under the stale rule, never the newest few read and filtered: a lost export reads FAILED and
    // holds no place, however many of them stand.
    const now = new Date();
    const live = await ExportFileRepository.countInFlight(db, ctx.workspaceId, bookId, now);
    if (live >= EXPORTS_IN_FLIGHT_MAX) throw new ConflictError('This book already has exports being built; wait for one to finish.', { reason: 'EXPORTS_IN_FLIGHT', max: EXPORTS_IN_FLIGHT_MAX });
    // A-59 (owner decision 2026-12-22): the workspace's share of the one exporter queue, across its books.
    const inWorkspace = await ExportFileRepository.countInFlightInWorkspace(db, ctx.workspaceId, now);
    if (inWorkspace >= EXPORTS_IN_FLIGHT_WORKSPACE_MAX) {
        throw new ConflictError('This workspace already has exports being built; wait for one to finish.', { reason: 'EXPORTS_IN_FLIGHT_WORKSPACE', max: EXPORTS_IN_FLIGHT_WORKSPACE_MAX });
    }
}

/** Request an export (`books.export`; the rules in the header). */
export async function requestExport(ctx: WorkspaceRequestContext, bookId: string, input: unknown, deps: ExportRequestDeps = {}): Promise<ExportView> {
    await assertPermission(ctx, 'books.export');
    const parsed = ExportRequestSchema.safeParse(input);
    if (!parsed.success) throw new ValidationError('That export request is not valid.', { reason: 'EXPORT_REQUEST_INVALID' });
    const request = parsed.data;
    const row = await runInWorkspaceContext(ctx, async (db): Promise<KnownExportRow> => {
        assertExportKindOfMedium((await requireBook(db, ctx, bookId)).medium, request.kind);
        // Phase 7.1 (D43): every kind but the Markdown manuscript, the bible's Markdown bundle and a game's Markdown design document (owner, 2026-12-30) is a paid plan's.
        await assertExportKindAllowed(db, ctx, request.kind);
        const reads = exportReads(request.kind);
        const holds = await ExportReadRepository.holds(db, ctx.workspaceId, bookId);
        const fromMilestone = 'milestoneId' in request && request.milestoneId !== undefined ? request.milestoneId : null;
        // 12.9: a spec from a milestone is made of the version it recorded, so the game as it stands is not asked (the
        // exporter asks the recorded one, and names what it finds); the notice still is.
        if ('noticeSeen' in request) await (fromMilestone === null ? assertSpecReady(db, ctx, bookId, request.noticeSeen) : assertSpecNoticeSeen(db, ctx, bookId, request.noticeSeen));
        // 12.9: the design document says what is broken under "Still open", so only an empty game is refused (rule 6).
        if (isDesignDocumentKind(request.kind)) await assertGameHasEntries(db, ctx, bookId);
        // 12.9: one knot an encounter, so a game with none has nothing to write.
        if (request.kind === INK_KIND) await assertGameHasEncounters(db, ctx, bookId);
        if (reads === 'MANUSCRIPT' && holds.words === 0) throw new ConflictError('The manuscript has no words to export yet.', { reason: 'EMPTY_MANUSCRIPT' });
        if (reads === 'BIBLE' && holds.elements === 0) throw new ConflictError('The bible has no entries to export yet.', { reason: 'EMPTY_BIBLE' });
        await assertRoomInFlight(db, ctx, bookId);
        const options = optionsOf(request);
        const cover = request.kind === 'EPUB' && request.cover ? await ExportCoverRepository.current(db, ctx.workspaceId, bookId) : null;
        // The version the milestone recorded, named now and used again (its year renewed): the build reads it, never the game.
        const snapshotId = fromMilestone === null ? null : await milestoneSnapshotForExport(db, ctx, bookId, fromMilestone);
        const created = await ExportFileRepository.create(db, ctx.workspaceId, {
            bookId,
            kind: request.kind,
            options: options as Prisma.InputJsonValue,
            requestedById: ctx.userId,
            coverId: cover?.id ?? null,
            fromMilestone: fromMilestone !== null,
            snapshotId,
            rebuildOfId: null,
        });
        await logEvent(ctx, { action: 'EXPORT_REQUESTED', entityType: 'Export', entityId: created.id, details: { bookId, kind: request.kind, options, coverId: cover?.id ?? null, ...(snapshotId === null ? {} : { snapshotId }) } }, { db });
        return { ...created, kind: request.kind };
    });
    await queueBuild(ctx, row, deps);
    return exportView(row, []);
}

/** Build an export again from its recorded version (`books.export`). */
export async function rebuildExport(ctx: WorkspaceRequestContext, bookId: string, exportId: string, deps: ExportRequestDeps = {}): Promise<ExportView> {
    await assertPermission(ctx, 'books.export');
    const made = await runInWorkspaceContext(ctx, async (db): Promise<{ row: KnownExportRow; queue: boolean }> => {
        const book = await requireBook(db, ctx, bookId);
        // The book's request lock BEFORE the original is read: the retention job deletes a year-old version under the
        // same lock, so the version read here is still there when the new row names it (its key is cleared otherwise,
        // and this refuses NOT_REBUILDABLE rather than failing the foreign key). The workspace's lock first (A-59).
        await lockExportRequests(db, ctx, bookId);
        const original = await ExportFileRepository.find(db, ctx.workspaceId, bookId, exportId);
        if (!original) throw new NotFoundError('Export not found.');
        if (!isKnownExport(original)) throw new ConflictError('This version does not build exports of that kind.', EXPORT_KIND_NOT_KNOWN);
        assertExportKindOfMedium(book.medium, original.kind);
        // Phase 7.1 (D43): a rebuild is a new build, held to the plan as a request is (a downgraded plan's old files stay downloadable).
        await assertExportKindAllowed(db, ctx, original.kind);
        const state = effectiveExportState(original);
        if (!original.snapshotId || state.status === 'QUEUED' || state.status === 'RUNNING') {
            throw new ConflictError('This export recorded no version to build again.', { reason: 'NOT_REBUILDABLE' });
        }
        // Owner decision 2026-12-22: the cover it carried is deleted (the book's cover cap, or the retention once its
        // version was), so the same file cannot be made again. A named build failure, at once: no job, no place held,
        // no year renewed for a version this row will never build from.
        if (original.coverGone) return { row: await rebuildWithCoverGone(db, ctx, bookId, original), queue: false };
        await assertRoomInFlight(db, ctx, bookId);
        // #88: a rebuild uses the version again, so its year starts again, under its content lock (taken after the
        // request lock, the retention's order).
        const snap = await ExportSnapshotRepository.findMeta(db, ctx.workspaceId, original.snapshotId);
        if (!snap) throw new ConflictError('This export recorded no version to build again.', { reason: 'NOT_REBUILDABLE' });
        await ExportSnapshotRepository.lockContent(db, bookId, snap.kind, snap.contentHash);
        await ExportSnapshotRepository.markUsed(db, ctx.workspaceId, snap.id);
        const created = await ExportFileRepository.create(db, ctx.workspaceId, {
            bookId,
            kind: original.kind,
            options: storedOptions(original.kind, original.options) as Prisma.InputJsonValue,
            requestedById: ctx.userId,
            coverId: original.coverId,
            fromMilestone: original.fromMilestone,
            snapshotId: original.snapshotId,
            rebuildOfId: original.id,
        });
        await logEvent(ctx, { action: 'EXPORT_REQUESTED', entityType: 'Export', entityId: created.id, details: { bookId, kind: original.kind, rebuildOfId: original.id, snapshotId: original.snapshotId } }, { db });
        return { row: { ...created, kind: original.kind }, queue: true };
    });
    if (made.queue) await queueBuild(ctx, made.row, deps);
    return exportView(made.row, []);
}

/**
 * A rebuild of an export whose cover is gone: the row (its kind and options, no version, `coverGone`) written and ended
 * FAILED `COVER_GONE` in the request's transaction, audited as a request and its failure (ids and codes). ONCE an
 * original (the final review's exports-4): the branch returns before the in-flight bound, so a row a call let any
 * `books.export` holder fill the exports page with failures, sixty a minute, pushing the real exports off its list;
 * a later rebuild of the same original answers the row already written and writes nothing.
 */
async function rebuildWithCoverGone(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, original: KnownExportRow): Promise<KnownExportRow> {
    const earlier = await ExportFileRepository.findCoverGoneRebuild(db, ctx.workspaceId, bookId, original.id);
    if (earlier) return { ...earlier, kind: original.kind };
    const created = await ExportFileRepository.create(db, ctx.workspaceId, {
        bookId,
        kind: original.kind,
        options: storedOptions(original.kind, original.options) as Prisma.InputJsonValue,
        requestedById: ctx.userId,
        coverId: null,
        coverGone: true,
        snapshotId: null,
        rebuildOfId: original.id,
    });
    await ExportFileRepository.markFailed(db, ctx.workspaceId, created.id, 'COVER_GONE', new Date(), null);
    await logEvent(ctx, { action: 'EXPORT_REQUESTED', entityType: 'Export', entityId: created.id, details: { bookId, kind: original.kind, rebuildOfId: original.id, snapshotId: original.snapshotId } }, { db });
    await logEvent(ctx, { action: 'EXPORT_FAILED', entityType: 'Export', entityId: created.id, details: { bookId, kind: original.kind, reason: 'COVER_GONE' } }, { db });
    const failed = await ExportFileRepository.find(db, ctx.workspaceId, bookId, created.id);
    if (!failed) throw new Error('rebuildWithCoverGone: the row it wrote is not readable');
    return { ...failed, kind: original.kind };
}

// ─── Downloads ──────────────────────────────────────────────────────

export interface IssuedDownload {
    url: string;
    expiresAt: string;
}

function readyFile(row: ExportRow | null): ExportRow & { objectKey: string } {
    if (!row) throw new NotFoundError('Export not found.');
    const state = effectiveExportState(row);
    if (state.status !== 'READY' || !row.objectKey) throw new ConflictError('This export has no file to download.', { reason: 'EXPORT_NOT_READY', status: state.status });
    if (!isDownloadAllowed(row.scanStatus)) throw new ConflictError('This file is not cleared for download.', { reason: 'EXPORT_NOT_CLEARED' });
    return row as ExportRow & { objectKey: string };
}

/** A signed download URL for a ready export, issued to the caller (`books.export`). `baseUrl` is `publicBaseUrl()`. */
export async function issueExportDownload(ctx: WorkspaceRequestContext, bookId: string, exportId: string, baseUrl: string, nowMs: number = Date.now()): Promise<IssuedDownload> {
    await assertPermission(ctx, 'books.export');
    const row = await runInWorkspaceContext(ctx, async (db) => {
        await requireBook(db, ctx, bookId);
        return readyFile(await ExportFileRepository.find(db, ctx.workspaceId, bookId, exportId));
    });
    const expires = Math.floor(nowMs / 1000) + DOWNLOAD_URL_TTL_SECONDS;
    const sig = signDownload({ workspaceId: ctx.workspaceId, exportId: row.id, userId: ctx.userId, expires });
    const path = `/api/w/${encodeURIComponent(ctx.workspaceSlug)}/books/${encodeURIComponent(bookId)}/exports/${encodeURIComponent(row.id)}/file`;
    return { url: `${baseUrl}${path}?expires=${expires}&sig=${encodeURIComponent(sig)}`, expiresAt: new Date(expires * 1000).toISOString() };
}

export interface ServedExport {
    fileName: string;
    contentType: string;
    bytes: Buffer;
}

export interface ServeDeps {
    storage?: StorageProvider;
    now?: number;
}

function asBuffer(bytes: Uint8Array): Buffer {
    return Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

async function readObject(storage: StorageProvider, key: string): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of storage.readStream(key)) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
    return Buffer.concat(chunks);
}

/** Serve a signed download (`books.export`, and the signature must name the caller). */
export async function serveExportDownload(ctx: WorkspaceRequestContext, bookId: string, exportId: string, query: { expires: string | null; sig: string | null }, deps: ServeDeps = {}): Promise<ServedExport> {
    await assertPermission(ctx, 'books.export');
    const expires = Number(query.expires);
    const verdict = query.sig && Number.isSafeInteger(expires) ? verifyDownload({ workspaceId: ctx.workspaceId, exportId, userId: ctx.userId, expires }, query.sig, deps.now) : 'BAD_SIGNATURE';
    // A link that is not this caller's, or is spent, opens nothing; it names no export either way.
    if (verdict !== 'OK') throw new ForbiddenError('This download link is not valid any more; download again from the exports page.', { reason: verdict === 'EXPIRED' ? 'LINK_EXPIRED' : 'LINK_INVALID' });
    const row = await runInWorkspaceContext(ctx, async (db) => {
        await requireBook(db, ctx, bookId);
        readyFile(await ExportFileRepository.find(db, ctx.workspaceId, bookId, exportId));
        return ExportFileRepository.findWithKey(db, ctx.workspaceId, exportId);
    });
    if (!row || !row.objectKey || !row.fileKey) throw new NotFoundError('Export not found.');
    assertWorkspaceKey(row.objectKey, ctx.workspaceId);
    const bytes = openFile(await readObject(deps.storage ?? getStorageProvider(), row.objectKey), row.fileKey);
    if (row.sha256 && createHash('sha256').update(bytes).digest('hex') !== row.sha256) {
        logger.error('export.download_integrity', { component: 'exports', exportId: row.id });
        throw new ConflictError('This file does not match what was built; build it again.', { reason: 'EXPORT_INTEGRITY' });
    }
    // A-57: whatever a stored bundle holds (one built before stored exports stopped recording it may carry the bio), a
    // viewer who may not read the workspace's author bio never receives it: the archive is served without that file.
    // Read from the archive's directory alone, and only re-zipped (paced, under an export slot) when it holds the bio.
    const served = row.kind === 'BIBLE_MARKDOWN' && !ctx.permissions.workspace.shared ? asBuffer(await bundleZipWithoutAuthorBio(ctx, bytes)) : bytes;
    await runInWorkspaceContext(ctx, (db) => logEvent(ctx, { action: 'EXPORT_DOWNLOADED', entityType: 'Export', entityId: row.id, details: { bookId, kind: row.kind, sizeBytes: served.length } }, { db }));
    return { fileName: row.fileName ?? 'export', contentType: row.contentType ?? 'application/octet-stream', bytes: served };
}

// ─── The cover ──────────────────────────────────────────────────────

export interface CoverDeps extends ImportDeps {
    storage?: StorageProvider;
}

/** Upload the book's cover (`books.export`): a JPEG or PNG, scanned, sniffed, measured, stored sealed. */
export async function uploadExportCover(ctx: WorkspaceRequestContext, bookId: string, bytes: Uint8Array, deps: CoverDeps = {}): Promise<CoverView> {
    await assertPermission(ctx, 'books.export');
    // An EPUB's cover: a game has none (12.1), so its cover routes are not there.
    await runInWorkspaceContext(ctx, (db) => requireNovel(db, ctx, bookId));
    const sniff = sniffCover(bytes);
    if (!sniff.ok) throw new ValidationError('A cover must be a JPEG or PNG image.', { reason: sniff.reason });
    const scanStatus = await assertUploadClean(ctx, bytes, deps, 'cover');
    const id = randomUUID().replace(/-/g, '');
    const objectKey = coverObjectKey(ctx.workspaceId, bookId, id);
    const fileKey = newFileKey();
    const storage = deps.storage ?? getStorageProvider();
    await storage.write(objectKey, sealFile(bytes, fileKey));
    let stored: { row: CoverRow; deletedObjectKeys: string[] };
    try {
        stored = await runInWorkspaceContext(ctx, async (db) => {
            await requireNovel(db, ctx, bookId);
            // A-60: the cover it replaces is deleted when no export names it (under the book's request lock).
            await ExportFileRepository.lockRequests(db, bookId);
            const now = new Date();
            const retired = await ExportCoverRepository.retireCurrent(db, ctx.workspaceId, bookId, now);
            const created = await ExportCoverRepository.create(db, ctx.workspaceId, {
                id,
                bookId,
                mediaType: sniff.mediaType,
                width: sniff.width,
                height: sniff.height,
                sizeBytes: bytes.byteLength,
                sha256: createHash('sha256').update(bytes).digest('hex'),
                scanStatus,
                objectKey,
                fileKey,
                uploadedById: ctx.userId,
            });
            // Owner decision 2026-12-22: the book keeps at most COVERS_KEPT_PER_BOOK_MAX covers, the new one counted; the
            // oldest removed ones past it go (their exports read coverGone), under the same lock.
            const trimmed = await ExportCoverRepository.trimToCap(db, ctx.workspaceId, bookId, now);
            await logEvent(
                ctx,
                {
                    action: 'EXPORT_COVER_UPLOADED',
                    entityType: 'ExportCover',
                    entityId: id,
                    details: { bookId, mediaType: sniff.mediaType, width: sniff.width, height: sniff.height, sizeBytes: bytes.byteLength, replacedDeleted: retired.deletedObjectKeys.length, capDeleted: trimmed.deleted.length },
                },
                { db },
            );
            for (const gone of trimmed.deleted) {
                await logEvent(ctx, { action: 'EXPORT_COVER_DELETED', entityType: 'ExportCover', entityId: gone.id, details: { bookId, reason: 'CAP', max: COVERS_KEPT_PER_BOOK_MAX } }, { db });
            }
            return { row: created, deletedObjectKeys: [...retired.deletedObjectKeys, ...trimmed.deleted.map((c) => c.objectKey)] };
        });
    } catch (err) {
        await storage.delete(objectKey).catch(() => undefined);
        throw err;
    }
    await deleteCoverObjects(ctx, storage, stored.deletedObjectKeys);
    return coverView(stored.row)!;
}

/** After commit: the objects of the covers a replacement or removal deleted (best effort, each failure logged). */
async function deleteCoverObjects(ctx: WorkspaceRequestContext, storage: StorageProvider, keys: readonly string[]): Promise<void> {
    for (const key of keys) {
        try {
            assertWorkspaceKey(key, ctx.workspaceId);
            await storage.delete(key);
        } catch (err) {
            logger.warn('export.cover_object_delete_failed', { component: 'exports', error: err instanceof AppError ? err.code : err instanceof Error ? err.name : 'unknown' });
        }
    }
}

/**
 * Stop using the book's cover (`books.export`): kept for the exports that carried it, and deleted, row and image, when
 * none did (A-60). A removed cover an export carried is deleted later by the book's cover cap
 * (`COVERS_KEPT_PER_BOOK_MAX`, in `uploadExportCover`), by the daily retention once no export naming it can still be
 * rebuilt (`export-retention.ts`, step 5), or by the book's purge (owner decision 2026-12-22); its exports then read
 * `coverGone`.
 */
export async function removeExportCover(ctx: WorkspaceRequestContext, bookId: string, deps: { storage?: StorageProvider } = {}): Promise<{ removed: number }> {
    await assertPermission(ctx, 'books.export');
    const { removed, deletedObjectKeys } = await runInWorkspaceContext(ctx, async (db) => {
        await requireNovel(db, ctx, bookId);
        await ExportFileRepository.lockRequests(db, bookId);
        const retired = await ExportCoverRepository.retireCurrent(db, ctx.workspaceId, bookId, new Date());
        if (retired.retired > 0) await logEvent(ctx, { action: 'EXPORT_COVER_REMOVED', entityType: 'Book', entityId: bookId, details: { removed: retired.retired, deleted: retired.deletedObjectKeys.length } }, { db });
        return { removed: retired.retired, deletedObjectKeys: retired.deletedObjectKeys };
    });
    await deleteCoverObjects(ctx, deps.storage ?? getStorageProvider(), deletedObjectKeys);
    return { removed };
}
