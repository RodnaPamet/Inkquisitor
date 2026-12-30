/**
 * AN ERRAND OF THE ASSETS PAGE (Phase 14.6), as the page and the tool host both read it: a folder to be listed, the free
 * library to be searched, or something of it to be brought in. Pure and client-safe; the store is `errands.ts`.
 */
import { z } from 'zod';
import { ASKED_ROLES } from '../vocabulary';
import { FOLDER_DEPTH_MAX, FOLDER_FILES_MAX } from './kinds';
import { LIBRARY_ID, LIBRARY_KINDS, LIBRARY_SIZES, LIBRARY_WORD_MAX } from '../library/words';

export { FOLDER_DEPTH_MAX, FOLDER_FILES_MAX };
/** A listed file's name, as long as a list holds one. Six folders deep a name may be longer: it is then cut, and refused. */
export const FOLDER_NAME_MAX = 1_024;
export const FOLDER_NAME_SHOWN_MAX = 512;
export const ERRAND_ID = /^[0-9a-f]{32}$/;
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const id = z.string().regex(/^[a-z0-9]{8,64}$/);

export const errandAskSchema = z.discriminatedUnion('do', [
    /** By a typed path where there is no shell, by the dialog's handle where there is one. */
    z.strictObject({ do: z.literal('FOLDER'), path: z.string().min(1).max(4_096).nullable(), handle: z.string().regex(/^[0-9a-f]{64}$/).nullable() }),
    z.strictObject({ do: z.literal('LIBRARY_SEARCH'), kind: z.enum(LIBRARY_KINDS), word: z.string().max(LIBRARY_WORD_MAX) }),
    z.strictObject({ do: z.literal('LIBRARY_BRING'), assetId: id, kind: z.enum(LIBRARY_KINDS), id: z.string().regex(LIBRARY_ID), size: z.enum(LIBRARY_SIZES) }),
]);
export type ErrandAsk = z.infer<typeof errandAskSchema>;

/** Where the same bytes already are in this game. */
const heldAt = z.strictObject({ assetId: id, key: z.string().max(64), version: z.int().min(1), path: z.string().max(512) });
export const folderFileSchema = z.strictObject({
    /** Inside the folder, with `/` between its parts. A name on the author's own disk: drawn as text. */
    name: z.string().min(1).max(FOLDER_NAME_MAX),
    bytes: z.int().min(0),
    is: z.enum(['MODEL', 'TEXTURE', 'SKY']).nullable(),
    /** Why it is not taken, by a code the page words; null for one that may be. */
    refused: z.string().regex(/^[A-Z][A-Z_]{0,63}$/).nullable(),
    /** Of what would be kept (of a `.gltf`, the GLB made of it). Null: refused, or past what one list hashes. */
    sha256: sha256.nullable(),
    heldAt: heldAt.nullable(),
    /** An asset called as this file is: "a new version of …" is offered, and never done alone. */
    match: z.strictObject({ assetId: id, key: z.string().max(64) }).nullable(),
});
export type FolderFile = z.infer<typeof folderFileSchema>;

const libraryItem = z.strictObject({ library: z.literal('POLYHAVEN'), id: z.string().regex(LIBRARY_ID), kind: z.enum(LIBRARY_KINDS), title: z.string().max(200), makers: z.array(z.string().max(200)).max(16), page: z.string().max(200), licence: z.string().max(64) });

export const errandResultSchema = z.discriminatedUnion('of', [
    z.strictObject({
        of: z.literal('FOLDER'),
        /** The folder as the host found it: what a confirmation's paths are made from. Never sent to the page. */
        root: z.string().min(1).max(4_096),
        files: z.array(folderFileSchema).max(FOLDER_FILES_MAX),
        /** More files than are listed. */
        cut: z.boolean(),
        /** The game has more versions than were read: a file not found among them may still be here. */
        heldCut: z.boolean(),
    }),
    z.strictObject({ of: z.literal('LIBRARY_SEARCH'), items: z.array(libraryItem).max(100), found: z.int().min(0) }),
    z.strictObject({ of: z.literal('LIBRARY_BRING'), outcome: z.string().regex(/^[A-Z][A-Z_]{0,63}$/), missing: z.array(z.string().regex(/^[A-Z_]{1,32}$/)).max(8) }),
]);
export type ErrandResult = z.infer<typeof errandResultSchema>;

export const errandSchema = z.strictObject({
    askedById: id,
    askedAt: z.int().min(0),
    state: z.enum(['WAITING', 'DONE', 'REFUSED']),
    reason: z.string().regex(/^[A-Z][A-Z_]{0,63}$/).nullable(),
    ask: errandAskSchema,
    result: errandResultSchema.nullable(),
});
export type Errand = z.infer<typeof errandSchema>;

/** What a confirmation of a folder's list says: which files, each for which asset and as what, and where they all came from. */
export const folderConfirmSchema = z.strictObject({
    files: z.array(z.strictObject({ index: z.int().min(0).max(FOLDER_FILES_MAX - 1), assetId: id, role: z.enum(ASKED_ROLES) })).min(1).max(FOLDER_FILES_MAX),
    licence: z.string().max(64).nullable(),
    author: z.string().min(1).max(200).nullable(),
    sourceUrl: z.string().max(2_000).nullable(),
    obtainedAt: z.iso.date(),
});

/** A listed file's full path: the folder as the host found it, and the name it listed there, joined as that system joins. */
export function fileUnder(root: string, name: string): string {
    const windows = /^[A-Za-z]:\\/.test(root) || root.startsWith('\\\\');
    const separator = windows ? '\\' : '/';
    return `${root.endsWith(separator) ? root : root + separator}${windows ? name.split('/').join('\\') : name}`;
}
