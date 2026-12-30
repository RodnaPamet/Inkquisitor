/**
 * A GAME'S MILESTONES (12.9, D74, D77): "the design as it stood".
 *
 *   listGameMilestones    `bible.view`. Newest first, bounded.
 *   markGameMilestone     `bible.edit`, behind the writability seam. THE WHOLE BIBLE IS RECORDED IN THE REQUEST: the game
 *                         is read at one moment (`readGameSnapshot`, in a RepeatableRead transaction of its own), then, in
 *                         a second transaction, the version is stored under its content lock (the exporter's own rule:
 *                         found by its content, else made) and the milestone names it. An empty game is refused
 *                         `EMPTY_GAME` (rule 6). It locks nothing: work goes on.
 *   deleteGameMilestone   `books.delete` (the OWNER). The version it recorded is then the retention's, as any other.
 *                         Allowed on a game read-only past the plan's book limit, to make room, as a read-only book's
 *                         parts may be deleted (owner, 2026-12-30); never on the sample book.
 *   getMilestoneChanges   `bible.view`. The game's spec then against its spec now, row by row, the version left out
 *                         (`milestoneChanges`): an edit of a design note alone is no change.
 *
 * A milestone's version is KEPT while the milestone stands: the export retention leaves it, and the foreign key refuses any
 * other deletion. A spec request may name the milestone (`requestExport`), and is then built from that version.
 *
 * `specSha256` is the SHA-256 of the spec's JSON in English with no design notes (`MILESTONE_SPEC`): what a spec asked from
 * the milestone with those options is named by. The JSON says its format version, so the hash is that version's: the row
 * keeps the version beside it (`specFormatVersion`), and a milestone marked under another format (the draft, before 12.9
 * froze version 1) shows no spec name, since the file made of it now is named otherwise. Its version, and "what changed
 * since", are untouched: both are read from the recorded game. A game holding a condition that names a deleted entry may still be marked;
 * a spec of that milestone is then refused by the exporter by name, as one of the game would be.
 *
 * LOCKS: the writability seam first (a deletion: the sample question, then the game), then `game-milestones:<bookId>`, then the version's content lock; audit last. No
 * model is called, and no title reaches a log, an audit row or a job.
 *
 * A WHOLE GAME IN THE WEB PROCESS (audit A-58, A-115, kept for a game): marking a milestone and "what changed since" each
 * hold the whole bible decrypted, then its serialised form and the spec built of it, as a bible download does. So each
 * takes one of the process's `export` stream slots first, before any query, and a LARGE game (its stored bytes past
 * `BIBLE_BUILD_UNGATED_MAX_STORED_BYTES`, its links past `BIBLE_BUILD_UNGATED_MAX_RELATIONS`, or the recorded version
 * past `RECORDED_UNGATED_MAX_BYTES`; all three measured before anything is decrypted) also the process's ONE bible build
 * (`src/lib/bible/build-gate.ts`). Either taken is 429 `STREAM_CAPACITY` with `Retry-After`: nothing was read and
 * nothing written, and the author's next click is the retry. The reads of `readGameSnapshot` are its own, untouched.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { ExportSnapshotRepository } from '@/app-layer/repositories/export-file.repository';
import { GameMilestoneRepository, type GameMilestoneRow } from '@/app-layer/repositories/game-readiness.repository';
import { MilestoneInput } from '@/app-layer/schemas/milestones';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';

import { BibleElementRepository, BibleRelationRepository } from '@/app-layer/repositories/bible.repository';
import { BIBLE_BUILD_UNGATED_MAX_RELATIONS, BIBLE_BUILD_UNGATED_MAX_STORED_BYTES } from '@/app-layer/schemas/bible-transfer';
import { tryTakeBibleBuild, type BibleBuildLease } from '@/lib/bible/build-gate';
import { ConflictError, NotFoundError, RateLimitedError, ValidationError } from '@/lib/errors/types';
import { acquireStreamSlot, STREAM_RETRY_AFTER_SECONDS } from '@/lib/http/stream-capacity';
import { isGameKind } from '@/lib/bible/kinds';
import { parseGamePayload, serialiseGamePayload, snapshotContentHash } from '@/lib/export/snapshot';
import { SPEC_NAME_HEX } from '@/lib/export/options';
import type { GameSnapshot } from '@/lib/game/snapshot';
import { buildGameSpec, serialiseGameSpec, specSha256, type GameSpecOptions } from '@/lib/game/spec/build';
import { GAME_SPEC_FORMAT_VERSION } from '@/lib/game/spec/schema';
import { milestoneChanges } from '@/lib/game/readiness/milestone-changes';
import { sanitiseMilestoneTitle } from '@/lib/game/readiness/storage';
import { isGameStage, MILESTONES_PER_GAME_MAX, type GameMilestoneView, type MilestoneChangesView } from '@/lib/game/readiness/vocabulary';
import { requireGame } from './bible-common';
import { assertNotSampleBook, requireWritableGame } from './book-writability';
import { isExportTooLarge } from './bible-export';
import { readGameSnapshot } from './game-snapshot';

/** A game at the bounds is some forty thousand rows, each field opened (the exporter's own allowance). */
const READ_TX_TIMEOUT_MS = 60_000;

