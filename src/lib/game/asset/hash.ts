/**
 * AN ASSET'S HASHES (Phase 14.1). Node. Three different questions, so three different hashes:
 *
 *   briefSha256     what the entry asks for in FIGURES AND CHOICES, the ones a check judges by. Never its prose: the file it
 *                   goes into leaves the application, and a hash of a short sentence can be guessed at
 *   recipeSha256    what was done to make the bytes. It says "made the same way", never "the same bytes"
 *   versionSha256   WHAT AN APPROVAL IS FOR: the files by their own hashes, where they came from, how they were made, what
 *                   they were made for and what they depend on. Another byte, another origin or another parent is another hash
 *
 * `versionSha256` leaves out what was FOUND OUT about those bytes afterwards (`JUDGED`: what the checks measured, their
 * results, the limits they judged by, the approval itself). The bytes are in it already, so nothing that matters can change
 * without it; and a page that shows a version before its checks and after them shows one and the same hash.
 */
import { canonicalJsonStringify } from '@/lib/audit/canonical-hash';
import { sha256Of } from '@/lib/tools/command';
import type { AssetManifest, AssetRecipe } from './schema';

const JUDGED = ['targetProfiles', 'budgetClass', 'solid', 'meshes', 'lods', 'collision', 'materials', 'textures', 'checkSetVersion', 'results', 'approval'] as const satisfies ReadonlyArray<keyof AssetManifest>;

export function versionSha256(manifest: AssetManifest): string {
    const left: Partial<AssetManifest> = { ...manifest };
    for (const member of JUDGED) delete left[member];
    // A version from before there was such a member has the hash it always had.
    if (left.prepared === null) delete left.prepared;
    else if (left.prepared?.beside.length === 0) {
        const { uvs, notMade } = left.prepared;
        return sha256Of(canonicalJsonStringify({ ...left, prepared: { uvs, notMade } }));
    }
    return sha256Of(canonicalJsonStringify(left));
}

export const recipeSha256 = ({ tool, toolVersion, commands, inputs }: Omit<AssetRecipe, 'sha256'>): string => sha256Of(canonicalJsonStringify({ tool, toolVersion, commands, inputs }));

/** The entry's fields a check can judge by, by their keys in the bible's template. Its prose and its tags are not among them. */
export const BRIEF_FIELDS = ['asset_type', 'triangle_limit', 'texture_pixels', 'height_metres', 'skeleton'] as const;
export type BriefField = (typeof BRIEF_FIELDS)[number];
export type AssetBrief = Readonly<Record<BriefField, string | number | null>>;

export const briefSha256 = (brief: AssetBrief): string => sha256Of(canonicalJsonStringify(Object.fromEntries(BRIEF_FIELDS.map((k) => [k, brief[k]]))));
