/**
 * WHAT A LOOSE PICTURE OR A SKY CLAIMS, FROM ITS FIRST BYTES (Phase 14.6): asked before anything else is done with the
 * file, as `prefilter.ts` is asked of a GLB. Nothing is unpacked here, so a file of a few megabytes that would unpack to
 * many gigabytes is refused by the size it states. Pure.
 *
 *   png, jpg   `picture-size.ts`'s reading, and the bytes have to be what the name says
 *   hdr        Radiance RGBE: the `#?` line, `FORMAT=32-bit_rle_rgbe` (or `xyze`), and the line of its size
 *   exr        OpenEXR: the magic number, version 2, one plain flat picture (no deep data, not several parts), and its
 *              `dataWindow`. The header is read attribute by attribute, each within its own stated length
 *
 * The same three refusals a GLB's pictures get: FILE_TOO_LARGE, PICTURE_TOO_LARGE (a side past the limit, or more pixels
 * than may be held), PICTURE_UNREADABLE (anything else). Never the file's own text in an answer.
 */
import type { PrefilterReason } from '../check-ids';
import { pictureSize } from '../picture-size';
import { PICTURE_BYTES_MAX, type ByteSource } from '../prefilter';
import type { IntakeFormat } from './kinds';

export type LooseType = 'PNG' | 'JPEG' | 'HDR' | 'EXR';
export interface LoosePicture {
    readonly type: LooseType;
    readonly width: number;
    readonly height: number;
}
export type PreRead = { ok: true; picture: LoosePicture } | { ok: false; reason: PrefilterReason; found: number | null };
export interface LooseBounds {
    readonly bytes: number;
    readonly pictureSide: number;
}

/** A Radiance header is a few lines of text; a real one is well under this. */
export const HDR_HEADER_BYTES_MAX = 4_096;
/** An OpenEXR header with every channel and attribute a renderer writes. */
export const EXR_HEADER_BYTES_MAX = 64 * 1024;
const EXR_ATTRIBUTES_MAX = 256;
const EXR_NAME_MAX = 255;
const EXR_NOT_PLAIN = 0x800 | 0x1000; // deep data; several parts

const no = (reason: PrefilterReason, found: number | null = null): PreRead => ({ ok: false, reason, found });
const text = (b: Uint8Array): string => Array.from(b, (c) => String.fromCharCode(c)).join('');

function hdrSize(file: ByteSource): { width: number; height: number } | null {
    const lines = text(file.read(0, HDR_HEADER_BYTES_MAX)).split('\n');
    if (lines[0] !== '#?RADIANCE' && lines[0] !== '#?RGBE') return null;
    const end = lines.indexOf('', 1);
    // The line after the empty one has to be whole, so another line break stands behind it.
    if (end < 0 || end + 2 >= lines.length) return null;
    if (!lines.slice(1, end).some((l) => l === 'FORMAT=32-bit_rle_rgbe' || l === 'FORMAT=32-bit_rle_xyze')) return null;
    const size = /^[-+]([XY]) (\d{1,9}) [-+]([XY]) (\d{1,9})$/.exec(lines[end + 1]!);
    if (!size || size[1] === size[3]) return null;
    const [first, second] = [Number(size[2]), Number(size[4])];
    return size[1] === 'Y' ? { height: first, width: second } : { width: first, height: second };
}

function exrSize(file: ByteSource): { width: number; height: number } | null {
    const head = file.read(0, EXR_HEADER_BYTES_MAX);
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
    if (head.length < 12 || view.getUint32(0, true) !== 0x01312f76) return null;
    const version = view.getUint32(4, true);
    if ((version & 0xff) !== 2 || (version & EXR_NOT_PLAIN) !== 0) return null;
    let at = 8;
    /** A name up to its zero; null where none ends within its bound. */
    const name = (): string | null => {
        const from = at;
        while (at < head.length && head[at] !== 0 && at - from <= EXR_NAME_MAX) at++;
        if (at >= head.length || head[at] !== 0) return null;
        return text(head.subarray(from, at++));
    };
    for (let n = 0; n < EXR_ATTRIBUTES_MAX; n++) {
        const attribute = name();
        if (attribute === null || attribute === '') return null; // the header ended, and said no size
        const type = name();
        if (type === null || at + 4 > head.length) return null;
        const length = view.getInt32(at, true);
        at += 4;
        if (length < 0 || at + length > head.length) return null;
        if (attribute === 'dataWindow') {
            if (type !== 'box2i' || length !== 16) return null;
            const [xMin, yMin, xMax, yMax] = [0, 4, 8, 12].map((o) => view.getInt32(at + o, true)) as [number, number, number, number];
            return { width: xMax - xMin + 1, height: yMax - yMin + 1 };
        }
        at += length;
    }
    return null;
}

const TYPE_OF: Readonly<Record<Exclude<IntakeFormat, 'glb'>, LooseType>> = { png: 'PNG', jpg: 'JPEG', hdr: 'HDR', exr: 'EXR' };

/** What a file kept as `format` says of itself, or why it is not taken. */
export function preReadLoose(file: ByteSource, format: Exclude<IntakeFormat, 'glb'>, bounds: LooseBounds): PreRead {
    if (file.size > bounds.bytes) return no('FILE_TOO_LARGE', file.size);
    const type = TYPE_OF[format];
    let size: { width: number; height: number } | null;
    if (format === 'hdr') size = hdrSize(file);
    else if (format === 'exr') size = exrSize(file);
    else {
        const read = pictureSize((at, length) => file.read(at, length));
        // The bytes say what it is: a JPEG named `.png` is not taken as either.
        size = read?.type === type ? read : null;
    }
    if (!size || !Number.isSafeInteger(size.width) || !Number.isSafeInteger(size.height) || size.width < 1 || size.height < 1) return no('PICTURE_UNREADABLE');
    const side = Math.max(size.width, size.height);
    if (side > bounds.pictureSide) return no('PICTURE_TOO_LARGE', side);
    if (size.width * size.height * 4 > PICTURE_BYTES_MAX) return no('PICTURE_TOO_LARGE', side);
    return { ok: true, picture: { type, width: size.width, height: size.height } };
}