/** The spec a milestone is named by, and the one "what changed since" compares: English, the data alone. */
export const MILESTONE_SPEC: GameSpecOptions = { language: 'en', detail: 'DATA_ONLY' };

function view(row: GameMilestoneRow): GameMilestoneView {
    return {
        id: row.id,
        stage: isGameStage(row.stage) ? row.stage : 'CONCEPT',
        title: row.title,
        specName: row.specFormatVersion === GAME_SPEC_FORMAT_VERSION ? row.specSha256.slice(0, SPEC_NAME_HEX) : null,
        createdAt: row.createdAt.toISOString(),
        createdBy: row.createdBy?.name ?? null,
    };
}

/**
 * The stored bytes of a recorded version read WITHOUT the process's one bible build: 1 MiB, the measure a stored bundle
 * is re-zipped under (`BUNDLE_STRIP_UNGATED_MAX_INFLATED_BYTES`). A version is its game serialised and sealed, so a game
 * within the ungated bounds records well under it.
 */
export const RECORDED_UNGATED_MAX_BYTES = 1024 * 1024;

/** A read begun without the bible build that found the game, or the recorded version, large. Never answered to a request. */
class NeedsBibleBuild extends Error {
    constructor() {
        super('This game is read under the process’s bible build.');
        this.name = 'NeedsBibleBuild';
    }
}

function busy(bound: string): RateLimitedError {
    return new RateLimitedError('Too much is being read at once.', { reason: 'STREAM_CAPACITY', bound, retryAfterSeconds: STREAM_RETRY_AFTER_SECONDS });
}

/**
 * Work that holds a whole game in this process: under one export slot for all of it and, when its read finds the game
 * large (`NeedsBibleBuild`, before anything is decrypted), begun again under the bible build, or refused while that is
 * taken. `asDownload` (`bible-export.ts`) is the same rule for a bible's download.
 */
