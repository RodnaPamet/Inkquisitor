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
    materials: 10,
    open_edges: 11,
    reversed_faces: 12,
    normals: 13,
    tangents: 13,
    uvs: 14,
    uv_range: 14,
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
    collision_points: 19,
    skin_influences: 20,
    skin_weights: 20,
    clips: 21,
    root_transform: 6,
    round_trip: 25,
} as const satisfies Readonly<Record<string, number>>;
export type CheckId = keyof typeof CHECKS;
export const CHECK_IDS = Object.freeze(Object.keys(CHECKS)) as readonly string[] as readonly [CheckId, ...CheckId[]];
/** What the figure of a check is to the one that was found, where it is not the most there may be. */
export const ALLOWED_IS: Readonly<Partial<Record<CheckId, 'AT_LEAST' | 'ASKED'>>> = Object.freeze({ has_triangles: 'AT_LEAST', lod_levels: 'AT_LEAST', lightmap_gutter: 'AT_LEAST', height: 'ASKED', texel_density: 'ASKED' });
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
    /** Only Blender or an engine can make this check. */
    'NOT_CHECKED_HERE',
    'NOT_CLOSED',
    'NO_SECOND_UVS',
    'NO_TEXTURE',
    'TOO_MANY_TO_COMPARE',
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
