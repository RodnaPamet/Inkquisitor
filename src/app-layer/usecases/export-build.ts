/**
 * ONE EXPORT BUILD (Phase 6.2, D39): the body of the `export-build` job, run by the EXPORTER process alone (its image
 * carries the JRE and Chromium; `scripts/exporter.ts`). The worker hands it `{ workspaceId, exportId }`; nothing else
 * crosses Redis, and no word of the book is logged: a log line carries ids, codes and sizes.
 *
 *   1. CLAIM     the row in its workspace; anything but QUEUED is left alone (a duplicate job). A QUEUED row past
 *                `EXPORT_QUEUED_STALE_MS` already reads FAILED INTERRUPTED on the page, and is ended as it reads. The
 *                requester is read again from their CURRENT membership: one who left or lost `books.export` ends it
 *                FAILED `REQUESTER_NOT_PERMITTED`. Then QUEUED → RUNNING, conditionally.
 *   2. VERSION   a rebuild reads the snapshot it names (gone: `VERSION_GONE`); otherwise the book is read as it stands
 *                — the live manuscript in order, soft-deleted scenes, chapters and parts excluded (the outline read
 *                leaves them out), a batch of scenes a transaction; or the bible bundle — and recorded: one
 *                `ExportSnapshot` per distinct content (`snapshotContentHash`), shared by every export of it. An
 *                empty manuscript (no live scene with words) or bible ends `EMPTY_MANUSCRIPT` / `EMPTY_BIBLE` (rule 6).
 *   3. BUILD     outside every transaction, from the snapshot alone: the standard-manuscript-format DOCX, the EPUB 3
 *                (then EPUBCheck in its own process: its codes and locations kept plain, its sentences encrypted), the
 *                print interior through Paged.js in headless Chromium, the manuscript's plain Markdown (#86), the bible's
 *                PDF or Markdown bundle, a game's spec as JSON or as Markdown (12.4). A spec is asked again here what the
 *                request asked: no entry of the game's own ends `EMPTY_GAME`, a condition that needs a deleted entry
 *                `SPEC_NOT_READY`, and a file our own check refuses `SPEC_INVALID`, each with no file. A game's ink
 *                source (12.9) is written from a GAME_SCRIPT version (the game and the scenes its encounters play, the
 *                version listing those scenes for the purge), then COMPILED AND PLAYED BACK in a thread of its own
 *                (`src/lib/game/ink/check.ts`) before it is kept: no encounter ends `NO_ENCOUNTERS`, a choice that is
 *                not one line `INK_LINE_UNSAFE`, and a playback that fails `INK_COMPILE_FAILED`, `INK_TEXT_CHANGED` or
 *                `INK_CHECK_STOPPED`, each with no file.
 *   4. SCAN      ClamAV over the built bytes: INFECTED ends `SCAN_INFECTED`; a scan that cannot run ends
 *                `SCAN_UNAVAILABLE` in strict mode and is recorded SKIPPED otherwise.
 *   5. STORE     sealed under a key of its own (`file-seal.ts`) at `workspaces/<ws>/exports/<book>/<export>`, then one
 *                transaction marks it READY (only if still RUNNING; else the object is deleted again), gives it
 *                `EXPORT_RETENTION_DAYS`, makes every older ready export of its kind for the book due now (D39: the
 *                newest is kept), and audits `EXPORT_READY`.
 *
 * STORE-READY (an EPUB only): EPUBCheck ran and passed (no fatal, no error), the export carries a cover, and the cover
 * meets every store minimum. Anything else is a READY file with its reasons (`STORE_READY_REASONS`), never a failure.
 *
 * A failure at any step ends the row FAILED with a named reason (`EXPORT_FAILURE_REASONS`) and an `EXPORT_FAILED`
 * audit row; nothing throws to the job runner for a book's condition. The worker's shutdown aborts a build at its
 * next step (`INTERRUPTED`).
 */
