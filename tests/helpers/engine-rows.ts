/**
 * One row of every engine table (Phase 13.2), written through their repositories, and of the assets' two (14.1), for a
 * book: for the suites that ask about every table (isolation, book scope, deletion, the full export). What a run may do is
 * `tool-runs.test.ts`'s.
 */
import {
    AgentRunRepository,
    AgentStepRepository,
    AgentToolCallRepository,
    EngineReceiptRepository,
    GameProjectLinkRepository,
    ProjectCheckpointRepository,
    ToolApprovalRepository,
    ToolConnectionRepository,
    ToolLookRepository,
} from '@/app-layer/repositories/tools.repository';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { storeGameDocumentInTx } from '@/app-layer/usecases/game-documents';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { sha256Of } from '@/lib/tools/command';
import { projectRootKey } from '@/lib/tools/storage';
import { seedAssetRows } from './game-assets';

export interface EngineRows {
    projectLinkId: string;
    runId: string;
    callId: string;
    documentId: string;
    assetId: string;
    versionId: string;
    checkpointId: string;
}

/** `tag` is in every author text and every tool text of the rows. */
export async function seedEngineRows(ctx: WorkspaceRequestContext, bookId: string, tag: string, copiesIn = `/copies/${tag}`): Promise<EngineRows> {
    const { workspaceId } = ctx;
    const hash = sha256Of(tag);
    const now = new Date();
    const assets = await seedAssetRows(ctx, bookId, tag);
    return runInWorkspaceContext(ctx, async (db) => {
        const rootPath = `/projects/${tag}/${bookId}`;
        const connection = await ToolConnectionRepository.create(db, workspaceId, { tool: 'BLENDER', toolVersion: '4.5.1', executable: `/opt/${tag}/blender`, adapterVersion: '1', toolListSha256: hash, state: 'READY', lastSeenAt: now });
        await ToolLookRepository.ask(db, workspaceId, now);
        await ToolLookRepository.done(db, workspaceId, now, now, []);
        const link = await GameProjectLinkRepository.create(db, workspaceId, { bookId, tool: 'BLENDER', rootPath, rootKey: projectRootKey(workspaceId, rootPath), connectionId: connection.id });
        await GameProjectLinkRepository.versionControlRead(db, workspaceId, link.id, { filesTrusted: false, versionControl: JSON.stringify({ kind: 'GIT', perforce: false, git: { state: 'READ', branch: tag } }), at: now });
        const { document } = await storeGameDocumentInTx(db, workspaceId, bookId, { kind: 'SPEC', levelElementId: null, formatVersion: 1, body: JSON.stringify({ title: tag }), baseNumber: null });
        const run = await AgentRunRepository.create(db, workspaceId, { bookId, projectLinkId: link.id, specDocumentId: document.id, goal: `Raise the gate of ${tag}.`, asked: { do: 'GREYBOX', levelId: 'levelaaaa0001', documentId: 'documentaaa01', buildPartly: false, handEdits: [] }, catalogueVersion: 1, maxCalls: 10, maxMinutes: 30, requestedById: ctx.userId });
        const step = await AgentStepRepository.create(db, workspaceId, { bookId, runId: run.id, position: 1, aiCallId: null, request: JSON.stringify({ goal: tag }), answer: JSON.stringify({ said: tag }), stopReason: 'TOOL_USE' });
        const call = await AgentToolCallRepository.create(db, workspaceId, {
            bookId,
            runId: run.id,
            stepId: step.id,
            position: 1,
            commandId: 'scene.create',
            commandVersion: 1,
            effects: ['WRITE_SCENE'],
            args: JSON.stringify({ name: tag }),
            argsSha256: hash,
            dryRun: JSON.stringify({ changes: [tag] }),
            stateSha256: hash,
            status: 'PROPOSED',
            errorCode: null,
            settledAt: null,
        });
        // 13.3: a copy of the project, what changed meanwhile, a rollback that was asked for, and a thing that was made.
        const checkpointId = `copy-${call.id}`;
        await GameProjectLinkRepository.keepCopiesIn(db, workspaceId, bookId, link.id, copiesIn);
        await ProjectCheckpointRepository.create(db, workspaceId, { id: checkpointId, bookId, projectLinkId: link.id, runId: run.id, kind: 'BATCH', storeRoot: copiesIn, vcsKind: 'NONE', createdAt: now });
        await ProjectCheckpointRepository.mirror(db, workspaceId, checkpointId, { state: 'READY', manifestSha256: hash, vcsBase: null, files: 1, bytes: BigInt(1), verifiedAt: now, rolledBackAt: null });
        await ProjectCheckpointRepository.seen(db, workspaceId, checkpointId, JSON.stringify({ changes: [{ path: tag, did: 'ADDED', declared: true }], more: 0, changed: 1, undeclared: 0 }));
        await ProjectCheckpointRepository.rollback(db, workspaceId, checkpointId, { from: [null], to: 'ASKED', rollback: JSON.stringify({ refused: { code: tag } }), at: now, byId: ctx.userId });
        await EngineReceiptRepository.create(db, workspaceId, { bookId, projectLinkId: link.id, toolCallId: call.id, subject: 'SPEC', documentId: document.id, enginePath: `Assets/${tag}.asset`, settingsSha256: null, measured: { width: 2 }, verdict: 'MATCHED', stateSha256: hash });
        await EngineReceiptRepository.create(db, workspaceId, { bookId, projectLinkId: link.id, toolCallId: call.id, subject: 'ASSET_VERSION', assetVersionId: assets.versionId, enginePath: `Assets/${tag}.fbx`, settingsSha256: null, measured: null, verdict: 'MATCHED', stateSha256: hash });
        await ToolApprovalRepository.createForCall(db, workspaceId, { bookId, runId: run.id, toolCallId: call.id, decision: 'REFUSED', commandSha256: hash, stateSha256: hash, effects: ['WRITE_SCENE'], decidedById: ctx.userId, decidedAt: now, expiresAt: null });
        return { projectLinkId: link.id, runId: run.id, callId: call.id, documentId: document.id, checkpointId, ...assets };
    });
}
