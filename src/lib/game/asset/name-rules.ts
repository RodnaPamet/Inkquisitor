/**
 * WHAT A MODEL IS CALLED IN AN ENGINE (Phase 14.4, D77), from `name-rules.json`. Pure and client-safe; the file is parsed as
 * this module loads. Every name comes from the asset's key, which is ours and the author's, and never from a name that stood
 * in a file: that one may be anything.
 *
 * `old_mill` is `SM_Old_Mill`. Its underscores stay: `ab_c` and `a_bc` would else be one name wherever small and capital
 * letters are the same.
 */
import { z } from 'zod';
import raw from './name-rules.json';
import { ENGINE_MAPS, type EngineMap } from './vocabulary';

const before = z.string().regex(/^[A-Z]{1,8}_$/);
const after = z.string().regex(/^_[A-Za-z0-9]{1,8}$/);
const rulesSchema = z.strictObject({
    $comment: z.string(),
    version: z.int().min(1),
    mesh: before,
    material: before,
    materialInstance: before,
    texture: before,
    collision: z.strictObject({ before, after }),
    level: after,
    maps: z.strictObject(Object.fromEntries(ENGINE_MAPS.map((m) => [m, after])) as Record<EngineMap, typeof after>),
});
export const NAME_RULES = rulesSchema.parse(raw);

/** What a job calls the parts, the materials and the pictures of a model. The runner puts numbers and levels behind them. */
export interface EngineNames {
    readonly mesh: string;
    readonly material: string;
    readonly texture: string;
}
const middle = (key: string): string => key.split('_').map((word) => word[0]!.toUpperCase() + word.slice(1)).join('_');
export function engineNames(key: string): EngineNames {
    const own = middle(key);
    return { mesh: NAME_RULES.mesh + own, material: NAME_RULES.material + own, texture: NAME_RULES.texture + own };
}
/** What a picture made for an engine is called: after the material that wears it. Null for a material no job of ours named. */
export const mapName = (material: string, map: EngineMap): string | null => (material.startsWith(NAME_RULES.material) ? NAME_RULES.texture + material.slice(NAME_RULES.material.length) + NAME_RULES.maps[map] : null);
/** What Unreal takes for the shape to bump into of this very mesh. */
export const collisionName = (mesh: string): string => NAME_RULES.collision.before + mesh + NAME_RULES.collision.after;
