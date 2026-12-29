/**
 * GOING BACK TO THE COPY FROM BEFORE A BATCH, FROM THE AUTHOR'S SIDE (Phase 13.3, D78): `POST …/engine/runs/:runId/rollback`.
 *
 *   LOOK      ask the tool host what it would do. The web server never sees the project, so the answer comes with the run
 *   GO_BACK   the one approval, to exactly what was shown: which files, an answer for each that is not as the batch left
 *             it, and the size of the copy of now that is made first
 *
 * What was shown is named by its hash; another one, or an answer that is missing, records nothing (409 PLAN_CHANGED, 409
 * ROLLBACK_CONFLICT naming the files). A yes lives `APPROVAL_LIFETIME_MS` and is used once. ONE ROLLBACK A PROJECT, and
 * never beside a run: the partial unique index holds the first, the project's lock the second.
 *
 * `game.run`, and not the writability of the game: it writes nothing of the bible, and a read-only game may need it most.
 * The job is sent after the commit, by ids; one that cannot be sent says so on the row (HOST_STOPPED).
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { ProjectCheckpointRepository, ToolLocks, type ProjectCheckpointRow } from '@/app-layer/repositories/tools.repository';
import { enqueue } from '@/app-layer/jobs/queue';
import type { RunRollbackPayload } from '@/app-layer/jobs/types';
import { RunRollbackInput } from '@/app-layer/schemas/tools';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { NotFoundError } from '@/lib/errors/types';
import { logger } from '@/lib/observability/logger';
import { safeErrorMeta } from '@/lib/observability/safe-error';
import { countOf, refusedBy, rollbackNoteIn, type RollbackChoices, type RollbackShown } from '@/lib/tools/checkpoint-view';
import { CHECKPOINTS_LISTED_MAX } from '@/lib/tools/run-vocabulary';
import { isUniqueViolation, requireGame } from './bible-common';
import { assertNoOpenRollback, assertToolsOffered, engineRefusal, rollbackNoteText, rollbackRefused, settleProject, writeTrail, type Trail } from './agent-run-common';
import { isWayBack, requireRun, runView, type RunView } from './agent-runs';

export interface RollbackDeps {
    send?: (payload: RunRollbackPayload) => Promise<unknown>;
}

/** The newest batch that changed something, or the one that was named. */
async function chosen(db: PrismaTx, ctx: WorkspaceRequestContext, runId: string, id: string | undefined): Promise<ProjectCheckpointRow> {
    if (id !== undefined) {
        const row = await ProjectCheckpointRepository.find(db, ctx.workspaceId, id);
        if (!row || row.runId !== runId) throw new NotFoundError('Checkpoint not found.');
        if (!isWayBack(row)) throw engineRefusal('NOTHING_TO_ROLL_BACK', { state: row.state });
        return row;
    }
    const row = (await ProjectCheckpointRepository.listForRun(db, ctx.workspaceId, runId, CHECKPOINTS_LISTED_MAX)).find((c) => c.kind === 'BATCH' && c.state === 'READY' && isWayBack(c));
    if (!row) throw engineRefusal('NOTHING_TO_ROLL_BACK');
    return row;
}

/** The files of a preview that nobody answered for: every one the author has to choose about. */
function unanswered(shown: RollbackShown, said: RollbackChoices): { names: string[]; more: number } {
    const asked = shown.items.filter((i) => i.conflict);
    const open = asked.filter((i) => !Object.hasOwn(said.files, i.path)).map((i) => i.path);
    return { names: said.others ? [] : open, more: said.others ? 0 : shown.conflicts - asked.length };
}

export async function rollBackRun(ctx: WorkspaceRequestContext, bookId: string, runId: string, input: unknown, deps: RollbackDeps = {}): Promise<RunView> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const said = RunRollbackInput.parse(input);
    const asked = await runInWorkspaceContext(ctx, async (db) => {
        await requireGame(db, ctx, bookId);
        const { projectLinkId } = await requireRun(db, ctx, bookId, runId);
        const bySystem: Trail = [];
        const at = await ToolLocks.now(db);
        const live = await settleProject(db, ctx.workspaceId, projectLinkId, at, bySystem);
        if (live) throw engineRefusal('RUN_IN_PROGRESS', { runId: live.id });
        await assertNoOpenRollback(db, ctx.workspaceId, projectLinkId);
        const row = await chosen(db, ctx, runId, said.checkpointId);
        const note = rollbackNoteIn(row.rollback);
        const mine: Trail = [];
        if (said.do === 'LOOK') {
            await ProjectCheckpointRepository.rollback(db, ctx.workspaceId, row.id, { from: [null, 'ASKED', 'SHOWN', 'REFUSED', 'DONE'], to: 'ASKED', rollback: note.did ? rollbackNoteText({ did: note.did }) : null, at, byId: ctx.userId });
        } else {
            const { shown } = note;
            if (row.rollbackState !== 'SHOWN' || !shown || shown.sha256 !== said.previewSha256 || shown.bytes !== said.bytes) throw engineRefusal('PLAN_CHANGED');
            if (countOf(shown.blocked) > 0) throw engineRefusal('ROLLBACK_CONFLICT', { why: 'IN_THE_WAY', files: shown.blocked.names, more: shown.blocked.more });
            const choices: RollbackChoices = { files: said.files, others: said.others };
            const open = unanswered(shown, choices);
            if (countOf(open) > 0) throw engineRefusal('ROLLBACK_CONFLICT', { why: 'CHANGED_SINCE', files: open.names, more: open.more });
            await ProjectCheckpointRepository.rollback(db, ctx.workspaceId, row.id, { from: ['SHOWN'], to: 'APPROVED', rollback: rollbackNoteText({ ...note, choices }), at, byId: ctx.userId });
            mine.push({ action: 'PROJECT_ROLLBACK_APPROVED', entityType: 'ProjectCheckpoint', entityId: row.id, details: { bookId, runId, kind: row.kind, files: shown.items.length + shown.more, conflicts: shown.conflicts } });
        }
        await writeTrail(db, ctx, bySystem, 'SYSTEM');
        await writeTrail(db, ctx, mine);
        return row.id;
    }).catch((err: unknown) => {
        if (isUniqueViolation(err)) throw engineRefusal('ROLLBACK_PENDING');
        throw err;
    });
    await sendRollback(ctx, asked, deps);
    return runInWorkspaceContext(ctx, async (db) => runView(db, ctx.workspaceId, await requireRun(db, ctx, bookId, runId)));
}

/** Tell the tool host. A second job for the same question finds it answered, and does nothing. */
async function sendRollback(ctx: WorkspaceRequestContext, checkpointId: string, deps: RollbackDeps): Promise<void> {
    const payload: RunRollbackPayload = { workspaceId: ctx.workspaceId, checkpointId };
    try {
        await (deps.send ?? ((p) => enqueue('run-rollback', p)))(payload);
    } catch (err) {
        const { name, code } = safeErrorMeta(err);
        logger.error('run_rollback.not_sent', { component: 'run-rollback', checkpointId, code: code ?? name });
        await runInWorkspaceContext(ctx, async (db) => {
            const row = await ProjectCheckpointRepository.find(db, ctx.workspaceId, checkpointId);
            if (!row) return;
            const trail: Trail = [];
            await rollbackRefused(db, ctx.workspaceId, row, rollbackNoteIn(row.rollback), refusedBy('HOST_STOPPED'), await ToolLocks.now(db), trail, ['ASKED', 'APPROVED']);
            await writeTrail(db, ctx, trail, 'SYSTEM');
        });
        throw err;
    }
}
