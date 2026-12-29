/**
 * A CHECKPOINT AND A ROLLBACK, FROM THE TOOL HOST'S SIDE (Phase 13.3, D78): every step of them that touches the database,
 * one transaction a step. The files are moved between these steps (`src/app-layer/tool-host/checkpoints.ts` and
 * `rollback.ts`), and no transaction is open meanwhile. No route, and no other worker, reaches this module.
 *
 * THE DISK IS RIGHT. `checkpoint.json` beside a copy says how far it got; a row says what the page needs and is brought
 * up to it (`bringUpToDisk`). A row is written BEFORE the first byte is copied or moved, so that whatever is cut off has
 * a row that says so, and the next start knows which projects to look at.
 *
 * A COPY THAT IS NOT WHERE IT WAS keeps its row as it is: a disk that is not connected looks the same as a folder that
 * was deleted. Going back to it is refused when it is tried.
 *
 * Audit rows are ids, codes and counts, written last, as SYSTEM. Paths are in the encrypted columns alone.
 */
import { EngineReceiptRepository, GameProjectLinkRepository, ProjectCheckpointRepository, AgentRunRepository, ToolLocks, type CheckpointFacts, type GameProjectLinkRow, type ProjectCheckpointRow } from '@/app-layer/repositories/tools.repository';
import { WorkspaceRepository } from '@/app-layer/repositories/workspace.repository';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import type { CheckpointInfo } from '@/lib/tools/checkpoint/store';
import type { CheckpointPlace } from '@/lib/tools/checkpoint-slot';
import { countOf, refusedBy, rollbackNoteIn, type BatchSeen, type CheckpointRefused, type RollbackDid, type RollbackNote, type RollbackShown } from '@/lib/tools/checkpoint-view';
import { APPROVAL_LIFETIME_MS, type CheckpointKind } from '@/lib/tools/run-vocabulary';
import { enginePathForStorage, toolJsonForStorage, toolPathForStorage } from '@/lib/tools/storage';
import { rollbackNoteText, rollbackRefused, writeTrail, type Trail } from './agent-run-common';
import { inHostScope, linkToLookAt, standingOf, type LinkToLookAt, type StepClock } from './tool-call-steps';

const clockOf = async (db: PrismaTx, clock: StepClock): Promise<Date> => clock.now?.() ?? ToolLocks.now(db);

/** The copies of one project a step looks at: far more than are ever kept (Q25). */
const COPIES_READ_MAX = 1_000;

const factsOf = (i: CheckpointInfo): CheckpointFacts | null =>
    (i.state === 'READY' || i.state === 'ROLLED_BACK') && i.beforeSha256 && i.verifiedAt
        ? { state: i.state, manifestSha256: i.beforeSha256, vcsBase: i.kept?.commit ?? null, files: i.files, bytes: BigInt(i.bytes), verifiedAt: new Date(i.verifiedAt), rolledBackAt: i.rolledBackAt ? new Date(i.rolledBackAt) : null }
        : null;
const codeOf = (why: string | null): string => (why && /^[A-Z][A-Z0-9_]{1,63}$/.test(why) ? why : 'CUT_OFF');

// ─── A copy ────────────────────────────────────────────────────────

/** Before the first byte: which copy, of what, and where. */
export async function noteCheckpointBegun(at: CheckpointPlace, copy: { id: string; runId: string; kind: CheckpointKind; /** What the project is under, by its marks. */ vcs: string | null }): Promise<void> {
    await inHostScope(at.workspaceId, async (db) => {
        await ToolLocks.project(db, at.projectLinkId);
        await ProjectCheckpointRepository.create(db, at.workspaceId, {
            id: copy.id,
            bookId: at.bookId,
            projectLinkId: at.projectLinkId,
            runId: copy.runId,
            kind: copy.kind,
            storeRoot: at.checkpointRoot === null ? null : toolPathForStorage(at.checkpointRoot),
            vcsKind: copy.vcs ?? 'NONE',
            createdAt: await ToolLocks.now(db),
        });
    });
}

