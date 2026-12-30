/**
 * A MODEL MADE READY, FROM THE TOOL HOST'S SIDE (Phase 14.4, D77). No route reaches this module; what the author asks for is
 * `asset-prepare.ts`'s.
 *
 *   assetDeskOf     what Blender's side asks: the version by its id and the hash the author was shown, and its files, read
 *                   from the game's own folder and held against their hashes. It remembers what was made
 *   landPrepared    in the transaction that settles the call: ONE new version, EDITED, with its recipe. Each engine of the
 *                   asset gets the same files, and the smaller ones only where it wants them
 *
 * THE SOURCE IS NEVER CHANGED, and a version only ever gets a child. Until the transaction is over there is none: a host that
 * dies before it leaves the asset as it was.
 */
import { GameAssetRepository, GameAssetVersionRepository, type GameAssetRow } from '@/app-layer/repositories/game-asset.repository';
import { AssetVersionInput } from '@/app-layer/schemas/assets';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import { ConflictError } from '@/lib/errors/types';
import { preparedPath } from '@/lib/game/asset/ask';
import { blobPath } from '@/lib/game/asset/blobs';
import { enginesWithLevels, prepareProblem, type PrepareRefusal } from '@/lib/game/asset/prepare';
import type { AssetPrepared, AssetRepresentation } from '@/lib/game/asset/schema';
import { storedManifest } from '@/lib/game/asset/storage';
import { ENGINE_ROLES, TARGET_PROFILES, type TargetProfile } from '@/lib/game/asset/vocabulary';
import type { AssetDesk, PreparedAsset } from '@/lib/tools/adapters/blender/assets';
import { JOB_LIMITS } from '@/lib/tools/adapters/blender/job';
import { sha256Of } from '@/lib/tools/command';
import { readListedFile } from '@/lib/tools/paths';
import type { LookLanding } from './agent-run-common';
import { registerAssetVersionInTx } from './game-assets';
import { inHostScope, memberNow } from './tool-call-steps';

export interface HostAssetDesk extends AssetDesk {
    /** What was made last: once, so that no other call gets it. */
    takeMade(): PreparedAsset | null;
}

export function assetDeskOf({ workspaceId, bookId, appData }: { workspaceId: string; bookId: string; appData: string }): HostAssetDesk {
    let made: PreparedAsset | null = null;
    const bytesOf = (sha256: string): Buffer | null => {
        try {
            const bytes = readListedFile(blobPath(appData, bookId, sha256));
            return sha256Of(bytes) === sha256 ? bytes : null;
        } catch {
            return null;
        }
    };
    return {
        takeMade() {
            const one = made;
            made = null;
            return one;
        },
        made: (one) => {
            made = one;
        },
        async read({ assetVersionId, sha256, pictures }) {
            const no = (reason: PrepareRefusal) => ({ ok: false, reason }) as const;
            const found = await inHostScope(workspaceId, async (db) => {
                const version = await GameAssetVersionRepository.find(db, workspaceId, bookId, assetVersionId);
                const asset = version && (await GameAssetRepository.find(db, workspaceId, bookId, version.assetId));
                return asset ? prepareProblem(asset, { state: version.state, manifest: storedManifest(version.manifest) }, sha256) : ({ no: 'VERSION_UNKNOWN' } as const);
            });
            if ('no' in found) return no(found.no);
            const { manifest, model } = found;
            const asked = pictures.map((p) => manifest.representations.find((r) => r.sha256 === p && r.format === 'png'));
            if (asked.some((p) => !p)) return no('PICTURE_UNKNOWN');
            if (model.bytes + asked.reduce((n, p) => n + p!.bytes, 0) > JOB_LIMITS.inputBytes) return no('FILE_TOO_LARGE');
            const bytes = bytesOf(model.sha256);
            const held = new Map<string, Buffer>();
            for (const p of pictures) {
                const picture = bytesOf(p);
                if (picture) held.set(p, picture);
            }
            return bytes && held.size === new Set(pictures).size ? { ok: true, asset: { model: bytes, pictures: held } } : no('FILE_GONE');
        },
    };
}

/** Every file of the new version: the same bytes for each engine, under each engine's own path. */
function filesOf(asset: GameAssetRow, made: PreparedAsset): AssetRepresentation[] {
    const levels = new Set(enginesWithLevels(asset));
    return (asset.targetProfiles as TargetProfile[]).flatMap((profile) => {
        const role = ENGINE_ROLES[TARGET_PROFILES[profile]];
        return made.files.filter((f) => f.level === 0 || levels.has(profile)).map((f) => ({ role, format: 'glb' as const, sha256: f.sha256, bytes: f.bytes, path: preparedPath(role, asset.key, f.level) }));
    });
}

/** Whose UVs they are, over what was said of the version this one was made from: a map laid out here is ours in every version after it. */
function preparedAfter(prepared: AssetPrepared, before: AssetPrepared | null): AssetPrepared {
    if (!before || before.uvs === 'KEPT' || prepared.uvs === 'MADE') return prepared;
    return { ...prepared, uvs: before.uvs };
}

/** `registered` gets the new version's id, once the transaction is over. The member is asked again: a job took its time. */
export const landPrepared =
    (made: PreparedAsset, registered: (one: { versionId: string; userId: string }) => void): LookLanding =>
    async (db: PrismaTx, { workspaceId, bookId, requestedById }) => {
        const refuse = (reason: string): never => {
            throw new ConflictError('What was made cannot be kept.', { reason });
        };
        const now = await memberNow(db, workspaceId, bookId, requestedById);
        if ('no' in now) return refuse(now.no);
        const parent = await GameAssetVersionRepository.find(db, workspaceId, bookId, made.assetVersionId);
        const asset = parent && (await GameAssetRepository.find(db, workspaceId, bookId, parent.assetId));
        if (!parent || !asset) return refuse('VERSION_UNKNOWN');
        // The author may have changed what it is for while Blender worked.
        const representations = filesOf(asset, made);
        if (representations.length === 0) return refuse('NO_ENGINE');
        const { version, trail } = await registerAssetVersionInTx(db, now.ctx, bookId, asset.id, AssetVersionInput.parse({ kind: 'STATIC_MESH', representations, recipe: made.recipe, origin: 'EDITED', parentVersion: parent.number, prepared: preparedAfter(made.prepared, storedManifest(parent.manifest)?.prepared ?? null) }));
        registered({ versionId: version.id, userId: now.ctx.userId });
        return trail;
    };
