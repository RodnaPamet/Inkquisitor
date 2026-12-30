/**
 * WHAT A FILE IS, BY ITS NAME (Phase 14.6): a model, a texture or a sky, and which of them are named and refused. The name
 * only says which reader is asked; the reader believes the bytes (`pre-read.ts`, `prefilter.ts`). Pure and client-safe.
 *
 *   .glb, .gltf     a model. A `.gltf` with its side files is packed into one GLB first (`gltf-pack.ts`)
 *   .png, .jpg      a texture
 *   .hdr, .exr      a sky
 *   .fbx, .blend, .obj, .usd…   named, and refused: "Open it in Blender and save it as GLB" (static FBX: 15.4, else 18.3)
 */
import type { FILE_FORMATS } from '../vocabulary';

export type IntakeIs = 'MODEL' | 'TEXTURE' | 'SKY';
export type IntakeFormat = Extract<(typeof FILE_FORMATS)[number], 'glb' | 'png' | 'jpg' | 'hdr' | 'exr'>;
export interface IntakeKind {
    readonly is: IntakeIs;
    /** What it is kept as. A `.gltf` is kept as the GLB made of it. */
    readonly format: IntakeFormat;
    /** It comes with side files, and is packed before anything reads it. */
    readonly packed: boolean;
}

const kind = (is: IntakeIs, format: IntakeFormat, packed = false): IntakeKind => Object.freeze({ is, format, packed });
export const INTAKE_ENDINGS: Readonly<Record<string, IntakeKind>> = Object.freeze({
    '.glb': kind('MODEL', 'glb'),
    '.gltf': kind('MODEL', 'glb', true),
    '.png': kind('TEXTURE', 'png'),
    '.jpg': kind('TEXTURE', 'jpg'),
    '.jpeg': kind('TEXTURE', 'jpg'),
    '.hdr': kind('SKY', 'hdr'),
    '.exr': kind('SKY', 'exr'),
});
/** Models that are named and not read here. */
export const OPEN_IN_BLENDER_ENDINGS = Object.freeze(['.fbx', '.blend', '.obj', '.usd', '.usda', '.usdc', '.usdz']);

export type NotTaken = 'OPEN_IN_BLENDER' | 'FORMAT_NOT_TAKEN';

/** The ending of a name or a path, small letters; '' where it has none. Either slash ends a folder's name. */
export function endingOf(name: string): string {
    const base = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1);
    const dot = base.lastIndexOf('.');
    return dot <= 0 ? '' : base.slice(dot).toLowerCase();
}

export function intakeKindOf(name: string): { ok: true; kind: IntakeKind } | { ok: false; reason: NotTaken } {
    const ending = endingOf(name);
    const found = Object.hasOwn(INTAKE_ENDINGS, ending) ? INTAKE_ENDINGS[ending] : undefined;
    if (found) return { ok: true, kind: found };
    return { ok: false, reason: OPEN_IN_BLENDER_ENDINGS.includes(ending) ? 'OPEN_IN_BLENDER' : 'FORMAT_NOT_TAKEN' };
}

/** Our own limit on one list of a folder: a folder with more is listed up to here, and says that it was cut. */
export const FOLDER_FILES_MAX = 500;
/** How many folders deep a list looks. */
export const FOLDER_DEPTH_MAX = 6;
