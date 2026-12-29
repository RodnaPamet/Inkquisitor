/**
 * WHAT AN ASSET IS CALLED IN A PROJECT (Phase 14.1). Pure, client-safe. A key is ours and the author's: small letters,
 * digits and single underscores, unique in the game, and never changed once files are named after it. Folder and file names
 * in three systems and two engines are made from it, so it is shorter and plainer than any of them asks for. An asset's
 * identity is its id, never this.
 */
import { slugify } from '@/lib/bible/slug';
import { projectPathProblem } from '@/lib/tools/path-text';

export const ASSET_KEY_MAX = 48;
/** The database holds the same shape (`GameAsset_key_shape`). */
export const ASSET_KEY_PATTERN = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;

/** A key as it may stand. `con` and `nul` are devices on Windows, whatever ending a file gives them. */
export const isAssetKey = (text: string): boolean => text.length <= ASSET_KEY_MAX && ASSET_KEY_PATTERN.test(text) && projectPathProblem(text) === null;

/** The `n`th key to try for a name or a slug: `old_mill`, then `old_mill_2`. A name with no letter of ours is `asset`. */
export function assetKeyCandidate(name: string, n: number): string {
    const words = slugify(name).split('-').filter(Boolean);
    if (words.length === 0 || !/^[a-z]/.test(words[0]!)) words.unshift('asset');
    const suffix = n <= 1 ? '' : `_${n}`;
    let key = words.join('_').slice(0, ASSET_KEY_MAX - suffix.length);
    while (key.endsWith('_')) key = key.slice(0, -1);
    return isAssetKey(`${key}${suffix}`) ? `${key}${suffix}` : `asset_${key}${suffix}`;
}

export const assetKeyCandidates = (name: string, count: number): string[] => Array.from({ length: count }, (_, i) => assetKeyCandidate(name, i + 1));
