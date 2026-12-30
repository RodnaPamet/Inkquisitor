/**
 * AN ASSET'S WORDS (Phase 14.1, D77): what a file here can be, what it can be for, and what was found of it. Pure and
 * client-safe. The states are `states.ts`, the file is `schema.ts`.
 */

/** What the author asked for: the bible template's own list (`templates/game/asset.json`), held equal by a test. */
export const ASSET_TYPES = ['character', 'creature', 'prop', 'building_piece', 'material', 'effect', 'audio', 'interface_art'] as const;
export type AssetType = (typeof ASSET_TYPES)[number];

/** What the files are. */
export const ASSET_FILE_KINDS = ['STATIC_MESH', 'SKINNED_MESH', 'TEXTURE_SET', 'MATERIAL', 'CLIP', 'AUDIO'] as const;
export type AssetFileKind = (typeof ASSET_FILE_KINDS)[number];

export const ENGINES = ['unity', 'unreal'] as const;
export type Engine = (typeof ENGINES)[number];

/** What a file is judged against, and for which engine. At most one an engine on one asset. */
export const TARGET_PROFILES = { 'unreal-desktop-nanite': 'unreal', 'unreal-desktop': 'unreal', 'unity-desktop-urp': 'unity' } as const satisfies Readonly<Record<string, Engine>>;
export type TargetProfile = keyof typeof TARGET_PROFILES;
export const TARGET_PROFILE_IDS = Object.freeze(Object.keys(TARGET_PROFILES)) as readonly TargetProfile[] as readonly [TargetProfile, ...TargetProfile[]];
/** Each once, and one an engine: a file cannot be held to two sets of limits. The database holds it too (`GameAsset_target_profiles`). */
export const oneProfileAnEngine = (profiles: readonly TargetProfile[]): boolean => new Set(profiles.map((p) => TARGET_PROFILES[p])).size === profiles.length;

/** What each file of a version is for. `source` is what a person edits; `master` is what everything else is made from. */
export const REPRESENTATION_ROLES = ['source', 'master', 'engine-unity', 'engine-unreal', 'preview', 'sheet'] as const;
export type RepresentationRole = (typeof REPRESENTATION_ROLES)[number];
export const ENGINE_ROLES: Readonly<Record<Engine, RepresentationRole>> = { unity: 'engine-unity', unreal: 'engine-unreal' };
/** `hdr` and `exr` are skies (14.6). */
export const FILE_FORMATS = ['glb', 'blend', 'fbx', 'png', 'jpg', 'wav', 'hdr', 'exr'] as const;

/** Where a version came from. GENERATED is made by a model; nothing here makes one yet (D87). */
export const ASSET_ORIGINS = ['IMPORTED', 'LIBRARY', 'GENERATED', 'EDITED'] as const;
export type AssetOrigin = (typeof ASSET_ORIGINS)[number];

/**
 * When a check has to hold. SOURCE: before a version is CHECKED. READY: before it is APPROVED, for each file an engine
 * takes. TOOL: only Blender or an engine can make it, so it is shown and never holds a version back.
 */
export const CHECK_STAGES = ['SOURCE', 'READY', 'TOOL'] as const;
export type CheckStage = (typeof CHECK_STAGES)[number];
export const CHECK_VERDICTS = ['PASS', 'FAIL', 'NOT_ASSESSED'] as const;
export type CheckVerdict = (typeof CHECK_VERDICTS)[number];

/** Whose UVs a version prepared here has: laid out here, all of them or some, or as they came (14.4). */
export const PREPARED_UVS = ['MADE', 'PARTLY', 'KEPT'] as const;
/** Why a level of detail that was asked for was not made: too few triangles to take from, or taking more made it no smaller. */
export const LEVEL_NOT_MADE = ['TOO_SMALL', 'DID_NOT_REDUCE', 'HAS_LEVELS'] as const;
export type LevelNotMade = (typeof LEVEL_NOT_MADE)[number];

/** The pictures made for an engine beside an FBX (14.4). PACKED: occlusion, roughness, metal. MASK: metal, occlusion, detail, smoothness. */
export const ENGINE_MAPS = ['BASE_COLOUR', 'NORMAL', 'PACKED', 'MASK'] as const;
export type EngineMap = (typeof ENGINE_MAPS)[number];
/** Which way a picture of normals means by green. glTF, Blender and Unity mean up, Unreal down. */
export const GREEN_MEANS = ['UP', 'DOWN'] as const;
export type GreenMeans = (typeof GREEN_MEANS)[number];

/** One file for each engine and its levels of detail, with room over. */
export const ASKED_FILES_MAX = 16;
/** What a person may add here. A preview and a sheet are made by the application (14.3). */
export const ASKED_ROLES = ['engine-unreal', 'engine-unity', 'master'] as const satisfies readonly RepresentationRole[];
export type AskedRole = (typeof ASKED_ROLES)[number];
/** A loose picture and a sky are what things are made from: no engine takes one as it came (14.6). */
export const LOOSE_ROLE = 'master' satisfies AskedRole;

export const VERSIONS_PER_ASSET_LISTED_MAX = 50;
export const ASSETS_PER_GAME_LISTED_MAX = 200;
