/**
 * A MODEL MADE READY, FROM THE TOOL HOST'S SIDE (Phase 14.4, D77). No route reaches this module; what the author asks for is
 * `asset-prepare.ts`'s.
 *
 *   assetDeskOf     what Blender's side asks: the version by its id and the hash the author was shown, and its files, read
 *                   from the game's own folder and held against their hashes. It remembers what was made
 *   landPrepared    in the transaction that settles the call: ONE new version, EDITED, with its recipe. Each engine of the
 *                   asset gets the same GLBs, the smaller ones only where it wants them, and the FBX and the pictures that
 *                   were made for it
 *
 * THE SOURCE IS NEVER CHANGED, and a version only ever gets a child. Until the transaction is over there is none: a host that
 * dies before it leaves the asset as it was.
 */
import { GameAssetRepository, GameAssetVersionRepository, type GameAssetRow } from '@/app-layer/repositories/game-asset.repository';
import { AssetVersionInput } from '@/app-layer/schemas/assets';
import { canonicalJsonStringify } from '@/lib/audit/canonical-hash';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import { ConflictError } from '@/lib/errors/types';
import { picturePath, preparedPath } from '@/lib/game/asset/ask';
import { blobPath } from '@/lib/game/asset/blobs';
import { PICTURES_VERSION, type EnginePicture } from '@/lib/game/asset/engine-pictures';
import { engineNames } from '@/lib/game/asset/name-rules';
import { LICENCES, type LicenceTable } from '@/lib/game/asset/licences';
import { enginesWithLevels, masterPictures, prepareProblem, type PrepareRefusal } from '@/lib/game/asset/prepare';
import { REPRESENTATIONS_MAX, type AssetPrepared, type AssetRepresentation, type MadeBeside } from '@/lib/game/asset/schema';
import { exportRefusal, type AssetRefusal } from '@/lib/game/asset/states';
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

export function assetDeskOf({ workspaceId, bookId, appData, licences = LICENCES }: { workspaceId: string; bookId: string; appData: string; licences?: LicenceTable }): HostAssetDesk {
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
        async read({ assetVersionId, sha256, pictures, approved, engine = null, readBack }) {
            const no = (reason: PrepareRefusal | AssetRefusal | 'NOT_APPROVED') => ({ ok: false, reason }) as const;
            const found = await inHostScope(workspaceId, async (db) => {
                const version = await GameAssetVersionRepository.find(db, workspaceId, bookId, assetVersionId);
                const asset = version && (await GameAssetRepository.find(db, workspaceId, bookId, version.assetId));
                // A read-back settles a call made while it was approved: a newer version approved since leaves this one SUPERSEDED.
                if (approved && version && version.state !== 'APPROVED' && !(readBack && version.state === 'SUPERSEDED')) return { no: 'NOT_APPROVED' } as const;
                if (!asset) return { no: 'VERSION_UNKNOWN' } as const;
                const manifest = storedManifest(version.manifest);
                // Into a project: the approval is asked again, of the licence and the asset's engines as they are now (14.H). Never
                // of a read-back, which puts nothing there: a call the author's later choice made unready would never be settled.
                const stale = approved && !readBack && manifest && exportRefusal({ plan: { targetProfiles: asset.targetProfiles as TargetProfile[], budgetClass: asset.budgetClass, solid: asset.solid }, manifest, licence: licences.standing(version.licenceCode), engine });
                if (stale) return { no: stale } as const;
                const said = prepareProblem(asset, { state: version.state, manifest }, sha256);
                return 'no' in said ? said : { ...said, names: engineNames(asset.key), engines: (asset.targetProfiles as TargetProfile[]).map((p) => ({ engine: TARGET_PROFILES[p], levels: levelled(asset, p) })) };
            });
            if (found.no !== undefined) return no(found.no);
            const { manifest, model, names, engines } = found;
            const masters = masterPictures(manifest);
            const asked = pictures.map((p) => masters.find((r) => r.sha256 === p));
            if (asked.some((p) => !p)) return no('PICTURE_UNKNOWN');
            if (model.bytes + asked.reduce((n, p) => n + p!.bytes, 0) > JOB_LIMITS.inputBytes) return no('FILE_TOO_LARGE');
            const bytes = bytesOf(model.sha256);
            const held = new Map<string, Buffer>();
            for (const p of pictures) {
                const picture = bytesOf(p);
                if (picture) held.set(p, picture);
            }
            return bytes && held.size === new Set(pictures).size ? { ok: true, asset: { model: bytes, pictures: held, names, engines } } : no('FILE_GONE');
        },
    };
}