async function holdingAGame<T>(ctx: WorkspaceRequestContext, work: (ungated: boolean) => Promise<T>): Promise<T> {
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

/** The game at one moment: a save made while it is read is wholly in it or wholly out. */
async function readGameNow(ctx: WorkspaceRequestContext, bookId: string, ungated: boolean): Promise<GameSnapshot> {
    try {
        return await runInWorkspaceContext(
            ctx,
            async (db) => {
                const book = await requireGame(db, ctx, bookId);
                if (ungated) {
                    // Measured before a value is decrypted, as a bible's download measures itself.
                    if ((await BibleElementRepository.storedBytesOfBook(db, ctx.workspaceId, bookId)) > BIBLE_BUILD_UNGATED_MAX_STORED_BYTES) throw new NeedsBibleBuild();
                    if ((await BibleRelationRepository.countForBook(db, ctx.workspaceId, bookId, BIBLE_BUILD_UNGATED_MAX_RELATIONS)) > BIBLE_BUILD_UNGATED_MAX_RELATIONS) throw new NeedsBibleBuild();
                }
                return readGameSnapshot(db, ctx, { id: book.id, title: book.title });
            },
            { timeout: READ_TX_TIMEOUT_MS, isolationLevel: 'RepeatableRead' },
        );
    } catch (err) {
        if (isExportTooLarge(err)) throw new ConflictError('This game is too large to record in one piece.', { reason: 'GAME_TOO_LARGE' });
        throw err;
    }
}

/** A game's milestones, newest first, for a caller that has asked for the game and may read it (the Exports page's "from"). */
export async function milestoneViews(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string): Promise<GameMilestoneView[]> {
    return (await GameMilestoneRepository.list(db, ctx.workspaceId, bookId, MILESTONES_PER_GAME_MAX)).map(view);
}

export async function listGameMilestones(ctx: WorkspaceRequestContext, bookId: string): Promise<{ milestones: GameMilestoneView[]; max: number }> {
    await assertPermission(ctx, 'bible.view');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireGame(db, ctx, bookId);
        return { milestones: await milestoneViews(db, ctx, bookId), max: MILESTONES_PER_GAME_MAX };
    });
}

export async function markGameMilestone(ctx: WorkspaceRequestContext, bookId: string, input: unknown): Promise<GameMilestoneView> {
    await assertPermission(ctx, 'bible.edit');
    const parsed = MilestoneInput.safeParse(input);
    if (!parsed.success) throw new ValidationError('That milestone is not valid.', { reason: 'MILESTONE_INVALID' });
    const title = sanitiseMilestoneTitle(parsed.data.title);
    if (title === null) throw new ValidationError('Give the milestone a title of at most 120 characters.', { reason: 'TITLE_INVALID' });

    // Under one of the process's export slots (and, for a large game, its one bible build) from the first read to the commit.
    return holdingAGame(ctx, async (ungated) => {
        // 1. The whole game, at one moment, with no lock held: nothing is written yet.
        const game = await readGameNow(ctx, bookId, ungated);
        if (!game.entries.some((e) => isGameKind(e.kind))) throw new ConflictError('The game has no entries of its own to record yet.', { reason: 'EMPTY_GAME' });
        const serialised = serialiseGamePayload(game);
        // Through the parser, as the exporter reads a recorded version: the same shape gives the same spec.
        const sha = specSha256(serialiseGameSpec(buildGameSpec(parseGamePayload(serialised), MILESTONE_SPEC)));
        const contentHash = snapshotContentHash(ctx.workspaceId, 'GAME', serialised);

        // 2. The version and the milestone that names it, in one transaction.
        return runInWorkspaceContext(
            ctx,
            async (db) => {
                await requireWritableGame(db, ctx, bookId);
                await GameMilestoneRepository.lock(db, bookId);
                if ((await GameMilestoneRepository.count(db, ctx.workspaceId, bookId)) >= MILESTONES_PER_GAME_MAX) {
                    throw new ConflictError('This game holds as many milestones as it may.', { reason: 'MILESTONES_FULL', max: MILESTONES_PER_GAME_MAX });
                }
                await ExportSnapshotRepository.lockContent(db, bookId, 'GAME', contentHash);
                const found = await ExportSnapshotRepository.findByHash(db, ctx.workspaceId, bookId, 'GAME', contentHash);
                const snap = found ?? (await ExportSnapshotRepository.create(db, ctx.workspaceId, { bookId, kind: 'GAME', contentHash, payload: serialised, sceneIds: [], units: game.entries.length }));
                if (found) await ExportSnapshotRepository.markUsed(db, ctx.workspaceId, snap.id);
                const row = await GameMilestoneRepository.create(db, ctx.workspaceId, { bookId, stage: parsed.data.stage, title, snapshotId: snap.id, specSha256: sha, specFormatVersion: GAME_SPEC_FORMAT_VERSION, createdById: ctx.userId });
                await logEvent(ctx, { action: 'GAME_MILESTONE_MARKED', entityType: 'GameMilestone', entityId: row.id, details: { bookId, stage: row.stage, snapshotId: snap.id, entries: game.entries.length, links: game.links.length } }, { db });
                return view(row);
            },
            { timeout: READ_TX_TIMEOUT_MS },
        );
    });
}