import { createHash, randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { BookRepository } from '@/app-layer/repositories/book.repository';
import { ManuscriptSceneRepository, SceneBeatRepository } from '@/app-layer/repositories/manuscript.repository';
import { MembershipRepository } from '@/app-layer/repositories/membership.repository';
import { WorkspaceRepository } from '@/app-layer/repositories/workspace.repository';
import { ExportCoverRepository, ExportFileRepository, ExportReadRepository, ExportSnapshotRepository, type ExportRow } from '@/app-layer/repositories/export-file.repository';
import { BiblePdfTooLarge, renderBiblePdf } from '@/lib/bible/bible-pdf';
import { runInWorkspaceContext, jobScope, type WorkspaceScope } from '@/lib/db/rls-middleware';
import { scopeReachesBook } from '@/lib/db/book-scope';
import { BIBLE_EXPORT_MAX_STORED_BYTES, BIBLE_PDF_MAX_STORED_BYTES } from '@/app-layer/schemas/bible-transfer';
import { bylineFor, type ManuscriptPayload } from '@/lib/export/book-model';
import { manuscriptDocxSmf } from '@/lib/export/manuscript-docx';
import { manuscriptMarkdown } from '@/lib/export/manuscript-files';
import { buildManuscriptEpub, type EpubCover } from '@/lib/export/epub';
import type { EmbeddedFontsReport } from '@/lib/export/fallback-fonts';
import { EpubcheckUnavailableError, runEpubcheck, type EpubcheckResult } from '@/lib/export/epubcheck';
import { openFile, newFileKey, sealFile } from '@/lib/export/file-seal';
import { printHtml } from '@/lib/export/print-html';
import { renderPrintPdf, RenderError } from '@/lib/export/chromium-pdf';
import { SandboxLimitError, SandboxUnavailableError, type SandboxLimit } from '@/lib/export/sandbox';
import { slugify } from '@/lib/bible/slug';
import {
    effectiveExportState,
    EXPORT_CONTENT_TYPE,
    EXPORT_MAX_BYTES,
    EXPORT_RETENTION_DAYS,
    exportFileName,
    exportReads,
    storedOptions,
    type ExportFailureReason,
    isDesignDocumentKind,
    isShippedExportKind,
    type DesignDocumentKind,
    type ExportKindCode,
    type ExportOptions,
    type ExportWarning,
    type StoreReadyReason,
} from '@/lib/export/options';
import { parseBiblePayload, parseGamePayload, parseManuscriptPayload, parseScriptPayload, serialiseBiblePayload, serialiseGamePayload, serialiseManuscriptPayload, serialiseScriptPayload, snapshotContentHash, type BiblePayload } from '@/lib/export/snapshot';
import { exportObjectKey, sanitiseValidationMessages } from '@/lib/export/storage';
import type { GameSnapshot } from '@/lib/game/snapshot';
import { checkInkInWorker, inkWorkerScript } from '@/lib/game/ink/check';
import type { InkCheckAnswer } from '@/lib/game/ink/check-thread';
import { scriptScene } from '@/lib/game/ink/paragraphs';
import type { GameScript, ScriptScene } from '@/lib/game/ink/script';
import { InkLineUnsafe, inkZip, writeInkSource, type InkSource } from '@/lib/game/ink/write';
import { SCENE_BEATS_MAX, SCENES_PER_MANUSCRIPT_MAX } from '@/lib/manuscript/vocabulary';
import { designDocumentDocx } from '@/lib/game/document/docx';
import { designDocumentMarkdown } from '@/lib/game/document/markdown';
import { buildDesignDocument } from '@/lib/game/document/model';
import { designDocumentPdf } from '@/lib/game/document/pdf';
import { buildGameSpec, serialiseGameSpec, specSha256 } from '@/lib/game/spec/build';
import { gameSpecMarkdown } from '@/lib/game/spec/markdown';
import { refuseGameSpec, snapshotProblems } from '@/lib/game/spec/refuse';
import { isGameKind } from '@/lib/bible/kinds';
import { storesBelowMinimum } from '@/lib/export/store-cover-minimums';
import { sceneBlocks } from '@/lib/manuscript/scene-blocks';
import { logger } from '@/lib/observability/logger';
import { memberContext } from '@/app-layer/member-context';
import { memberMayStillAct } from './entitlements';
import { assertWorkspaceKey, getStorageProvider } from '@/lib/storage';
import { scanBuffer, scanMode, type ScanResult } from '@/lib/storage/av-scan';
import type { StorageProvider } from '@/lib/storage/types';
import { bibleBundleZipPaced, bundleWithoutAuthorBio, isExportTooLarge, readBibleBundle } from './bible-export';
import { readGameSnapshot } from './game-snapshot';
import { byRank, readOutlineRows } from './manuscript-common';

/** Scenes whose text is read in one transaction while a manuscript is recorded. */
export const EXPORT_SCENE_BATCH = 100;
/** A transaction reading a batch of scenes, or recording a snapshot, may run this long. */
const READ_TX_TIMEOUT_MS = 60_000;

export interface ExportBuildDeps {
    storage?: StorageProvider;
    scan?: (bytes: Buffer) => Promise<ScanResult>;
    /** EPUBCheck (tests: a fake; omitted: the configured jar, or "not validated" without one). */
    epubcheck?: (bytes: Uint8Array) => Promise<EpubcheckResult>;
    /** The print renderer (tests: a fake). */
    renderPdf?: typeof renderPrintPdf;
    /** The playback of a game's ink source (12.9; omitted: the worker thread beside the exporter that runs). */
    inkCheck?: (source: InkSource, signal?: AbortSignal) => Promise<InkCheckAnswer>;
    signal?: AbortSignal;
    now?: () => Date;
}

export interface ExportBuildOutcome {
    ran: boolean;
    status: 'READY' | 'FAILED' | null;
    failureReason?: ExportFailureReason;
}

class BuildFailure extends Error {
    constructor(readonly reason: ExportFailureReason) {
        super(reason);
        this.name = 'BuildFailure';
    }
}

/** A render's failed stage as the export's reason (a cap reached is named by its cap, 6.H-b and issue #96). */
const RENDER_FAILURES: Readonly<Record<RenderError['stage'], ExportFailureReason>> = {
    launch: 'RENDER_FAILED',
    layout: 'RENDER_FAILED',
    print: 'RENDER_FAILED',
    memory: 'RENDER_MEMORY_LIMIT',
    cpu: 'RENDER_CPU_LIMIT',
    disk: 'RENDER_OUT_OF_SPACE',
    sandbox: 'SANDBOX_UNAVAILABLE',
};

/** A validator's cap as the export's reason. */
const VALIDATOR_FAILURES: Readonly<Record<SandboxLimit, ExportFailureReason>> = {
    memory: 'VALIDATOR_MEMORY_LIMIT',
    cpu: 'VALIDATOR_CPU_LIMIT',
    disk: 'VALIDATOR_OUT_OF_SPACE',
};

// ─── Reading and recording the version ──────────────────────────────

/** What a manuscript version holds, for the purge (D36): its scenes, and its parts and chapters (their titles; A-62). */
type ManuscriptHolds = { sceneIds: string[]; structureIds: string[] };

async function readManuscriptPayload(ctx: WorkspaceRequestContext, bookId: string, book: BookIdentity): Promise<{ payload: ManuscriptPayload } & ManuscriptHolds> {
    const { rows, byline } = await runInWorkspaceContext(ctx, async (db) => ({
        rows: await readOutlineRows(db, ctx, bookId),
        byline: bylineFor(book.penName, await ExportReadRepository.ownerName(db, ctx.workspaceId)),
    }));
    const ids = rows.scenes.map((s) => s.id);
    const blocksOf = new Map<string, { title: string | null; blocks: ReturnType<typeof sceneBlocks>; words: number }>();
    for (let i = 0; i < ids.length; i += EXPORT_SCENE_BATCH) {
        const batch = ids.slice(i, i + EXPORT_SCENE_BATCH);
        const full = await runInWorkspaceContext(ctx, (db) => ManuscriptSceneRepository.findFull(db, ctx.workspaceId, bookId, batch), { timeout: READ_TX_TIMEOUT_MS });
        for (const s of full) blocksOf.set(s.id, { title: s.title, blocks: sceneBlocks(s.text), words: s.wordCount });
    }
    let words = 0;
    let scenes = 0;
    const sceneIds: string[] = [];
    // Every part and chapter the payload maps, empty ones too: each carries its title (A-62).
    const structureIds: string[] = [];
    const parts = byRank(rows.parts).map((p) => {
        structureIds.push(p.id);
        const chapters = byRank(rows.chapters.filter((c) => c.partId === p.id)).map((c) => {
            structureIds.push(c.id);
            const sceneRows = byRank(rows.scenes.filter((s) => s.chapterId === c.id && blocksOf.has(s.id))).map((s) => {
                const scene = blocksOf.get(s.id)!;
                sceneIds.push(s.id);
                words += scene.words;
                if (scene.words > 0) scenes++;
                return { title: scene.title, blocks: scene.blocks };
            });
            return { title: c.title, scenes: sceneRows };
        });
        return { title: p.title, chapters };
    });
    const payload: ManuscriptPayload = {
        v: 1,
        bookTitle: book.title,
        byline,
        singleDefaultPart: parts.length === 1 && parts[0].title === null,
        parts,
        words,
        scenes,
    };
    return { payload, sceneIds, structureIds };
}

async function readBiblePayload(ctx: WorkspaceRequestContext, bookId: string, book: BookIdentity, maxStoredBytes: number): Promise<BiblePayload> {
    return runInWorkspaceContext(
        ctx,
        async (db) => {
            try {
                // Never the workspace's author bio (A-57): the recorded version and its file are every `books.export`
                // holder's of the book to download and rebuild, a co-author's included, and the bio is a full member's.
                const bundle = await readBibleBundle(db, ctx, bookId, { authorBio: false, maxStoredBytes });
                const workspaceName = (await WorkspaceRepository.findName(db, ctx.workspaceId)) ?? ctx.workspaceSlug;
                const byline = bylineFor(book.penName, await ExportReadRepository.ownerName(db, ctx.workspaceId));
                return { v: 1 as const, workspaceName, byline, bundle };
            } catch (err) {
                if (isExportTooLarge(err)) throw new BuildFailure('BIBLE_TOO_LARGE');
                throw err;
            }
        },
        { timeout: READ_TX_TIMEOUT_MS },
    );
}

/** One moment of the game: a save made while it is read is wholly in it or wholly out, so a row's version is the one its fields came from. */
async function readGamePayload(ctx: WorkspaceRequestContext, bookId: string, book: BookIdentity): Promise<GameSnapshot> {
    try {
        return await runInWorkspaceContext(ctx, (db) => readGameSnapshot(db, ctx, { id: bookId, title: book.title }), { timeout: READ_TX_TIMEOUT_MS, isolationLevel: 'RepeatableRead' });
    } catch (err) {
        if (isExportTooLarge(err)) throw new BuildFailure('BIBLE_TOO_LARGE');
        throw err;
    }
}

/** Every link of a live scene to a beat, at most: each scene, each beat it may name. */
const SCRIPT_LINKS_MAX = SCENES_PER_MANUSCRIPT_MAX * SCENE_BEATS_MAX;

/**
 * A game and the scenes its encounters play (12.9), at ONE MOMENT: the game, the links of scenes to the beats an encounter
 * `plays`, the outline and those scenes' text in one RepeatableRead transaction, so a scene saved meanwhile is wholly in
 * the version or wholly out. Only live scenes (the outline's and `findFull`'s own rule); a scene with no words is not held.
 */
async function readScriptPayload(ctx: WorkspaceRequestContext, bookId: string, book: BookIdentity): Promise<{ payload: GameScript; sceneIds: string[] }> {
    try {
        return await runInWorkspaceContext(
            ctx,
            async (db) => {
                const game = await readGameSnapshot(db, ctx, { id: bookId, title: book.title });
                const kindOf = new Map(game.entries.map((e) => [e.id, e.kind] as const));
                const played = [...new Set(game.links.filter((l) => l.type === 'plays' && kindOf.get(l.fromId) === 'ENCOUNTER' && kindOf.get(l.toId) === 'PLOT_BEAT').map((l) => l.toId))].sort();
                const beatsOf = new Map<string, string[]>();
                // One past the bound, so a cut read is known and never taken for the whole script. The bound is every link a
                // manuscript's live scenes can hold, so nothing a save allows passes it; a script that did could not be
                // played back whole, and is refused as one that was not.
                const links = await SceneBeatRepository.linksForBeats(db, ctx.workspaceId, bookId, played, SCRIPT_LINKS_MAX + 1);
                if (links.length > SCRIPT_LINKS_MAX) throw new BuildFailure('INK_CHECK_STOPPED');
                for (const l of links) beatsOf.set(l.sceneId, [...(beatsOf.get(l.sceneId) ?? []), l.beatElementId]);
                const rows = beatsOf.size === 0 ? null : await readOutlineRows(db, ctx, bookId);
                const ordered = rows === null ? [] : byRank(rows.parts).flatMap((p) => byRank(rows.chapters.filter((c) => c.partId === p.id)).flatMap((c) => byRank(rows.scenes.filter((s) => s.chapterId === c.id && beatsOf.has(s.id)))));
                const read = new Map<string, ScriptScene | null>();
                for (let i = 0; i < ordered.length; i += EXPORT_SCENE_BATCH) {
                    const batch = ordered.slice(i, i + EXPORT_SCENE_BATCH).map((s) => s.id);
                    for (const s of await ManuscriptSceneRepository.findFull(db, ctx.workspaceId, bookId, batch)) read.set(s.id, scriptScene(s.id, beatsOf.get(s.id) ?? [], s.text));
                }
                const scenes = ordered.flatMap((s) => read.get(s.id) ?? []);
                return { payload: { v: 1 as const, game, scenes }, sceneIds: scenes.map((s) => s.id) };
            },
            { timeout: READ_TX_TIMEOUT_MS, isolationLevel: 'RepeatableRead' },
        );
    } catch (err) {
        if (isExportTooLarge(err)) throw new BuildFailure('BIBLE_TOO_LARGE');
        throw err;
    }
}

/** A game with no encounter has no knot to write (rule 6). */
function assertHasEncounters(game: GameSnapshot): void {
    if (!game.entries.some((e) => e.kind === 'ENCOUNTER')) throw new BuildFailure('NO_ENCOUNTERS');
}

/** What the request refused, asked of the game as it was read: the design may have changed since. */
function assertGameHasEntries(game: GameSnapshot): void {
    if (!game.entries.some((e) => isGameKind(e.kind))) throw new BuildFailure('EMPTY_GAME');
}
function assertSpecCanBeMade(game: GameSnapshot): void {
    assertGameHasEntries(game);
    if (snapshotProblems(game).length > 0) throw new BuildFailure('SPEC_NOT_READY');
}

/** The claimed row, once its kind is one this exporter builds (12.2). */
type KnownRow = ExportRow & { kind: ExportKindCode };

type RecordedVersion =
    | { kind: 'MANUSCRIPT'; payload: ManuscriptPayload; id: string; at: Date }
    | { kind: 'BIBLE'; payload: BiblePayload; id: string; at: Date }
    | { kind: 'GAME'; payload: GameSnapshot; id: string; at: Date }
    | { kind: 'GAME_SCRIPT'; payload: GameScript; id: string; at: Date };

/** The title a version was recorded under: what its file is named by. */
function titleOf(version: RecordedVersion): string {
    if (version.kind === 'MANUSCRIPT') return version.payload.bookTitle;
    if (version.kind === 'GAME_SCRIPT') return version.payload.game.title;
    return version.kind === 'GAME' ? version.payload.title : version.payload.bundle.book.title;
}

/** Read the book as it stands and record it (or find the identical recording); refuses an empty book (rule 6). */
/** The book as the build read it when it claimed the row (its title and pen name). */
type BookIdentity = { title: string; penName: string | null };

async function recordVersion(ctx: WorkspaceRequestContext, row: KnownRow, book: BookIdentity): Promise<RecordedVersion> {
    const reads = exportReads(row.kind);
    if (reads === 'MANUSCRIPT') {
        const { payload, sceneIds, structureIds } = await readManuscriptPayload(ctx, row.bookId, book);
        if (payload.words === 0 || payload.scenes === 0) throw new BuildFailure('EMPTY_MANUSCRIPT');
        const serialised = serialiseManuscriptPayload(payload);
        const snap = await storeSnapshot(ctx, row, 'MANUSCRIPT', serialised, { sceneIds, structureIds }, payload.words);
        return { kind: 'MANUSCRIPT', payload, id: snap.id, at: snap.createdAt };
    }
    if (reads === 'GAME_SCRIPT') {
        const { payload, sceneIds } = await readScriptPayload(ctx, row.bookId, book);
        // Before it is recorded, as a spec's game is asked: a game with no encounter leaves no version behind.
        assertHasEncounters(payload.game);
        const serialised = serialiseScriptPayload(payload);
        // It holds the scenes it lists and no part's or chapter's title, so a purged scene takes it and nothing else does (D36).
        const snap = await storeSnapshot(ctx, row, 'GAME_SCRIPT', serialised, { sceneIds, structureIds: [] }, payload.game.entries.length);
        return { kind: 'GAME_SCRIPT', payload: parseScriptPayload(serialised), id: snap.id, at: snap.createdAt };
    }
    if (reads === 'GAME') {
        const payload = await readGamePayload(ctx, row.bookId, book);
        // Before it is recorded: a game no spec can be made of leaves no version behind. The design document (12.9) is
        // made of a game with a broken condition too, and says so; an empty game makes neither.
        if (isDesignDocumentKind(row.kind)) assertGameHasEntries(payload);
        else assertSpecCanBeMade(payload);
        const serialised = serialiseGamePayload(payload);
        const snap = await storeSnapshot(ctx, row, 'GAME', serialised, { sceneIds: [], structureIds: [] }, payload.entries.length);
        return { kind: 'GAME', payload: parseGamePayload(serialised), id: snap.id, at: snap.createdAt };
    }
    // The PDF reads a smaller bible than the bundle (audit A-58, second round): its heap grows with what it prints.
    const payload = await readBiblePayload(ctx, row.bookId, book, row.kind === 'BIBLE_PDF' ? BIBLE_PDF_MAX_STORED_BYTES : BIBLE_EXPORT_MAX_STORED_BYTES);
    if (payload.bundle.elements.length === 0) throw new BuildFailure('EMPTY_BIBLE');
    const serialised = serialiseBiblePayload(payload);
    const snap = await storeSnapshot(ctx, row, 'BIBLE', serialised, { sceneIds: [], structureIds: [] }, payload.bundle.elements.length);
    // Read back through the parser, so a fresh build and a rebuild read the same shape.
    return { kind: 'BIBLE', payload: parseBiblePayload(serialised), id: snap.id, at: snap.createdAt };
}

async function storeSnapshot(ctx: WorkspaceRequestContext, row: ExportRow, kind: 'MANUSCRIPT' | 'BIBLE' | 'GAME' | 'GAME_SCRIPT', serialised: string, holds: ManuscriptHolds, units: number) {
    const contentHash = snapshotContentHash(ctx.workspaceId, kind, serialised);
    return runInWorkspaceContext(
        ctx,
        async (db) => {
            await ExportSnapshotRepository.lockContent(db, row.bookId, kind, contentHash);
            const found = await ExportSnapshotRepository.findByHash(db, ctx.workspaceId, row.bookId, kind, contentHash);
            const snap = found ?? (await ExportSnapshotRepository.create(db, ctx.workspaceId, { bookId: row.bookId, kind, contentHash, payload: serialised, sceneIds: holds.sceneIds, units }));
            // What holds the content NOW (A-61, A-62): a version found by its content may have been recorded from rows since
            // deleted, its text now held by live ones (the same text recreated); a purge of the old rows must not take it.
            await ExportSnapshotRepository.setHolds(db, ctx.workspaceId, snap.id, holds);
            if (!(await ExportFileRepository.setSnapshot(db, ctx.workspaceId, row.id, snap.id))) throw new BuildFailure('INTERRUPTED');
            // #88: a version found by its content is used again, so its year starts again (a new one is stamped by its insert).
            if (found) await ExportSnapshotRepository.markUsed(db, ctx.workspaceId, snap.id);
            return snap;
        },
        { timeout: READ_TX_TIMEOUT_MS },
    );
}

async function readRecordedVersion(ctx: WorkspaceRequestContext, row: ExportRow): Promise<RecordedVersion> {
    const snap = row.snapshotId ? await runInWorkspaceContext(ctx, (db) => ExportSnapshotRepository.findWithPayload(db, ctx.workspaceId, row.snapshotId!)) : null;
    if (!snap) throw new BuildFailure('VERSION_GONE');
    if (snap.kind === 'GAME') return { kind: 'GAME', payload: parseGamePayload(snap.payload), id: snap.id, at: snap.createdAt };
    if (snap.kind === 'GAME_SCRIPT') return { kind: 'GAME_SCRIPT', payload: parseScriptPayload(snap.payload), id: snap.id, at: snap.createdAt };
    return snap.kind === 'MANUSCRIPT'
        ? { kind: 'MANUSCRIPT', payload: parseManuscriptPayload(snap.payload), id: snap.id, at: snap.createdAt }
        : { kind: 'BIBLE', payload: parseBiblePayload(snap.payload), id: snap.id, at: snap.createdAt };
}

// ─── Building ───────────────────────────────────────────────────────

interface Built {
    bytes: Uint8Array;
    pages: number | null;
    validation: Prisma.InputJsonValue | null;
    validationSentences: string[] | null;
    storeReady: boolean;
    storeReadyReasons: StoreReadyReason[];
    /** Non-failing warnings (6.H-b): GLYPHS_NOT_COVERED with its count; WINDOWS_RESERVED_NAME with its quests (12.9). */
    warnings: ExportWarning[];
    uncoveredGlyphs: number | null;
    /** A game's spec (12.4): the SHA-256 of its JSON, which its file is named by in either form. */
    specSha256?: string;
    /** A game's ink source (12.9): how many blanks it holds. */
    inkBlanks?: number;
    /** A game's ink source (12.9), with WINDOWS_RESERVED_NAME: the quests whose file Windows cannot open. */
    windowsReservedQuestIds?: readonly string[];
    /** Beside each of those ids, the device name its file holds (`con`): the file this export holds, named on the page. */
    windowsReservedNames?: readonly string[];
}

/** The warnings an EPUB's or a print interior's embedded fonts leave (a count, never the characters). */
function fontWarnings(fonts: EmbeddedFontsReport): Pick<Built, 'warnings' | 'uncoveredGlyphs'> {
    return fonts.uncovered > 0 ? { warnings: ['GLYPHS_NOT_COVERED'], uncoveredGlyphs: fonts.uncovered } : { warnings: [], uncoveredGlyphs: null };
}

/** A stable `urn:uuid:` for a recorded version: the EPUB's identifier does not change between builds of it. */
export function epubIdentifier(snapshotId: string): string {
    const h = createHash('sha256').update(`inkquisitor-epub-id/1\u0000${snapshotId}`).digest('hex');
    return `urn:uuid:${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 0x3) | 0x8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function readCover(ctx: WorkspaceRequestContext, coverId: string, storage: StorageProvider): Promise<EpubCover & { width: number; height: number }> {
    const cover = await runInWorkspaceContext(ctx, (db) => ExportCoverRepository.findWithKey(db, ctx.workspaceId, coverId));
    if (!cover) throw new BuildFailure('COVER_GONE');
    assertWorkspaceKey(cover.objectKey, ctx.workspaceId);
    const chunks: Buffer[] = [];
    for await (const chunk of storage.readStream(cover.objectKey)) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
    const bytes = openFile(Buffer.concat(chunks), cover.fileKey);
    return { bytes, mediaType: cover.mediaType === 'image/png' ? 'image/png' : 'image/jpeg', width: cover.width, height: cover.height };
}

function validationOf(r: EpubcheckResult): { validation: Prisma.InputJsonValue; sentences: string[] } {
    return {
        validation: {
            checker: r.checker,
            version: r.version,
            passed: r.passed,
            counts: r.counts,
            messages: r.messages.map((m) => ({ id: m.id, severity: m.severity, path: m.path, line: m.line, column: m.column })),
            cut: r.messages.length < r.counts.fatal + r.counts.error + r.counts.warning + r.counts.usage,
        } as Prisma.InputJsonValue,
        sentences: r.sentences,
    };
}

/**
 * A game's design document (12.9) in the form asked for: one model, made from the recorded game alone, and its renderer.
 * The PDF is held to the bible PDF's bounds, and refused by the same name.
 */
async function buildDesignDocumentFile(kind: DesignDocumentKind, game: GameSnapshot, at: Date): Promise<Uint8Array> {
    assertGameHasEntries(game);
    const model = buildDesignDocument(game);
    if (kind === 'GDD_MARKDOWN') return new TextEncoder().encode(designDocumentMarkdown(model));
    if (kind === 'GDD_DOCX') return designDocumentDocx(model, { at });
    try {
        return await designDocumentPdf(model, { generatedAt: at.toISOString() });
    } catch (err) {
        if (err instanceof BiblePdfTooLarge) throw new BuildFailure('BIBLE_TOO_LARGE');
        throw err;
    }
}

/** A game's spec as the bytes of the form asked for, checked before it is handed on (12.4). */
function buildSpecFile(row: ExportRow, options: ExportOptions, game: GameSnapshot): Pick<Built, 'bytes'> & { specSha256: string } {
    // A rebuild's version was asked when it was recorded; asked again, so no path to the builder skips it.
    assertSpecCanBeMade(game);
    const spec = buildGameSpec(game, { language: options.language ?? 'en', detail: options.detail ?? 'DATA_ONLY' });
    const faults = refuseGameSpec(spec);
    if (faults.length > 0) {
        // Ids and codes: a fault holds no word of the author's.
        logger.error('export.spec_invalid', { component: 'export-build', exportId: row.id, faults: faults.length, first: faults[0]!.code, at: faults[0]!.at });
        throw new BuildFailure('SPEC_INVALID');
    }
    const json = serialiseGameSpec(spec);
    return { bytes: new TextEncoder().encode(row.kind === 'GAME_SPEC_MARKDOWN' ? gameSpecMarkdown(spec) : json), specSha256: specSha256(json) };
}

/** The playback as the exporter runs it: a worker thread, whose file stands beside the program that runs. */
function inkCheckInThread(source: InkSource, signal?: AbortSignal): Promise<InkCheckAnswer> {
    return checkInkInWorker(inkWorkerScript(process.argv[1] ?? ''), source, { signal });
}

/**
 * A game's ink source (12.9, D75): written from the recorded game and script alone, then compiled and played back before a
 * byte is handed on. A failure is a code, an id and counts in the log: never a line, never the compiler's own message.
 */
async function buildInkFile(row: ExportRow, script: GameScript, deps: ExportBuildDeps): Promise<Pick<Built, 'bytes' | 'inkBlanks' | 'warnings' | 'windowsReservedQuestIds' | 'windowsReservedNames'>> {
    // A rebuild's version was asked when it was recorded; asked again, so no path to the writer skips it.
    assertHasEncounters(script.game);
    let source: InkSource;
    try {
        source = writeInkSource(script);
    } catch (err) {
        if (!(err instanceof InkLineUnsafe)) throw err;
        logger.warn('export.ink_line_unsafe', { component: 'export-build', exportId: row.id, encounterId: err.encounterId, choice: err.choice });
        throw new BuildFailure('INK_LINE_UNSAFE');
    }
    const answer = await (deps.inkCheck ?? inkCheckInThread)(source, deps.signal);
    if (!answer.ok) {
        // The exporter is stopping, so the thread was ended: that says nothing of the script, and is no check that stopped at
        // a bound. INTERRUPTED, as every other kind ends then, never the reason that speaks of the script's length.
        if (deps.signal?.aborted === true) throw new BuildFailure('INTERRUPTED');
        logger.warn('export.ink_check_failed', { component: 'export-build', exportId: row.id, reason: answer.reason, encounterId: answer.knot, errors: answer.errors, refused: answer.refused });
        throw new BuildFailure(answer.reason);
    }
    // A quest whose file Windows keeps the name of is written all the same, and said (owner, 2026-12-30): a warning, never a failure.
    const reserved = source.windowsReservedQuestIds;
    return { bytes: inkZip(source), inkBlanks: source.blanks, warnings: reserved.length > 0 ? ['WINDOWS_RESERVED_NAME'] : [], windowsReservedQuestIds: reserved, windowsReservedNames: source.windowsReservedNames };
}

async function build(ctx: WorkspaceRequestContext, row: ExportRow, options: ExportOptions, version: RecordedVersion, deps: ExportBuildDeps, storage: StorageProvider): Promise<Built> {
    const plain = { pages: null, validation: null, validationSentences: null, storeReady: false, storeReadyReasons: [] as StoreReadyReason[], warnings: [] as ExportWarning[], uncoveredGlyphs: null };
    if (version.kind === 'GAME_SCRIPT') return { ...plain, ...(await buildInkFile(row, version.payload, deps)) };
    if (version.kind === 'BIBLE') {
        // Refused by its size as a named failure, never an internal error: the bundle past the import's bounds, the PDF
        // past what it lays out (a rebuild's recorded version was read under the bounds of its day, so both are asked
        // here again).
        try {
            // A version recorded before A-57 may hold the bio: stripped, so a rebuild of it never writes it again.
            if (row.kind === 'BIBLE_MARKDOWN') return { ...plain, bytes: await bibleBundleZipPaced(bundleWithoutAuthorBio(version.payload.bundle)) };
            const pdf = await renderBiblePdf(version.payload.bundle, { workspaceName: version.payload.workspaceName, byline: version.payload.byline, generatedAt: version.at.toISOString() });
            return { ...plain, bytes: new Uint8Array(pdf.buffer, pdf.byteOffset, pdf.byteLength) };
        } catch (err) {
            if (err instanceof BiblePdfTooLarge || isExportTooLarge(err)) throw new BuildFailure('BIBLE_TOO_LARGE');
            throw err;
        }
    }
    if (version.kind === 'GAME') {
        if (isShippedExportKind(row.kind) && isDesignDocumentKind(row.kind)) return { ...plain, bytes: await buildDesignDocumentFile(row.kind, version.payload, version.at) };
        return { ...plain, ...buildSpecFile(row, options, version.payload) };
    }
    const m = version.payload;
    if (row.kind === 'MANUSCRIPT_DOCX') return { ...plain, bytes: await manuscriptDocxSmf(m, { font: options.docxFont ?? 'TIMES_NEW_ROMAN', at: version.at }) };
    // #86: plain Markdown from the same recorded version, scene titles left out (the working labels are not printed).
    if (row.kind === 'MANUSCRIPT_MARKDOWN') return { ...plain, bytes: new TextEncoder().encode(manuscriptMarkdown(m, { sceneTitles: false, byline: m.byline })) };
    if (row.kind === 'PRINT_PDF') {
        const { html, fonts } = await printHtml(m, { trim: options.trim ?? '5.5x8.5', font: options.bookFont ?? 'EB_GARAMOND' });
        try {
            const pdf = await (deps.renderPdf ?? renderPrintPdf)(html);
            return { ...plain, bytes: pdf.bytes, pages: pdf.pages, ...fontWarnings(fonts) };
        } catch (err) {
            const stage = err instanceof RenderError ? err.stage : 'unknown';
            logger.warn('export.render_failed', { component: 'export-build', exportId: row.id, stage });
            throw new BuildFailure(err instanceof RenderError ? RENDER_FAILURES[err.stage] : 'RENDER_FAILED');
        }
    }
    // EPUB. A row whose cover was deleted (owner decision 2026-12-22: the request path writes such a rebuild FAILED, so
    // this is the backstop) never builds without it.
    if (row.coverGone) throw new BuildFailure('COVER_GONE');
    const cover = row.coverId ? await readCover(ctx, row.coverId, storage) : null;
    const { bytes, fonts } = await buildManuscriptEpub(m, { font: options.bookFont ?? 'EB_GARAMOND', at: version.at, identifier: epubIdentifier(version.id), cover: cover ?? null });
    // Too large to hand out is said before it is validated: the validator's copy goes in the exporter's sized /tmp
    // (deploy/docker-compose.prod.yml), and a file it would refuse anyway must not fail as out of space (issue #96).
    if (bytes.byteLength > EXPORT_MAX_BYTES) throw new BuildFailure('TOO_LARGE');
    const reasons: StoreReadyReason[] = [];
    let validation: Prisma.InputJsonValue | null = null;
    let sentences: string[] | null = null;
    try {
        const result = await (deps.epubcheck ?? runEpubcheck)(bytes);
        ({ validation, sentences } = validationOf(result));
        if (!result.passed) reasons.push('EPUBCHECK_FAILED');
    } catch (err) {
        // A validator stopped at a cap, or one that could not be sandboxed, fails the export by name (6.H-b): the file
        // is not handed out as if a validator had simply been absent.
        if (err instanceof SandboxLimitError) {
            logger.warn('export.epubcheck_limit', { component: 'export-build', exportId: row.id, limit: err.limit });
            throw new BuildFailure(VALIDATOR_FAILURES[err.limit]);
        }
        if (err instanceof SandboxUnavailableError) {
            logger.warn('export.sandbox_unavailable', { component: 'export-build', exportId: row.id, why: err.why });
            throw new BuildFailure('SANDBOX_UNAVAILABLE');
        }
        if (!(err instanceof EpubcheckUnavailableError)) throw err;
        logger.warn('export.epubcheck_unavailable', { component: 'export-build', exportId: row.id, why: err.why });
        reasons.push('NOT_VALIDATED');
    }
    if (!cover) reasons.push('NO_COVER');
    else if (storesBelowMinimum(cover.width, cover.height).length > 0) reasons.push('COVER_BELOW_STORE_MINIMUM');
    return { bytes, pages: null, validation, validationSentences: sentences, storeReady: reasons.length === 0, storeReadyReasons: reasons, ...fontWarnings(fonts) };
}

// ─── The job ────────────────────────────────────────────────────────

async function fail(ctx: WorkspaceScope, row: ExportRow, reason: ExportFailureReason, startedMs: number | null, now: Date): Promise<ExportBuildOutcome> {
    await runInWorkspaceContext(ctx, async (db) => {
        if (await ExportFileRepository.markFailed(db, ctx.workspaceId, row.id, reason, now, startedMs === null ? null : Math.round(performance.now() - startedMs))) {
            await logEvent(ctx, { action: 'EXPORT_FAILED', entityType: 'Export', entityId: row.id, details: { bookId: row.bookId, kind: row.kind, reason } }, { db, actorType: 'SYSTEM' });
        }
    });
    return { ran: true, status: 'FAILED', failureReason: reason };
}

export async function executeExportBuild(payload: { workspaceId: string; exportId: string }, deps: ExportBuildDeps = {}): Promise<ExportBuildOutcome> {
    const now = deps.now ?? (() => new Date());
    const scope = jobScope(payload.workspaceId);
    const storage = deps.storage ?? getStorageProvider();

    // 1. The row, the requester's current standing, the claim.
    const claimed = await runInWorkspaceContext(scope, async (db) => {
        const row = await ExportFileRepository.findWithKey(db, payload.workspaceId, payload.exportId);
        if (!row || row.status !== 'QUEUED') return null;
        const slug = await WorkspaceRepository.findSlug(db, payload.workspaceId);
        const book = await BookRepository.find(db, payload.workspaceId, row.bookId);
        const membership = row.requestedById ? await MembershipRepository.findForUser(db, payload.workspaceId, row.requestedById) : null;
        const ctx: WorkspaceRequestContext | null =
            slug && membership && row.requestedById
                ? memberContext({ requestId: scope.requestId, userId: row.requestedById, workspaceId: payload.workspaceId, workspaceSlug: slug }, membership)
                : null;
        // A collaborator whose workspace no longer includes collaborators, or whose grants no longer include this book,
        // no longer acts (REQUESTER_NOT_PERMITTED, recorded under the job's scope: the requester's would not see the row).
        if (ctx && (!scopeReachesBook(ctx.bookScope, row.bookId) || !(await memberMayStillAct(db, ctx)))) return { row, ctx: null, book };
        return { row, ctx, book };
    });
    if (!claimed) return { ran: false, status: null };
    const { row: stored, book } = claimed;
    // The requester's own context when it still has one (the refusal is attributed to them, under their own book
    // scope); the job's, naming no person, when it has none. Never the job's every-book scope with a person in it.
    const actor: WorkspaceScope = claimed.ctx ?? scope;
    if (effectiveExportState(stored, now().getTime()).status === 'FAILED') return fail(actor, stored, 'INTERRUPTED', null, now());
    if (!book) return fail(actor, stored, 'BOOK_GONE', null, now());
    // 12.2: a kind a later release queued. This exporter cannot build it, and says so rather than leaving it to go stale.
    if (!isShippedExportKind(stored.kind)) return fail(actor, stored, 'KIND_NOT_KNOWN', null, now());
    const row: KnownRow = { ...stored, kind: stored.kind };
    const ctx = claimed.ctx;
    if (!ctx || !ctx.permissions.books.export) return fail(actor, row, 'REQUESTER_NOT_PERMITTED', null, now());
    const won = await runInWorkspaceContext(ctx, (db) => ExportFileRepository.claim(db, ctx.workspaceId, row.id, now()));
    if (!won) return { ran: false, status: null };
    const startedMs = performance.now();
    const aborted = () => deps.signal?.aborted === true;
    let objectKey: string | null = null;

    try {
        const options = storedOptions(row.kind, row.options);
        // 2. The recorded version.
        const version = row.rebuildOfId !== null || row.snapshotId !== null ? await readRecordedVersion(ctx, row) : await recordVersion(ctx, row, book);
        if (aborted()) throw new BuildFailure('INTERRUPTED');

        // 3. The file.
        const built = await build(ctx, row, options, version, deps, storage);
        if (aborted()) throw new BuildFailure('INTERRUPTED');
        if (built.bytes.byteLength > EXPORT_MAX_BYTES) throw new BuildFailure('TOO_LARGE');

        // 4. The virus scan, over the bytes the author will download.
        const buffer = Buffer.from(built.bytes.buffer, built.bytes.byteOffset, built.bytes.byteLength);
        const scan = await (deps.scan ?? scanBuffer)(buffer);
        if (scan.status === 'INFECTED') {
            logger.warn('export.scan_infected', { component: 'export-build', exportId: row.id, threat: scan.threat ?? 'unknown' });
            throw new BuildFailure('SCAN_INFECTED');
        }
        if (scan.status !== 'CLEAN' && scanMode() === 'strict') throw new BuildFailure('SCAN_UNAVAILABLE');
        const scanStatus = scan.status === 'CLEAN' ? 'CLEAN' : 'SKIPPED';

        // 5. Stored, sealed; READY in one transaction with the retention and the audit row.
        const fileKey = newFileKey();
        objectKey = exportObjectKey(ctx.workspaceId, row.bookId, row.id);
        await storage.write(objectKey, sealFile(built.bytes, fileKey));
        const finishedAt = now();
        const expiresAt = new Date(finishedAt.getTime() + EXPORT_RETENTION_DAYS * 86_400_000);
        const slug = slugify(titleOf(version));
        const ready = await runInWorkspaceContext(ctx, async (db) => {
            // One READY step of a kind for the book at a time: the newer of two is then always the one kept.
            await ExportFileRepository.lockKind(db, row.bookId, row.kind);
            const ok = await ExportFileRepository.markReady(db, ctx.workspaceId, row.id, {
                objectKey: objectKey!,
                fileName: exportFileName(slug, row.kind, built.specSha256),
                contentType: EXPORT_CONTENT_TYPE[row.kind],
                sizeBytes: built.bytes.byteLength,
                sha256: createHash('sha256').update(buffer).digest('hex'),
                scanStatus,
                fileKey,
                validation: built.validation,
                validationMessages: built.validationSentences ? sanitiseValidationMessages(built.validationSentences) : null,
                storeReady: built.storeReady,
                storeReadyReasons: built.storeReadyReasons,
                pages: built.pages,
                warnings: built.warnings,
                uncoveredGlyphs: built.uncoveredGlyphs,
                inkBlanks: built.inkBlanks ?? null,
                windowsReservedQuestIds: built.windowsReservedQuestIds ?? [],
                windowsReservedNames: built.windowsReservedNames ?? [],
                durationMs: Math.round(performance.now() - startedMs),
                finishedAt,
                expiresAt,
            });
            if (!ok) {
                // Still RUNNING, so its recorded version was purged under it: ended VERSION_GONE, its file deleted below.
                if (!(await ExportFileRepository.markFailed(db, ctx.workspaceId, row.id, 'VERSION_GONE', finishedAt, Math.round(performance.now() - startedMs)))) return 'LOST' as const;
                await logEvent(ctx, { action: 'EXPORT_FAILED', entityType: 'Export', entityId: row.id, details: { bookId: row.bookId, kind: row.kind, reason: 'VERSION_GONE' } }, { db, actorType: 'SYSTEM' });
                return 'VERSION_GONE' as const;
            }
            const older = await ExportFileRepository.expireOlderOfKind(db, ctx.workspaceId, row.bookId, row.kind, { id: row.id, fromMilestone: row.fromMilestone, snapshotId: version.id }, finishedAt);
            await logEvent(
                ctx,
                {
                    action: 'EXPORT_READY',
                    entityType: 'Export',
                    entityId: row.id,
                    details: { bookId: row.bookId, kind: row.kind, snapshotId: version.id, sizeBytes: built.bytes.byteLength, pages: built.pages, storeReady: built.storeReady, storeReadyReasons: built.storeReadyReasons, warnings: built.warnings, uncoveredGlyphs: built.uncoveredGlyphs, olderDue: older },
                },
                { db, actorType: 'SYSTEM' },
            );
            return 'READY' as const;
        });
        if (ready !== 'READY') {
            await storage.delete(objectKey).catch(() => undefined);
            return ready === 'VERSION_GONE' ? { ran: true, status: 'FAILED', failureReason: 'VERSION_GONE' } : { ran: true, status: null };
        }
        logger.info('export.ready', { component: 'export-build', exportId: row.id, kind: row.kind, sizeBytes: built.bytes.byteLength, durationMs: Math.round(performance.now() - startedMs) });
        return { ran: true, status: 'READY' };
    } catch (err) {
        if (objectKey) await storage.delete(objectKey).catch(() => undefined);
        const reason: ExportFailureReason = err instanceof BuildFailure ? err.reason : aborted() ? 'INTERRUPTED' : 'INTERNAL_ERROR';
        if (reason === 'INTERNAL_ERROR') logger.error('export.build_failed', { component: 'export-build', exportId: row.id, kind: row.kind, error: err instanceof Error ? err.name : 'unknown' });
        return fail(ctx, row, reason, startedMs, now());
    }
}
