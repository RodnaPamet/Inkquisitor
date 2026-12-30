/**
 * A `.gltf` WITH ITS SIDE FILES, PACKED INTO ONE GLB (Phase 14.6): what a library and many exporters hand out. Nothing here
 * judges the model: the GLB that comes of it is read by `prefilterGlb` like any other, and that refuses whatever still
 * points outside itself. Pure but for the reader it is given; `sideFileReader` is the disk's.
 *
 * EVERY `uri` IS CHECKED TO STAY IN THE FOLDER OF THE `.gltf`, twice: as text here (percent-decoded once; a `.` part, which
 * names the folder it stands in, dropped; no scheme, no drive, no backslash, no `..`, nothing absolute: `projectPathProblem`), and on the disk by `readProjectFile`, which
 * follows no link that leads out and opens the file once. `data:` is taken only as `;base64,`: any other spelling is a
 * path to some readers. A side file is read at most once, however often it is named.
 *
 * The buffers become one, each on a boundary of four bytes, and every view is moved to its new place; a picture that was a
 * file becomes a view at the end, with the type its own bytes say.
 */
import { projectPathProblem } from '@/lib/tools/path-text';
import { readProjectFile } from '@/lib/tools/paths';
import { pictureSize, type PictureType } from '../picture-size';
import { JSON_BYTES_MAX } from '../prefilter';
import { parseStrictJson } from '../strict-json';

export type PackRefusal = 'NOT_GLB' | 'JSON_TOO_LARGE' | 'JSON_NOT_STRICT' | 'NESTED_TOO_DEEP' | 'SHAPE_WRONG' | 'FILE_TOO_LARGE' | 'PICTURE_UNREADABLE' | 'GLTF_LEAVES_FOLDER' | 'GLTF_SIDE_FILE_MISSING';
export type Packed = { ok: true; glb: Buffer; sideFiles: number } | { ok: false; reason: PackRefusal };
/** A side file's bytes, or why not. `relative` has been checked as text already. */
export type SideFileReader = (relative: string, maxBytes: number) => Promise<Buffer | 'LEAVES' | 'MISSING' | 'TOO_LARGE'>;

/** More buffers or pictures than this describe no model a person made. */
export const GLTF_SIDE_FILES_MAX = 1_024;

type Json = Record<string, unknown>;
class Refused extends Error {
    constructor(readonly reason: PackRefusal) {
        super(reason);
    }
}
const isObject = (v: unknown): v is Json => v !== null && typeof v === 'object' && !Array.isArray(v);
const listOf = (v: unknown): Json[] => {
    if (v === undefined) return [];
    if (!Array.isArray(v) || !v.every(isObject)) throw new Refused('SHAPE_WRONG');
    return v as Json[];
};
const MIME: Readonly<Record<PictureType, string>> = { PNG: 'image/png', JPEG: 'image/jpeg', WEBP: 'image/webp', KTX2: 'image/ktx2' };
const BASE64 = /^data:[^;,]*;base64,([A-Za-z0-9+/]*={0,2})$/;

