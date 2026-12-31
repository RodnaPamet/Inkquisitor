/**
 * The assets' request shapes (Phase 14.1). Strict: an unknown member is a 400. What code works out is not asked for: the
 * hash of a recipe, an asset's version number, what the bible entry asks, and what a check found.
 */
import { z } from 'zod';
import { assetKeySchema, assetOriginSchema, budgetClassSchema, DEPENDS_ON_MAX, preparedSchema, recipeSchema, REPRESENTATIONS_MAX, representationSchema, targetProfilesSchema } from '@/lib/game/asset/schema';
import { ASSET_DECISIONS, ASSET_STATES } from '@/lib/game/asset/states';
import { ASSET_FILE_KINDS } from '@/lib/game/asset/vocabulary';
import { COMMANDS } from '@/lib/tools/catalogue';

const rowId = z.string().min(1).max(64);
const number = z.int().min(1).max(2_147_483_647);

export const GameAssetInput = z.strictObject({
    /** The ASSET entry it is for. */
    elementId: rowId,
    /** Made from the entry's name when it is left out. */
    key: assetKeySchema.optional(),
    budgetClass: budgetClassSchema.nullable().optional(),
    targetProfiles: targetProfilesSchema.optional(),
});

export const GameAssetChange = z.strictObject({
    baseVersion: number,
    state: z.enum(ASSET_STATES).optional(),
    solid: z.boolean().optional(),
    budgetClass: budgetClassSchema.nullable().optional(),
    targetProfiles: targetProfilesSchema.optional(),
});

const files = {
    kind: z.enum(ASSET_FILE_KINDS),
    representations: z.array(representationSchema).min(1).max(REPRESENTATIONS_MAX),
    recipe: recipeSchema.omit({ sha256: true }).nullable(),
    dependsOn: z.array(z.strictObject({ assetId: rowId, version: number })).max(DEPENDS_ON_MAX).optional(),
};
/**
 * GENERATED is not here: nothing makes one yet (D87). An EDITED version does not say where it came from, because that is
 * where its parent came from: a file under a licence is under it still after somebody opened it and saved it.
 */
export const AssetVersionInput = z.union([
    z.strictObject({ ...files, ...assetOriginSchema.shape, origin: z.enum(['IMPORTED', 'LIBRARY']), parentVersion: number.nullable().optional() }),
    z.strictObject({ ...files, origin: z.literal('EDITED'), parentVersion: number, prepared: preparedSchema.optional() }),
]);
export type AssetVersionInput = z.infer<typeof AssetVersionInput>;

export const AssetDecisionInput = z.strictObject({
    decision: z.enum(ASSET_DECISIONS),
    /** The version's hash as the page showed it. Another one is ASSET_CHANGED. */
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    /** Yes to what a share-alike licence asks of a changed copy. Asked for only where the licence is one. */
    shareAlikeSeen: z.boolean().optional(),
});

/** Make this version ready for its engines, over the linked folder of this project (14.4). `sha256`: as the page showed it. */
export const AssetPrepareInput = z.strictObject({ projectLinkId: rowId, ...COMMANDS['asset.prepare'].args.omit({ assetVersionId: true }).shape });
