/** Why a model file goes no further than the pre-read (`prefilter.ts`), as codes. 14.1's checks add theirs here. */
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
