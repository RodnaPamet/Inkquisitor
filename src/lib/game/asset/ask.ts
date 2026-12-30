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
import { engineNames, mapName } from './name-rules';
import { ASKED_FILES_MAX, ASKED_ROLES, ENGINE_MAPS, type EngineMap } from './vocabulary';
import { intakeKindOf, type IntakeFormat } from './intake/kinds';

/** `intake/file-handle.ts`'s, spelt here too: this module is the page's, and that one is Node's. A test holds them equal. */
const HANDLE_PATTERN = /^[0-9a-f]{64}$/;

export const ASK_STATES = ['WAITING', 'READING', 'REFUSED'] as const;
export type AskState = (typeof ASK_STATES)[number];

/** What a file is kept under when its name says nothing else: a model. */
export const ASKED_ENDING = '.glb';

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
/**
 * One file: by its PATH, typed (no shell), or by a one-use HANDLE the shell's dialog gave (`intake/file-handle.ts`), never
 * both. `expect`: what a list of a folder found there, so that a file put in its place since is not taken for it: the
 * size of the file, and its hash, or with `kept` the hash of what would be kept of it (of a `.gltf`, the GLB made of it and
 * of the files it names). Code writes it; a request's is refused (`assetAskInput`).
 */
const expect = z.strictObject({ sha256, bytes: z.int().min(0), kept: z.literal(true).optional() });
/** `map`: which of our three masters a picture made here is (`loose-pictures.ts`); it is named after it. */
const byPath = z.strictObject({ role: z.enum(ASKED_ROLES), path: z.string().min(1).max(4_096), expect: expect.optional(), map: z.enum(ENGINE_MAPS).optional() });
const byHandle = z.strictObject({ role: z.enum(ASKED_ROLES), handle: z.string().regex(HANDLE_PATTERN) });
const files = z.array(z.union([byPath, byHandle])).min(1).max(ASKED_FILES_MAX);
export type AskedFile = z.infer<typeof files>[number];
const parent = z.int().min(1).max(2_147_483_647);
const cameFrom = assetOriginSchema.pick({ licence: true, author: true, sourceUrl: true, obtainedAt: true }).shape;
/**
 * A changed copy says which version it was made from and nothing of where it came from: that is its parent's
 * (`game-assets.ts`). LIBRARY (14.6): the files were fetched from the one free library by the tool host, which wrote this
 * ask itself; no request can say it (`assetAskInput`).
 */
export const assetAskSchema = z.union([
    z.strictObject({ files, origin: z.literal('IMPORTED'), ...cameFrom, parentVersion: parent.nullable().default(null) }),
    /** `fetchedSha256`: of what the library sent. Of the one file fetched; of several, of their own hashes one after the other, in the order they were fetched. */
    z.strictObject({ files, origin: z.literal('LIBRARY'), ...cameFrom, fetchedSha256: z.string().regex(/^[0-9a-f]{64}$/), parentVersion: parent.nullable().default(null) }),
    z.strictObject({ files, origin: z.literal('EDITED'), parentVersion: parent }),
]);
export type AssetAsk = z.infer<typeof assetAskSchema>;
/** What a request may ask: never LIBRARY, and no `expect`. */
export const assetAskInput = assetAskSchema.refine((ask) => ask.origin !== 'LIBRARY' && ask.files.every((f) => !('path' in f) || (f.expect === undefined && f.map === undefined)));

/**
 * What 14.6 added. OPEN_IN_BLENDER: a model in a format that is named and not read. ROLE_NOT_FOR_FILE: a loose picture or a
 * sky asked for an engine. ALREADY_HERE: every file asked is a file of this game already, so no version is made.
 */
export const INTAKE_REASONS = ['OPEN_IN_BLENDER', 'FORMAT_NOT_TAKEN', 'ROLE_NOT_FOR_FILE', 'GLTF_LEAVES_FOLDER', 'GLTF_SIDE_FILE_MISSING', 'HANDLE_UNKNOWN', 'HANDLE_OLD', 'NOT_A_HANDLE_FOR_A_FILE', 'ALREADY_HERE', 'FILES_BEING_READ'] as const;
/** Why files could not be taken in. Every one is worded on the page. */
export const ASK_REASONS = [...PREFILTER_REASONS, 'FILE_MISSING', 'NOT_A_FILE', 'NOT_ALLOWED_TO_READ', 'FILE_CHANGED', 'NO_ROOM', 'COULD_NOT_COPY', 'HOST_STOPPED', 'NOT_SENT', 'NOT_PERMITTED', 'BOOK_READ_ONLY', 'PARENT_UNKNOWN', ...INTAKE_REASONS, ...ASSET_REFUSALS] as const;
export type AskReason = (typeof ASK_REASONS)[number];
export const isAskReason = (code: unknown): code is AskReason => ASK_REASONS.includes(code as AskReason);

/** `mill_LOD1.glb` says which level it is, and keeps saying it under the name we give it. */
const LEVEL = /_LOD(\d{1,2})\.(?:glb|gltf)$/i;

/** What a file made here is called: by its role and the asset's key, and by its level where it is a smaller version. */
export const preparedPath = (role: string, key: string, level: number, format: 'glb' | 'fbx' = 'glb'): string => `${role}/${key}${level ? `_LOD${level}` : ''}.${format}`;
/** A picture made for an engine goes by its name in the rules (`name-rules.ts`), which has the asset's key in it. */
export const picturePath = (role: string, name: string): string => `${role}/${name}.png`;

/**
 * What each file is called in the version: by its role and the asset's key, never by the name it had on the author's disk.
 * Two that would be called alike are numbered. `names`: what each was called there, which says its level and what it is
 * kept as (a `.gltf` as the GLB made of it); one whose name says neither is a GLB.
 */
export function representationPaths(key: string, asked: ReadonlyArray<{ role: string; map?: EngineMap }>, names: readonly string[]): string[] {
    const taken = new Set<string>();
    return asked.map(({ role, map }, i) => {
        const name = names[i] ?? '';
        const kind = intakeKindOf(name);
        const format: IntakeFormat = kind.ok ? kind.kind.format : 'glb';
        const level = format === 'glb' ? LEVEL.exec(name) : null;
        const end = `${level ? `_LOD${Number(level[1])}` : ''}.${format}`;
        // One of the three masters of a surface goes by its name in the rules, as a picture made for an engine does.
        const called = map && format === 'png' ? mapName(engineNames(key).material, map) : null;
        for (let n = 1; ; n++) {
            const path = called ? picturePath(role, `${called}${n === 1 ? '' : `_${n}`}`) : `${role}/${key}${n === 1 ? '' : `_${n}`}${end}`;
            if (taken.has(path)) continue;
            taken.add(path);
            return path;
        }
    });
}
