/**
 * THE CHECKS OF AN ASSET'S FILES, BY NAME (Phase 14.1). Pure and client-safe: the page words each of these, and each reason
 * for not having looked. What a check allows is data, in `check-limits.json`; how it is worked out is `checks/`.
 */

/** In the order they are shown. The number is the row of `docs/game/research/asset-pipeline.md`, section 11. */
export const CHECKS = {
    opens: 1,
    validator_errors: 1,
    has_triangles: 2,
    file_bytes: 3,
    declared_triangles: 3,
    picture_side: 3,
    finite_numbers: 4,
    zero_size_triangles: 4,
    names_unique: 22,
    outside_links: 23,
    pictures_open: 17,
    parts_listed: 1,
    origin_recorded: 24,
    height: 5,
    pivot: 7,
    triangles: 8,
    lod_levels: 9,
    lod_triangles: 9,
    lod_bounds: 9,
    lod_drift: 9,
    lod_smallest: 9,
    materials: 10,
    open_edges: 11,
    reversed_faces: 12,
    normals: 13,
    tangents: 13,
    uvs: 14,
    uv_range: 14,
    uv_overlap: 14,
    lod_uv_overlap: 14,
    lightmap_overlap: 15,
    lightmap_gutter: 15,
    texel_density: 16,
    texture_power_of_two: 17,
    texture_side: 17,
    texture_format: 18,
    texture_channels: 18,
    colour_space: 18,
    extensions: 18,
    collision_parts: 19,
    collision_closed: 19,
    collision_convex: 19,
    collision_triangles: 19,
    collision_volume: 19,
    figures_of_glb: 8,
    skin_influences: 20,
    skin_weights: 20,
    clips: 21,
    root_transform: 6,
    round_trip: 25,
} as const satisfies Readonly<Record<string, number>>;
export type CheckId = keyof typeof CHECKS;
export const CHECK_IDS = Object.freeze(Object.keys(CHECKS)) as readonly string[] as readonly [CheckId, ...CheckId[]];
/** What the figure of a check is to the one that was found, where it is not the most there may be. */
export const ALLOWED_IS: Readonly<Partial<Record<CheckId, 'AT_LEAST' | 'ASKED'>>> = Object.freeze({ has_triangles: 'AT_LEAST', lod_levels: 'AT_LEAST', lod_smallest: 'AT_LEAST', lightmap_gutter: 'AT_LEAST', height: 'ASKED', texel_density: 'ASKED', figures_of_glb: 'ASKED' });
export const isCheckId = (text: string): text is CheckId => Object.hasOwn(CHECKS, text);

/** Why a file was refused by its header, its JSON and the first bytes of its pictures alone. */
export const PREFILTER_REASONS = [
    'FILE_TOO_LARGE',
    'NOT_GLB',
    'JSON_TOO_LARGE',
    'JSON_NOT_STRICT',
    'NESTED_TOO_DEEP',
    'SHAPE_WRONG',
    'NODES_NOT_A_TREE',
    'OUTSIDE_LINK',
    'PACKED_WITH_DRACO',
    'TOO_MANY_TRIANGLES',
    'TOO_MANY_OBJECTS',
    'TOO_MUCH_TO_HOLD',
    'PICTURE_TOO_LARGE',
    'PICTURE_UNREADABLE',
] as const;
export type PrefilterReason = (typeof PREFILTER_REASONS)[number];

/** Why a check has no answer, or how it failed where a figure does not say it. */
export const CHECK_REASONS = [
    ...PREFILTER_REASONS,
    /** Nobody has set a limit: the figure is shown, and only warned about. */
    'NO_LIMIT_SET',
    'NOT_IN_THE_BRIEF',
    /** No triangle in the scene: nothing to judge, which is not nothing wrong. */
    'NOTHING_IN_IT',
    /** Nothing here opens it: it was made in one job with the GLB beside it, and that one was measured. */
    'MEASURED_AS_GLB',
    /** Nobody has opened an FBX of ours in its engine yet (15.4, 16.4). */
    'AXES_UNCONFIRMED',
    /** Only Blender or an engine can make this check. */
    'NOT_CHECKED_HERE',
    'NOT_CLOSED',
    'NO_SECOND_UVS',
    'NO_TEXTURE',
    'TOO_MANY_TO_COMPARE',
    /** The model a level of detail was made from is not beside it. */
    'NOT_COMPARED',
    /** Worked out from points taken here and there: a small fault may have been passed by. */
    'SAMPLED',
    /** Nobody said it is one solid thing: a flag may have open edges. */
    'NOT_MARKED_SOLID',
    /** A version with fewer triangles would have next to none. */
    'TOO_SMALL_TO_REDUCE',
    /** The UVs came with the file, and parts may share a place on purpose. */
    'UVS_NOT_MADE_HERE',
    'FORMAT_NOT_READ',
    'PACKED_NOT_READ',
    'NOT_READABLE',
    'FILE_MISSING',
    'FILE_CHANGED',
    'TOOK_TOO_LONG',
    'TOO_MUCH_MEMORY',
    'CHECK_BROKE',
    'LICENCE_MISSING',
    'SOURCE_MISSING',
    'AUTHOR_MISSING',
] as const;
export type CheckReason = (typeof CHECK_REASONS)[number];
