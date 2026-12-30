/**
 * WHAT IS SHOWN OF A MODEL (Phase 14.5, D77), as plain data: the list that lies beside the files of a preview, and what the
 * page is handed of it. A preview is made by the tool host (`preview.ts`), served a file at a time by the web server
 * (`preview-store.ts`), and drawn by `components/game/AssetViewer.tsx`. Pure; a page takes the types and the two bounds.
 *
 * EVERY FIGURE HERE IS OF THE AUTHOR'S FILE, never of the smaller copy that is drawn: `shown` alone is about the copy. The
 * names are the file's own, so a page draws them through `shownText`.
 */
import { z } from 'zod';
import { PREFILTER_REASONS } from './check-ids';
import { MANIFEST_ITEMS_MAX, PART_NAME_MAX } from './schema';

/** Moved whenever the same file would give another preview: an older one is made again. */
export const PREVIEW_VERSION = 1;
/** All its levels and its shapes for collision together, each as often as it stands. Our own guess at what a page draws well. */
export const PREVIEW_TRIANGLES_MAX = 200_000;
/** The longer side of a picture. Our own guess: a model fills a page, not a wall. */
export const PREVIEW_PICTURE_SIDE_MAX = 1_024;

const TYPES = { gltf: 'model/gltf+json', bin: 'application/octet-stream', webp: 'image/webp' } as const;
/** A file of a preview is called by the hash of its own bytes. Nothing else is a name of one, so no path is. */
const FILE_NAME = /^([0-9a-f]{64})\.(gltf|bin|webp)$/;
export function previewFileParts(name: string): { sha256: string; contentType: (typeof TYPES)[keyof typeof TYPES] } | null {
    const parts = FILE_NAME.exec(name);
    return parts && { sha256: parts[1]!, contentType: TYPES[parts[2] as keyof typeof TYPES] };
}

const count = z.int().min(0);
const point = z.tuple([z.number(), z.number(), z.number()]);
const bounds = z.strictObject({ low: point, high: point });
export type PreviewBounds = z.infer<typeof bounds>;
const fileName = z.string().regex(FILE_NAME);

export const previewListSchema = z.strictObject({
    state: z.literal('READY'),
    version: z.literal(PREVIEW_VERSION),
    /** The hash of the file it shows. */
    of: z.string().regex(/^[0-9a-f]{64}$/),
    /** The one of them that is opened; it names the others. */
    open: fileName,
    files: z.array(z.strictObject({ name: fileName, bytes: count })).min(1),
    /** By how detailed they are, the finest first. A model without levels has one, 0. */
    levels: z.array(z.strictObject({ level: z.int().min(0).max(15), triangles: count, bounds })).min(1),
    /** Null where the file holds no shape for collision. */
    collision: z.strictObject({ triangles: count }).nullable(),
    materials: z.array(z.string().min(1).max(PART_NAME_MAX)).max(MANIFEST_ITEMS_MAX),
    /** How many more materials there are than are named. */
    materialsUnnamed: count,
    shown: z.strictObject({
        triangles: count,
        /** Pictures made smaller, and pictures that could not be shown at all. */
        picturesSmaller: count,
        picturesLeftOut: count,
        /** Materials that are drawn plainer than they are. */
        materialsPlainer: count,
        /** Materials some small part of which is drawn without them: a model of more parts than are drawn one by one. */
        materialsGathered: count,
        /** Parts made of lines or points, as often as they stand: not drawn, and in no figure. */
        partsNotDrawn: count,
        /** Animations, which are not played, and meshes that can change shape, which are shown as they are at rest. */
        animations: count,
        shapes: count,
    }),
});
export type PreviewList = z.infer<typeof previewListSchema>;

/** Why there is no picture of a file. Every one is worded on the page. */
export const PREVIEW_REASONS = [...PREFILTER_REASONS, 'NOTHING_IN_IT', 'PACKED_NOT_READ', 'NOT_READABLE', 'FILE_MISSING', 'FILE_CHANGED', 'TOOK_TOO_LONG', 'TOO_MUCH_MEMORY', 'CHECK_BROKE', 'NO_ROOM', 'NOT_KEPT'] as const;
export type PreviewReason = (typeof PREVIEW_REASONS)[number];
const reason = z.enum(PREVIEW_REASONS);
export const isPreviewReason = (code: string): code is PreviewReason => (PREVIEW_REASONS as readonly string[]).includes(code);

/** Kept in place of a list, so that the page can say why; the next one who asks has it tried again. */
export const previewFailureSchema = z.strictObject({ state: z.literal('FAILED'), version: z.literal(PREVIEW_VERSION), reason, at: z.iso.datetime() });
export type PreviewFailure = z.infer<typeof previewFailureSchema>;
export const previewRecordSchema = z.discriminatedUnion('state', [previewListSchema, previewFailureSchema]);

/** What the worker answers: the list of the files it wrote, or why there are none. */
export const madePreviewSchema = z.discriminatedUnion('ok', [z.strictObject({ ok: z.literal(true), list: previewListSchema }), z.strictObject({ ok: z.literal(false), reason })]);
export type MadePreview = z.infer<typeof madePreviewSchema>;

/** Whether what is drawn is less than the file holds: then the page says so. */
export const isSimplified = ({ levels, collision, shown: { triangles, ...less } }: PreviewList): boolean => Object.values(less).some((n) => n > 0) || triangles < levels.reduce((n, l) => n + l.triangles, collision?.triangles ?? 0);

/** One file of a version, as the page is told of it. */
export type PreviewView = { readonly path: string; readonly role: string; readonly sha256: string } & ({ readonly preview: 'NONE' } | { readonly preview: 'FAILED'; readonly reason: PreviewReason; readonly at: string } | { readonly preview: 'READY'; readonly list: Omit<PreviewList, 'files' | 'state' | 'version' | 'of'>; readonly simplified: boolean });