/** It is whole, or there is none. False: the row does not stand any more, so the copy may not be used. */
export async function noteCheckpointEnded(workspaceId: string, id: string, end: { info: CheckpointInfo } | { why: string }): Promise<boolean> {
    return inHostScope(workspaceId, async (db, scope) => {
        const row = await ProjectCheckpointRepository.find(db, workspaceId, id);
        if (!row) return false;
        const facts = 'info' in end ? factsOf(end.info) : null;
        const why = 'why' in end ? codeOf(end.why) : codeOf(end.info.why ?? 'NOT_READY');
        const done = facts ? await ProjectCheckpointRepository.mirror(db, workspaceId, id, facts) : await ProjectCheckpointRepository.giveUp(db, workspaceId, id, why);
        if (!done) return false;
        const of = { bookId: row.bookId, runId: row.runId, kind: row.kind };
        await writeTrail(db, scope, [facts ? { action: 'PROJECT_CHECKPOINT_TAKEN', entityType: 'ProjectCheckpoint', entityId: id, details: { ...of, files: facts.files, bytes: Number(facts.bytes) } } : { action: 'PROJECT_CHECKPOINT_NOT_TAKEN', entityType: 'ProjectCheckpoint', entityId: id, details: { ...of, why } }], 'SYSTEM');
        return facts !== null;
    });
}

export async function noteBatchSeen(workspaceId: string, id: string, seen: BatchSeen): Promise<void> {
    const manifest = toolJsonForStorage(seen);
    await inHostScope(workspaceId, (db) => ProjectCheckpointRepository.seen(db, workspaceId, id, manifest));
}

// ─── The rows, brought up to the disk ──────────────────────────────

/** What a rollback that was cut off came to, by the checkpoint it went back to. */
export type EndedRollbacks = ReadonlyMap<string, { unfinished: readonly string[] | null }>;

/**
 * One project's rows and one folder of its copies. Every copy there is says what it is; one that is not there was cut off
 * before it began, if its row still says WRITING. A rollback whose row says RUNNING or UNFINISHED is settled by the copy
 * that was made for it: once that one knows how it left the project, the rollback was made.
 *
 * NULL, or a folder without the very copy such a rollback goes back to: these are not the copies. A disk that is not
 * connected leaves an empty folder where it was. Nothing is settled by that: files may be half way, and what was taken
 * out of the project is over there. The row says that the copies are missing and stays open. False: it is still open.
 */
export async function bringUpToDisk(at: CheckpointPlace, infos: readonly CheckpointInfo[] | null, ended: EndedRollbacks = new Map(), clock: StepClock = {}): Promise<boolean> {
    const { workspaceId } = at;
    const byId = new Map((infos ?? []).map((i) => [i.id, i]));
    return inHostScope(workspaceId, async (db, scope) => {
        await ToolLocks.project(db, at.projectLinkId);
        const now = await clockOf(db, clock);
        const trail: Trail = [];
        const rows = (await ProjectCheckpointRepository.listStanding(db, workspaceId, at.projectLinkId, COPIES_READ_MAX)).filter((r) => r.storeRoot === at.checkpointRoot);
        const cutOff = rows.filter((r) => r.rollbackState === 'RUNNING' || r.rollbackState === 'UNFINISHED');
        const lost = cutOff.filter((r) => !byId.has(r.id));
        for (const row of lost) await ProjectCheckpointRepository.rollback(db, workspaceId, row.id, { from: ['RUNNING', 'UNFINISHED'], to: 'UNFINISHED', rollback: rollbackNoteText({ ...rollbackNoteIn(row.rollback), refused: refusedBy('ROLLBACK_REFUSED', 'STORE_MISSING') }), at: now });
        if (infos === null || lost.length > 0) return lost.length === 0;
        // Rollbacks first: a row that is then given up or pruned holds none.
        for (const row of cutOff) {
            const note = rollbackNoteIn(row.rollback);
            const undo = note.undoId ? byId.get(note.undoId) : undefined;
            const files = ended.get(row.id)?.unfinished;
            if (files) await ProjectCheckpointRepository.rollback(db, workspaceId, row.id, { from: ['RUNNING', 'UNFINISHED'], to: 'UNFINISHED', rollback: rollbackNoteText({ ...note, refused: refusedBy('ROLLBACK_REFUSED', 'UNFINISHED', files) }), at: now });
            else if (undo?.afterSha256) await rollbackDone(db, workspaceId, row, note, { ...NOTHING_KNOWN, ...(note.shown?.lost ? { lost: note.shown.lost } : {}) }, now, trail);
            else await rollbackRefused(db, workspaceId, row, note, refusedBy('ROLLBACK_REFUSED', 'CUT_OFF'), now, trail);
        }
        for (const row of rows) {
            const info = byId.get(row.id);
            const facts = info ? factsOf(info) : null;
            if (facts) {
                if (row.state !== facts.state || row.bytes !== facts.bytes || row.vcsBase !== facts.vcsBase) await ProjectCheckpointRepository.mirror(db, workspaceId, row.id, facts);
            } else if (info?.state === 'PRUNED') await ProjectCheckpointRepository.pruned(db, workspaceId, [row.id]);
            else if (info?.state === 'INCOMPLETE' || (!info && row.state === 'WRITING')) await ProjectCheckpointRepository.giveUp(db, workspaceId, row.id, codeOf(info?.why ?? null));
        }
        await writeTrail(db, scope, trail, 'SYSTEM');
        return true;
    });
}
const NOTHING_KNOWN: RollbackDid = { restored: 0, takenAway: { names: [], more: 0 }, keptMine: { names: [], more: 0 }, shared: { names: [], more: 0 }, differs: { names: [], more: 0 }, quarantine: null, editorAsked: false, reloadFailed: null, cutOff: true };

