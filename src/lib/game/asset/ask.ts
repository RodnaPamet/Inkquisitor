/**
 * FILES THE AUTHOR ASKED TO ADD (Phase 14.1): where they are on their own computer, and where they came from. The page sends
 * paths and never bytes; the tool host copies the files and makes one version of them. Until it has, the asset keeps what
 * was asked: WAITING for the host, READING, or REFUSED with the code of why, so that the page can say it and offer the same
 * words again. Pure; the page takes types alone (Zod stays out of the browser). The database holds the same states (`GameAsset_ask`).
 */
import { z } from 'zod';
import { PREFILTER_REASONS } from './check-ids';
import { ASSET_REFUSALS } from './states';
import { assetOriginSchema } from './schema';
import { ASKED_FILES_MAX, ASKED_ROLES } from './vocabulary';

export const ASK_STATES = ['WAITING', 'READING', 'REFUSED'] as const;
export type AskState = (typeof ASK_STATES)[number];

/** The one format that is read yet. */
export const ASKED_ENDING = '.glb';

const files = z.array(z.strictObject({ role: z.enum(ASKED_ROLES), path: z.string().min(1).max(4_096) })).min(1).max(ASKED_FILES_MAX);
const parent = z.int().min(1).max(2_147_483_647);
/** A changed copy says which version it was made from and nothing of where it came from: that is its parent's (`game-assets.ts`). */
export const assetAskSchema = z.union([
    z.strictObject({ files, origin: z.literal('IMPORTED'), ...assetOriginSchema.pick({ licence: true, author: true, sourceUrl: true, obtainedAt: true }).shape, parentVersion: parent.nullable().default(null) }),
    z.strictObject({ files, origin: z.literal('EDITED'), parentVersion: parent }),
]);
export type AssetAsk = z.infer<typeof assetAskSchema>;

/** Why files could not be taken in. Every one is worded on the page. */
export const ASK_REASONS = [...PREFILTER_REASONS, 'FILE_MISSING', 'NOT_A_FILE', 'NOT_ALLOWED_TO_READ', 'FILE_CHANGED', 'NO_ROOM', 'COULD_NOT_COPY', 'HOST_STOPPED', 'NOT_SENT', 'NOT_PERMITTED', 'BOOK_READ_ONLY', 'PARENT_UNKNOWN', ...ASSET_REFUSALS] as const;
export type AskReason = (typeof ASK_REASONS)[number];
export const isAskReason = (code: unknown): code is AskReason => ASK_REASONS.includes(code as AskReason);

/** `mill_LOD1.glb` says which level it is, and keeps saying it under the name we give it. */
const LEVEL = /_LOD(\d{1,2})\.glb$/i;

/** What a file made here is called: by its role and the asset's key, and by its level where it is a smaller version. */
export const preparedPath = (role: string, key: string, level: number, format: 'glb' | 'fbx' = 'glb'): string => `${role}/${key}${level ? `_LOD${level}` : ''}.${format}`;
/** A picture made for an engine goes by its name in the rules (`name-rules.ts`), which has the asset's key in it. */
export const picturePath = (role: string, name: string): string => `${role}/${name}.png`;

/**
 * What each file is called in the version: by its role and the asset's key, never by the name it had on the author's disk.
 * Two that would be called alike are numbered.
 */
export function representationPaths(key: string, asked: AssetAsk['files']): string[] {
    const taken = new Set<string>();
    return asked.map(({ role, path }) => {
        const level = LEVEL.exec(path);
        const end = level ? `_LOD${Number(level[1])}${ASKED_ENDING}` : ASKED_ENDING;
        for (let n = 1; ; n++) {
            const name = `${role}/${key}${n === 1 ? '' : `_${n}`}${end}`;
            if (taken.has(name)) continue;
            taken.add(name);
            return name;
        }
    });
}