/** The place a `uri` names beside the `.gltf`, or null: it is no plain path that stays there. */
export function sidePathOf(uri: string): string | null {
    let decoded: string;
    try {
        decoded = decodeURIComponent(uri);
    } catch {
        return null;
    }
    // A scheme, a drive, a second layer of escapes or a question to a server: none of them names a file beside this one.
    if (/[:%?#]/.test(decoded)) return null;
    // `./a.bin` and `a/./b.bin` are the file beside this one, said the long way: some exporters write it so. `..` is never dropped.
    const plain = decoded.split('/').filter((part) => part !== '.').join('/');
    return projectPathProblem(plain) === null ? plain : null;
}

export async function packGltf(gltf: Uint8Array, read: SideFileReader, maxBytes: number): Promise<Packed> {
    try {
        if (gltf.length > JSON_BYTES_MAX) throw new Refused('JSON_TOO_LARGE');
        const parsed = parseStrictJson(gltf);
        if (!parsed.ok) throw new Refused(parsed.problem);
        if (!isObject(parsed.value) || !isObject(parsed.value.asset)) throw new Refused('NOT_GLB');
        const document = parsed.value;
        const [buffers, views, images] = [listOf(document.buffers), listOf(document.bufferViews), listOf(document.images)];
        if (buffers.length + images.length > GLTF_SIDE_FILES_MAX) throw new Refused('SHAPE_WRONG');

        const parts: Buffer[] = [];
        let length = 0;
        const add = (bytes: Buffer): number => {
            const at = length;
            const padding = (4 - (bytes.length % 4)) % 4;
            length += bytes.length + padding;
            if (length > maxBytes) throw new Refused('FILE_TOO_LARGE');
            parts.push(bytes, Buffer.alloc(padding));
            return at;
        };
        const files = new Map<string, Buffer>();
        const bytesOf = async (uri: unknown): Promise<Buffer> => {
            if (typeof uri !== 'string') throw new Refused('SHAPE_WRONG');
            const inline = BASE64.exec(uri);
            if (inline) return Buffer.from(inline[1]!, 'base64');
            const relative = uri.startsWith('data:') ? null : sidePathOf(uri);
            if (relative === null) throw new Refused('GLTF_LEAVES_FOLDER');
            const had = files.get(relative);
            if (had) return had;
            const got = await read(relative, maxBytes - length);
            if (got === 'LEAVES') throw new Refused('GLTF_LEAVES_FOLDER');
            if (got === 'MISSING') throw new Refused('GLTF_SIDE_FILE_MISSING');
            if (got === 'TOO_LARGE') throw new Refused('FILE_TOO_LARGE');
            files.set(relative, got);
            return got;
        };

        const movedTo: number[] = [];
        for (const buffer of buffers) {
            const bytes = await bytesOf(buffer.uri);
            if (typeof buffer.byteLength !== 'number' || !Number.isSafeInteger(buffer.byteLength) || buffer.byteLength < 0 || buffer.byteLength > bytes.length) throw new Refused('SHAPE_WRONG');
            movedTo.push(add(bytes.subarray(0, buffer.byteLength)));
        }
        for (const view of views) {
            const from = view.buffer;
            if (typeof from !== 'number' || !Number.isInteger(from) || from < 0 || from >= movedTo.length) throw new Refused('SHAPE_WRONG');
            const offset = view.byteOffset ?? 0;
            if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0) throw new Refused('SHAPE_WRONG');
            view.buffer = 0;
            view.byteOffset = movedTo[from]! + offset;
        }
        for (const image of images) {
            if (image.uri === undefined) continue;
            const bytes = await bytesOf(image.uri);
            const type = pictureSize((at, n) => bytes.subarray(at, at + n))?.type;
            if (!type) throw new Refused('PICTURE_UNREADABLE');
            const byteOffset = add(bytes);
            delete image.uri;
            image.bufferView = views.length;
            image.mimeType = MIME[type];
            views.push({ buffer: 0, byteOffset, byteLength: bytes.length });
        }
        if (views.length > 0) document.bufferViews = views;
        if (length > 0) document.buffers = [{ byteLength: length }];
        else delete document.buffers;

        const json = Buffer.from(JSON.stringify(document), 'utf8');
        const jsonPadding = Buffer.alloc((4 - (json.length % 4)) % 4, 0x20);
        const chunks = [json, jsonPadding];
        const head = Buffer.alloc(20);
        const binary = length > 0 ? Buffer.alloc(8) : Buffer.alloc(0);
        const total = 20 + json.length + jsonPadding.length + binary.length + length;
        if (total > maxBytes) throw new Refused('FILE_TOO_LARGE');
        head.writeUInt32LE(0x46546c67, 0); // glTF
        head.writeUInt32LE(2, 4);
        head.writeUInt32LE(total, 8);
        head.writeUInt32LE(json.length + jsonPadding.length, 12);
        head.writeUInt32LE(0x4e4f534a, 16); // JSON
        if (length > 0) {
            binary.writeUInt32LE(length, 0);
            binary.writeUInt32LE(0x004e4942, 4); // BIN
        }
        return { ok: true, glb: Buffer.concat([head, ...chunks, binary, ...parts], total), sideFiles: files.size };
    } catch (err) {
        if (err instanceof Refused) return { ok: false, reason: err.reason };
        throw err;
    }
}

/** The disk's reader, for the folder the `.gltf` lies in. */
export const sideFileReader =
    (folder: string): SideFileReader =>
    async (relative, maxBytes) => {
        const got = await readProjectFile(folder, relative, { maxBytes: Math.max(maxBytes, 0) });
        if (got.ok) return got.value.bytes;
        if (got.error.code === 'TOO_LARGE') return 'TOO_LARGE';
        return got.error.code === 'PATH_REFUSED' ? 'LEAVES' : 'MISSING';
    };
