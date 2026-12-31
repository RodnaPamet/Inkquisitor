/**
 * WHAT MAY BE MADE READY, AND FROM WHAT (Phase 14.4, D77): asked when the author presses the button and again when the tool
 * host begins. Node, for its hash; no database.
 */
import { wantsLevels } from './check-limits';
import { levelOf } from './checks/judge';
import { versionSha256 } from './hash';
import type { AssetManifest, AssetRepresentation } from './schema';
import { PREPARED_FROM } from './states';
import { ENGINE_ROLES, type AssetType, type TargetProfile } from './vocabulary';

/** Why a version is not made ready. Each is worded on the page (`game.assets.prepare.why`). */
export const PREPARE_REFUSALS = ['VERSION_UNKNOWN', 'VERSION_CHANGED', 'NOT_CHECKED', 'ASSET_RETIRED', 'NO_ENGINE', 'RIGGED_MODEL', 'NO_MODEL', 'LEVELS_NOT_ASKED', 'PICTURE_UNKNOWN', 'FILE_TOO_LARGE', 'FILE_GONE'] as const;
export type PrepareRefusal = (typeof PREPARE_REFUSALS)[number];

/** Which file the work begins from: the source model, else the master, else what an engine has. Never a smaller version. */
const FROM = ['source', 'master', ENGINE_ROLES.unreal, ENGINE_ROLES.unity] as const;
const modelOf = (manifest: AssetManifest): AssetRepresentation | null => FROM.flatMap((role) => manifest.representations.filter((r) => r.role === role && r.format === 'glb' && !levelOf(r.path)))[0] ?? null;

/**
 * The pictures of a version a material may be given: its PNG files, but for those made for one engine beside a GLB. Those
 * are no masters: Unreal's normals have their green turned over already and Unity's mask holds other figures in its
 * channels, so one of them given to a material again would be turned, or packed, a second time.
 */
export function masterPictures(manifest: AssetManifest): AssetRepresentation[] {
    const made = new Set((manifest.prepared?.beside ?? []).map((b) => b.file));
    return manifest.representations.filter((r) => r.format === 'png' && !made.has(r.path));
}

/** Of a row of the asset. */
export interface AssetFor {
    readonly state: string;
    readonly elementId: string | null;
    readonly assetType: string;
    readonly budgetClass: string | null;
    readonly targetProfiles: readonly string[];
}
/** The engines of the asset that want smaller versions of a model like this. */
export const enginesWithLevels = ({ targetProfiles, assetType, budgetClass }: Pick<AssetFor, 'targetProfiles' | 'assetType' | 'budgetClass'>): TargetProfile[] =>
    (targetProfiles as TargetProfile[]).filter((profile) => wantsLevels({ profile, assetType: assetType as AssetType, budgetClass }));

/** Why this version is not made ready as it stands, or what it is made from. `sha256`: the version as it was shown. */
export function prepareProblem(asset: AssetFor, version: { readonly state: string; readonly manifest: AssetManifest | null }, sha256: string): { no: PrepareRefusal } | { manifest: AssetManifest; model: AssetRepresentation } {
    const { manifest } = version;
    if (!manifest || versionSha256(manifest) !== sha256) return { no: 'VERSION_CHANGED' };
    if (asset.state === 'RETIRED' || asset.elementId === null) return { no: 'ASSET_RETIRED' };
    if (!PREPARED_FROM.some((s) => s === version.state)) return { no: 'NOT_CHECKED' };
    if (asset.targetProfiles.length === 0) return { no: 'NO_ENGINE' };
    if (manifest.kind === 'SKINNED_MESH') return { no: 'RIGGED_MODEL' };
    const model = modelOf(manifest);
    return model ? { manifest, model } : { no: 'NO_MODEL' };
}