export async function deleteGameMilestone(ctx: WorkspaceRequestContext, bookId: string, milestoneId: string): Promise<void> {
    await assertPermission(ctx, 'books.delete');
    await runInWorkspaceContext(ctx, async (db) => {
        // A game read-only past the plan's book limit may lose a milestone to make room, as a read-only book may lose a
        // part (owner, 2026-12-30): no plan refusal here; marking one still asks the seam. The sample book is read-only
        // throughout (D44), so it is asked first, as every part deletion asks it.
        await assertNotSampleBook(db, ctx, bookId);
        await requireGame(db, ctx, bookId);
        await GameMilestoneRepository.lock(db, bookId);
        const row = await GameMilestoneRepository.find(db, ctx.workspaceId, bookId, milestoneId);
        if (!row || !(await GameMilestoneRepository.delete(db, ctx.workspaceId, bookId, milestoneId))) throw new NotFoundError('Milestone not found.');
        await logEvent(ctx, { action: 'GAME_MILESTONE_DELETED', entityType: 'GameMilestone', entityId: row.id, details: { bookId, stage: row.stage, snapshotId: row.snapshotId } }, { db });
    });
}

export async function getMilestoneChanges(ctx: WorkspaceRequestContext, bookId: string, milestoneId: string): Promise<MilestoneChangesView> {
    await assertPermission(ctx, 'bible.view');
    return holdingAGame(ctx, async (ungated) => {
        const then = await runInWorkspaceContext(
            ctx,
            async (db) => {
                await requireGame(db, ctx, bookId);
                const row = await GameMilestoneRepository.find(db, ctx.workspaceId, bookId, milestoneId);
                if (!row) throw new NotFoundError('Milestone not found.');
                // Measured before the version is opened.
                if (ungated && ((await GameMilestoneRepository.recordedBytes(db, ctx.workspaceId, bookId, milestoneId)) ?? 0) > RECORDED_UNGATED_MAX_BYTES) throw new NeedsBibleBuild();
                const snap = await ExportSnapshotRepository.findWithPayload(db, ctx.workspaceId, row.snapshotId);
                if (!snap || snap.kind !== 'GAME') throw new NotFoundError('Milestone not found.');
                return parseGamePayload(snap.payload);
            },
            { timeout: READ_TX_TIMEOUT_MS },
        );
        const now = await readGameNow(ctx, bookId, ungated);
        // Through the parser too, so both sides are read the same way.
        return milestoneChanges(milestoneId, buildGameSpec(then, MILESTONE_SPEC), buildGameSpec(parseGamePayload(serialiseGamePayload(now)), MILESTONE_SPEC));
    });
}

/**
 * The version a spec asked "from a milestone" is built from (called by `requestExport`, in its transaction): the
 * milestone's, used again (its year renewed under its content lock). A milestone that is not this game's is a 404.
 */
export async function milestoneSnapshotForExport(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, milestoneId: string): Promise<string> {
    const row = await GameMilestoneRepository.find(db, ctx.workspaceId, bookId, milestoneId);
    const snap = row ? await ExportSnapshotRepository.findMeta(db, ctx.workspaceId, row.snapshotId) : null;
    if (!row || !snap) throw new NotFoundError('Milestone not found.');
    await ExportSnapshotRepository.lockContent(db, bookId, snap.kind, snap.contentHash);
    await ExportSnapshotRepository.markUsed(db, ctx.workspaceId, snap.id);
    return snap.id;
}