/** The folders one project's copies are in: the one it has now, and any an earlier choice left copies in. */
export async function placesOfCopies(at: CheckpointPlace): Promise<CheckpointPlace[]> {
    return inHostScope(at.workspaceId, async (db) => {
        const rows = await ProjectCheckpointRepository.listStanding(db, at.workspaceId, at.projectLinkId, COPIES_READ_MAX);
        return [...new Set(rows.map((r) => r.storeRoot))].map((checkpointRoot) => ({ ...at, checkpointRoot }));
    });
}

/** Each live folder of a workspace, oldest first. */
export const liveLinksOf = (workspaceId: string): Promise<GameProjectLinkRow[]> => inHostScope(workspaceId, (db) => GameProjectLinkRepository.listLiveInWorkspace(db, workspaceId, LET_GO_READ_MAX));
const LET_GO_READ_MAX = 500;
/**
 * Links that were let go with a rollback of theirs cut off, for a link that nothing was changed under yet: one of them may
 * be of the same folder, which the disk says. Once something was, ending an old rollback would undo what came after it.
 */
export const letGoMidway = (at: CheckpointPlace): Promise<GameProjectLinkRow[]> =>
    inHostScope(at.workspaceId, async (db) =>
        (await ProjectCheckpointRepository.anyOf(db, at.workspaceId, at.projectLinkId)) ? [] : GameProjectLinkRepository.letGoMidway(db, at.workspaceId, LET_GO_READ_MAX),
    );

export async function notePruned(at: CheckpointPlace, ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    await inHostScope(at.workspaceId, async (db, scope) => {
        const count = await ProjectCheckpointRepository.pruned(db, at.workspaceId, ids);
        if (count > 0) await writeTrail(db, scope, [{ action: 'PROJECT_CHECKPOINTS_PRUNED', entityType: 'GameProjectLink', entityId: at.projectLinkId, details: { bookId: at.bookId, count } }], 'SYSTEM');
    });
}

// ─── A rollback ────────────────────────────────────────────────────

async function rollbackDone(db: PrismaTx, workspaceId: string, row: ProjectCheckpointRow, note: RollbackNote, did: RollbackDid, at: Date, trail: Trail): Promise<void> {
    if (!(await ProjectCheckpointRepository.rollback(db, workspaceId, row.id, { from: ['RUNNING', 'UNFINISHED'], to: 'DONE', rollback: rollbackNoteText({ undoId: note.undoId, did }), at }))) return;
    // Taking a rollback back puts files in again, and no receipt: what they say is read off the engine by the next run.
    const receipts = row.kind === 'BATCH' ? await EngineReceiptRepository.rolledBack(db, workspaceId, row.id, at) : 0;
    trail.push({ action: 'PROJECT_ROLLED_BACK', entityType: 'ProjectCheckpoint', entityId: row.id, details: { bookId: row.bookId, runId: row.runId, kind: row.kind, restored: did.restored, takenAway: countOf(did.takenAway), receipts, cutOff: did.cutOff } });
}

/** The project of a rollback the host has a job for, so that the host can look at the folder first. Null: nothing is asked for. */
export async function projectOfCheckpoint(of: { workspaceId: string; checkpointId: string }): Promise<{ at: LinkToLookAt | null } | null> {
    return inHostScope(of.workspaceId, async (db) => {
        if (!(await WorkspaceRepository.isLive(db, of.workspaceId))) return null;
        const row = await ProjectCheckpointRepository.find(db, of.workspaceId, of.checkpointId);
        if (!row || (row.rollbackState !== 'ASKED' && row.rollbackState !== 'APPROVED')) return null;
        return { at: await linkToLookAt(db, of.workspaceId, row.projectLinkId) };
    });
}