const levelled = (asset: GameAssetRow, profile: TargetProfile): boolean => enginesWithLevels(asset).includes(profile);

/** A picture made for an engine, once it is kept. */
export type KeptPicture = Omit<EnginePicture, 'png'> & { readonly sha256: string; readonly bytes: number };

/**
 * Every file of the new version: the same GLBs for each engine, under each engine's own path, and that engine's own FBX and
 * pictures, each beside the GLB whose figures are its own.
 */
function filesOf(asset: GameAssetRow, made: PreparedAsset, pictures: readonly KeptPicture[]): { representations: AssetRepresentation[]; beside: MadeBeside[] } {
    const representations: AssetRepresentation[] = [];
    const beside: MadeBeside[] = [];
    for (const profile of asset.targetProfiles as TargetProfile[]) {
        const engine = TARGET_PROFILES[profile];
        const role = ENGINE_ROLES[engine];
        for (const { level, format, sha256, bytes, triangles } of made.files.filter((f) => (f.level === 0 || levelled(asset, profile)) && (f.engine === null || f.engine === engine))) {
            const path = preparedPath(role, asset.key, level, format);
            representations.push({ role, format, sha256, bytes, path });
            if (format === 'fbx') beside.push({ is: 'MODEL', file: path, sha256, glb: preparedPath(role, asset.key, level), triangles, axes: 'UNCONFIRMED' });
        }
        for (const { name, map, colourSpace, green, sha256, bytes } of pictures.filter((p) => p.engine === engine)) {
            const path = picturePath(role, name);
            representations.push({ role, format: 'png', sha256, bytes, path });
            beside.push({ is: 'PICTURE', file: path, sha256, glb: preparedPath(role, asset.key, 0), map, colourSpace, green });
        }
    }
    return { representations, beside };
}

/** Whose UVs they are, over what was said of the version this one was made from: a map laid out here is ours in every version after it. */
function preparedAfter(prepared: AssetPrepared, before: AssetPrepared | null): AssetPrepared {
    if (!before || before.uvs === 'KEPT' || prepared.uvs === 'MADE') return prepared;
    return { ...prepared, uvs: before.uvs };
}

/** The pictures are ours and not Blender's, so how they were made is told beside what it was told. */
function withPictures({ recipe, names }: PreparedAsset, pictures: readonly KeptPicture[]): PreparedAsset['recipe'] {
    if (pictures.length === 0) return recipe;
    const engines = [...new Set(pictures.map((p) => p.engine))].sort();
    return { ...recipe, commands: [...recipe.commands, { id: 'pictures.pack', version: PICTURES_VERSION, argsSha256: sha256Of(canonicalJsonStringify({ engines, names })) }] };
}

/** `registered` gets the new version's id, once the transaction is over. The member is asked again: a job took its time. */
export const landPrepared =
    (made: PreparedAsset, pictures: readonly KeptPicture[], registered: (one: { versionId: string; userId: string }) => void): LookLanding =>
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
        const { representations, beside } = filesOf(asset, made, pictures);
        if (representations.length === 0) return refuse('NO_ENGINE');
        if (representations.length > REPRESENTATIONS_MAX) return refuse('TOO_MANY_FILES');
        const { version, trail } = await registerAssetVersionInTx(db, now.ctx, bookId, asset.id, AssetVersionInput.parse({ kind: 'STATIC_MESH', representations, recipe: withPictures(made, pictures), origin: 'EDITED', parentVersion: parent.number, prepared: preparedAfter({ ...made.prepared, beside }, storedManifest(parent.manifest)?.prepared ?? null) }));
        registered({ versionId: version.id, userId: now.ctx.userId });
        return trail;
    };
