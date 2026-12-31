/**
 * WHAT A CALL MADE FOR AN ASSET, KEPT (Phase 14.4): after `asset.prepare` and before its folder goes, the files go to the
 * game's own folder, each read again as any file is that comes in, and become one version in the transaction that settles the
 * call. All of it or nothing: files taken in for a version that is then refused are taken away again.
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { enqueue } from '@/app-layer/jobs/queue';
import type { AssetCheckPayload } from '@/app-layer/jobs/types';
import { landPrepared, type KeptPicture } from '@/app-layer/usecases/asset-prepare-steps';
import { settleReadCall, type HeldRun, type Settled } from '@/app-layer/usecases/tool-call-steps';
import { AppError } from '@/lib/errors/types';
import { blobPath, dropBlobs, takeInAs, takeInOurs } from '@/lib/game/asset/blobs';
import { enginePictures, PictureRefusedError, type EnginePicture } from '@/lib/game/asset/engine-pictures';
import { logger } from '@/lib/observability/logger';
import type { PreparedAsset } from '@/lib/tools/adapters/blender/assets';
import { sha256Of } from '@/lib/tools/command';
import { adapterError } from '@/lib/tools/contract';
import { readListedFile } from '@/lib/tools/paths';
import type { ToolHostDeps } from './deps';

const reasonOf = (err: unknown): string | null => {
    if (err instanceof PictureRefusedError) return err.reason;
    const reason = err instanceof AppError ? (err.details as { reason?: unknown } | undefined)?.reason : undefined;
    return typeof reason === 'string' ? reason : null;
};

/** An FBX carries no picture, so the ones of the GLB are packed for each engine that has an FBX, and stand beside it. */
const picturesFor = async (appData: string, bookId: string, { files }: PreparedAsset, signal: AbortSignal): Promise<EnginePicture[]> => {
    const engines = [...new Set(files.flatMap((f) => f.engine ?? []))];
    const model = files.find((f) => f.format === 'glb' && f.level === 0);
    return engines.length > 0 && model ? enginePictures(readListedFile(blobPath(appData, bookId, model.sha256)), engines, signal) : [];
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
            const from = path.join(call.jobFolder, file.jobPath);
            const taken = file.format === 'glb' ? await takeInAs(deps.appData, held.bookId, from, 'made.glb', signal) : await takeInOurs(deps.appData, held.bookId, from, file.sha256, signal);
            if (!taken.ok) return await refuse(taken.reason);
            if (taken.isNew) added.push(taken.sha256);
            // Another file than the one that was made and looked at.
            if (taken.sha256 !== file.sha256) return await refuse('FILE_CHANGED');
        }
        const pictures: KeptPicture[] = [];
        for (const { png, ...picture } of await picturesFor(deps.appData, held.bookId, made, signal)) {
            const [file, sha256] = [path.join(call.jobFolder, `${picture.engine}-${picture.name}.png`), sha256Of(png)];
            await writeFile(file, png, { flag: 'wx', mode: 0o600 });
            const taken = await takeInOurs(deps.appData, held.bookId, file, sha256, signal);
            if (!taken.ok) return await refuse(taken.reason);
            if (taken.isNew) added.push(sha256);
            pictures.push({ ...picture, sha256, bytes: png.length });
        }
        settled = await settleReadCall(held, call.id, { ok: true, value: call.looked }, {}, landPrepared(made, pictures, (one) => (registered = one)));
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
    logger.info('tool_host.asset', { component: 'tool-host', job: 'game-run', workspaceId: held.workspaceId, runId: held.runId, versionId, outcome: 'REGISTERED', files: made.files.length, beside: made.files.filter((f) => f.format === 'fbx').length });
    return settled;
}