export type RollbackErrand = { ok: false; why: string } | ({ ok: true; does: 'LOOK' | 'DO'; row: ProjectCheckpointRow; note: RollbackNote } & LinkToLookAt);

/**
 * What the row asks for now, for the person who asked, as they stand now. A yes is used here: the row is RUNNING, and
 * names the copy of now (`undoId`), before a file moves. A read-only game may still be put back: that writes nothing of it.
 */
export async function takeRollback(of: { workspaceId: string; checkpointId: string }, undoId: string, clock: StepClock = {}): Promise<RollbackErrand> {
    const { workspaceId } = of;
    return inHostScope(workspaceId, async (db, scope): Promise<RollbackErrand> => {
        if (!(await WorkspaceRepository.isLive(db, workspaceId))) return { ok: false, why: 'WORKSPACE_DELETED' };
        const asked = await ProjectCheckpointRepository.find(db, workspaceId, of.checkpointId);
        if (!asked) return { ok: false, why: 'NOT_OPEN' };
        await ToolLocks.project(db, asked.projectLinkId);
        const row = await ProjectCheckpointRepository.find(db, workspaceId, of.checkpointId);
        if (!row || (row.rollbackState !== 'ASKED' && row.rollbackState !== 'APPROVED')) return { ok: false, why: 'NOT_OPEN' };
        const now = await clockOf(db, clock);
        const note = rollbackNoteIn(row.rollback);
        const refuse = async (refused: CheckpointRefused): Promise<RollbackErrand> => {
            const trail: Trail = [];
            await rollbackRefused(db, workspaceId, row, note, refused, now, trail);
            await writeTrail(db, scope, trail, 'SYSTEM');
            return { ok: false, why: refused.code };
        };
        if ((await standingOf(db, workspaceId, row.bookId, row.rollbackById)) === 'NOT_PERMITTED') return refuse(refusedBy('NOT_PERMITTED'));
        const found = await linkToLookAt(db, workspaceId, row.projectLinkId);
        if (!found) return refuse(refusedBy('FOLDER_MISSING'));
        if (row.rollbackState === 'ASKED') return { ok: true, does: 'LOOK', row, note, ...found };
        if (now.getTime() - row.rollbackAt!.getTime() > APPROVAL_LIFETIME_MS) return refuse(refusedBy('APPROVAL_EXPIRED'));
        if (await AgentRunRepository.liveOf(db, workspaceId, row.projectLinkId)) return refuse(refusedBy('BUSY'));
        await ProjectCheckpointRepository.rollback(db, workspaceId, row.id, { from: ['APPROVED'], to: 'RUNNING', rollback: rollbackNoteText({ ...note, undoId }), at: now });
        return { ok: true, does: 'DO', row, note: { ...note, undoId }, ...found };
    });
}

/** What it would do, for the author to read. After a yes too, when the project is not as they had read it. */
export async function noteRollbackShown(workspaceId: string, id: string, note: Pick<RollbackNote, 'did'> & { shown: RollbackShown }): Promise<void> {
    await inHostScope(workspaceId, async (db) => ProjectCheckpointRepository.rollback(db, workspaceId, id, { from: ['ASKED', 'RUNNING'], to: 'SHOWN', rollback: rollbackNoteText(note), at: await ToolLocks.now(db) }));
}

export async function noteRollbackEnded(row: ProjectCheckpointRow, workspaceId: string, note: RollbackNote, end: { did: RollbackDid } | { refused: CheckpointRefused }): Promise<void> {
    await inHostScope(workspaceId, async (db, scope) => {
        await ToolLocks.project(db, row.projectLinkId);
        const trail: Trail = [];
        const at = await ToolLocks.now(db);
        if ('did' in end) await rollbackDone(db, workspaceId, row, note, end.did, at, trail);
        else await rollbackRefused(db, workspaceId, row, note, end.refused, at, trail);
        await writeTrail(db, scope, trail, 'SYSTEM');
    });
}

// ─── A receipt ─────────────────────────────────────────────────────

/**
 * What one call made, where it stands in the engine, and what a read-back found (13.3). In the transaction that settles
 * the call. Nothing writes one yet; the first writer is 15.2's. Going back to a copy marks the receipts of everything sent
 * under it.
 */
export async function noteReceiptInTx(db: PrismaTx, workspaceId: string, receipt: Parameters<typeof EngineReceiptRepository.create>[2]): Promise<{ id: string }> {
    return EngineReceiptRepository.create(db, workspaceId, { ...receipt, enginePath: enginePathForStorage(receipt.enginePath) });
}
