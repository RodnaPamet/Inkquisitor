/**
 * MAKING A MODEL READY, FROM THE AUTHOR'S SIDE (Phase 14.4, D77): what the Assets page shows of it, and the run it asks for.
 * The tool host does the work (`asset-prepare-steps.ts`): Blender opens a copy, and what it makes is the asset's next version.
 *
 *   getAssetPreparing     whether this version can be made ready, and how the last such run stands in each linked Blender folder
 *   startAssetPreparing   a run for one version, by the hash the page showed. It changes nothing in the project, so no plan is
 *                         shown and no yes is asked for: the yes is the approval of the version that comes of it
 *
 * `game.run` throughout; the 404 of a missing page while the tools are not offered.
 */
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { GameAssetVersionRepository, type GameAssetRow, type GameAssetVersionRow } from '@/app-layer/repositories/game-asset.repository';
import { AgentRunRepository, AgentToolCallRepository, GameProjectLinkRepository, ToolLocks } from '@/app-layer/repositories/tools.repository';
import { AssetPrepareInput } from '@/app-layer/schemas/assets';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { ConflictError, NotFoundError } from '@/lib/errors/types';
import { versionSha256 } from '@/lib/game/asset/hash';
import { enginesWithLevels, masterPictures, prepareProblem, type PrepareRefusal } from '@/lib/game/asset/prepare';
import { storedManifest } from '@/lib/game/asset/storage';
import { PROJECT_LINKS_LISTED_MAX, type LinkState } from '@/lib/tools/run-vocabulary';
import { assertToolsOffered, mayNeedSettling } from './agent-run-common';
import { startRun, summaryOf, type RunDeps, type RunSummary } from './agent-runs';
import { requireGame } from './bible-common';
import { requireAsset } from './game-assets';
import { settleProjects } from './game-projects';
import { detailOf } from './level-builds';

export interface PreparePlace {
    readonly projectLinkId: string;
    readonly rootPath: string;
    readonly state: LinkState;
    /** The last run that was asked to make a version of this asset ready. */
    readonly run: (RunSummary & { readonly errorCode: string | null; readonly detail: string | null }) | null;
}
export interface AssetPreparingView {
    /** Why this version is not made ready; null when it can be. */
    readonly no: PrepareRefusal | null;
    /** Whether an engine it is for wants smaller versions of it. */
    readonly levels: boolean;
    readonly places: readonly PreparePlace[];
}

async function requireVersionOf(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, assetId: string, versionId: string): Promise<{ asset: GameAssetRow; version: GameAssetVersionRow }> {
    await requireGame(db, ctx, bookId);
    const asset = await requireAsset(db, ctx, bookId, assetId);
    const version = await GameAssetVersionRepository.find(db, ctx.workspaceId, bookId, versionId);
    if (version?.assetId !== assetId) throw new NotFoundError('Version not found.');
    return { asset, version };
}

export async function getAssetPreparing(ctx: WorkspaceRequestContext, bookId: string, assetId: string, versionId: string): Promise<AssetPreparingView> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const linked = (db: PrismaTx) => GameProjectLinkRepository.listLive(db, ctx.workspaceId, bookId, PROJECT_LINKS_LISTED_MAX).then((all) => all.filter((l) => l.tool === 'BLENDER'));
    const waiting = await runInWorkspaceContext(ctx, async (db) => {
        await requireVersionOf(db, ctx, bookId, assetId, versionId);
        const now = await ToolLocks.now(db);
        const here = new Set((await linked(db)).map((l) => l.id));
        return (await AgentRunRepository.liveOfBook(db, ctx.workspaceId, bookId, PROJECT_LINKS_LISTED_MAX)).filter((r) => here.has(r.projectLinkId) && mayNeedSettling(r, now)).map((r) => r.projectLinkId);
    });
    await settleProjects(ctx, waiting);
    return runInWorkspaceContext(ctx, async (db) => {
        const { asset, version } = await requireVersionOf(db, ctx, bookId, assetId, versionId);
        const manifest = storedManifest(version.manifest);
        const said = prepareProblem(asset, { state: version.state, manifest }, manifest ? versionSha256(manifest) : '');
        const places: PreparePlace[] = [];
        for (const { id, rootPath, state } of await linked(db)) {
            const run = await AgentRunRepository.newestForAsset(db, ctx.workspaceId, bookId, id, assetId);
            const call = run && (await AgentToolCallRepository.newestIn(db, ctx.workspaceId, run.id, ['PROPOSED', 'EXECUTED', 'FAILED', 'REFUSED', 'UNKNOWN']));
            places.push({ projectLinkId: id, rootPath, state: state as LinkState, run: run && { ...summaryOf(run), errorCode: call?.errorCode ?? null, detail: call ? detailOf(call.result) : null } });
        }
        return { no: 'no' in said ? said.no : null, levels: enginesWithLevels(asset).length > 0, places };
    });
}

export async function startAssetPreparing(ctx: WorkspaceRequestContext, bookId: string, assetId: string, versionId: string, input: unknown, deps: RunDeps = {}): Promise<RunSummary> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const { projectLinkId, sha256, steps, fbx } = AssetPrepareInput.parse(input);
    await runInWorkspaceContext(ctx, async (db) => {
        const { asset, version } = await requireVersionOf(db, ctx, bookId, assetId, versionId);
        const link = await GameProjectLinkRepository.find(db, ctx.workspaceId, bookId, projectLinkId);
        if (!link || link.state === 'UNLINKED' || link.tool !== 'BLENDER') throw new NotFoundError('Linked folder not found.');
        const refuse = (reason: PrepareRefusal) => new ConflictError('This version is not made ready as it stands.', { reason });
        const said = prepareProblem(asset, { state: version.state, manifest: storedManifest(version.manifest) }, sha256);
        if ('no' in said) throw refuse(said.no);
        const pictures = new Set(masterPictures(said.manifest).map((r) => r.sha256));
        for (const step of steps) {
            // An engine with a detail system of its own, or a kind of thing that needs none: nobody asked for them.
            if (step.id === 'mesh.lods' && enginesWithLevels(asset).length === 0) throw refuse('LEVELS_NOT_ASKED');
            if (step.id === 'material.assign_maps' && [step.baseColour, step.normal, step.packed].some((p) => p !== null && !pictures.has(p))) throw refuse('PICTURE_UNKNOWN');
        }
    });
    return startRun(ctx, bookId, { projectLinkId, changes: false, asked: { do: 'PREPARE', assetId, assetVersionId: versionId, sha256, steps, fbx } }, deps);
}
