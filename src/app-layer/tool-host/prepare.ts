/**
 * WHAT A CALL MADE FOR AN ASSET, KEPT (Phase 14.4): after `asset.prepare` and before its folder goes, the files go to the
 * game's own folder, each read again as any file is that comes in, and become one version in the transaction that settles the
 * call. All of it or nothing: files taken in for a version that is then refused are taken away again.
 */
import path from 'node:path';
import { enqueue } from '@/app-layer/jobs/queue';
import type { AssetCheckPayload } from '@/app-layer/jobs/types';
import { landPrepared } from '@/app-layer/usecases/asset-prepare-steps';
import { settleReadCall, type HeldRun, type Settled } from '@/app-layer/usecases/tool-call-steps';
import { AppError } from '@/lib/errors/types';
import { dropBlobs, takeIn } from '@/lib/game/asset/blobs';
import { logger } from '@/lib/observability/logger';
import type { PreparedAsset } from '@/lib/tools/adapters/blender/assets';
import { adapterError } from '@/lib/tools/contract';
import type { ToolHostDeps } from './deps';

const reasonOf = (err: unknown): string | null => {
    const reason = err instanceof AppError ? (err.details as { reason?: unknown } | undefined)?.reason : undefined;
    return typeof reason === 'string' ? reason : null;
};

export async function keepPrepared(deps: Pick<ToolHostDeps, 'appData' | 'sendCheck'>, held: HeldRun, call: { id: string; jobFolder: string; looked: unknown }, made: PreparedAsset, signal: AbortSignal): Promise<Settled> {
    const added: string[] = [];
    const refuse = async (reason: string): Promise<Settled> => {
        await dropBlobs(deps.appData, held.bookId, added);
        return settleReadCall(held, call.id, { ok: false, error: adapterError('TOOL_ERROR', reason) });
    };
    let settled: Settled;
    let registered: { versionId: string; userId: string } | null = null;
    try {
        for (const file of made.files) {
            const taken = await takeIn(deps.appData, held.bookId, path.join(call.jobFolder, file.jobPath), signal);
            if (!taken.ok) return await refuse(taken.reason);
            if (taken.isNew) added.push(taken.sha256);
            // Another file than the one that was made and looked at.
            if (taken.sha256 !== file.sha256) return await refuse('FILE_CHANGED');
        }
        settled = await settleReadCall(held, call.id, { ok: true, value: call.looked }, {}, landPrepared(made, (one) => (registered = one)));
    } catch (err) {
        const reason = reasonOf(err);
        if (reason) return refuse(reason);
        await dropBlobs(deps.appData, held.bookId, added);
        throw err;
    }
    if (!settled.settled) {
        await dropBlobs(deps.appData, held.bookId, added);
        return settled;
    }
    // The version stands whatever becomes of this: the page offers to check one that waits.
    const { versionId, userId } = registered! as { versionId: string; userId: string };
    const payload: AssetCheckPayload = { workspaceId: held.workspaceId, bookId: held.bookId, versionId, userId };
    await (deps.sendCheck ?? ((p) => enqueue('asset-check', p)))(payload).catch(() => logger.error('tool_host.asset_check_not_sent', { component: 'tool-host', workspaceId: held.workspaceId, versionId }));
    logger.info('tool_host.asset', { component: 'tool-host', job: 'game-run', workspaceId: held.workspaceId, runId: held.runId, versionId, outcome: 'REGISTERED', files: made.files.length });
    return settled;
}
