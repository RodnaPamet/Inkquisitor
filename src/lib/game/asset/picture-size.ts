/**
 * HOW LARGE A PICTURE SAYS IT IS, from its first bytes (Phase 14.1): PNG, JPEG, WebP and KTX2, the four a GLB may hold. A
 * picture of a few megabytes can unpack to many gigabytes, so this is asked before anything unpacks one. Pure.
 */
export type PictureType = 'PNG' | 'JPEG' | 'WEBP' | 'KTX2';
export interface PictureSize {
    readonly type: PictureType;
    readonly width: number;
    readonly height: number;
}
/** Bytes of one picture, from `at` in it; fewer than asked for at its end. */
export type PictureBytes = (at: number, length: number) => Uint8Array;

/** How far into a JPEG its size is looked for: a camera's notes and a colour profile stand before it. */
const JPEG_SEGMENTS_MAX = 200;
const KTX2 = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const viewOf = (b: Uint8Array): DataView => new DataView(b.buffer, b.byteOffset, b.byteLength);
const starts = (b: Uint8Array, mark: readonly number[], at = 0): boolean => b.length >= at + mark.length && mark.every((x, i) => b[at + i] === x);
const ascii = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));

function jpegSize(read: PictureBytes): { width: number; height: number } | null {
    let at = 2;
    for (let n = 0; n < JPEG_SEGMENTS_MAX; n++) {
        const b = read(at, 9);
        if (b.length < 9 || b[0] !== 0xff) return null;
        const mark = b[1]!;
        if (mark === 0xff) {
            at += 1; // filling between two segments
            continue;
        }
        // Every start of a frame holds the size: C0 to CF, but for the tables C4 and CC and the reserved C8.
        if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) return { height: viewOf(b).getUint16(5), width: viewOf(b).getUint16(7) };
        const length = viewOf(b).getUint16(2);
        if (length < 2) return null;
        at += 2 + length;
    }
    return null;
}

function webpSize(b: Uint8Array): { width: number; height: number } | null {
    const v = viewOf(b);
    if (starts(b, ascii('VP8X'), 12)) return { width: (v.getUint32(24, true) & 0xffffff) + 1, height: ((v.getUint16(27, true) | (b[29]! << 16)) >>> 0) + 1 };
    if (starts(b, ascii('VP8L'), 12)) return { width: (v.getUint32(21, true) & 0x3fff) + 1, height: ((v.getUint32(21, true) >>> 14) & 0x3fff) + 1 };
    if (starts(b, ascii('VP8 '), 12)) return { width: v.getUint16(26, true) & 0x3fff, height: v.getUint16(28, true) & 0x3fff };
    return null;
}

/** Null where these are the first bytes of none of the four. */
export function pictureSize(read: PictureBytes): PictureSize | null {
    const head = read(0, 32);
    if (head.length < 30) return null;
    const v = viewOf(head);
    if (starts(head, PNG) && starts(head, ascii('IHDR'), 12)) return { type: 'PNG', width: v.getUint32(16), height: v.getUint32(20) };
    if (starts(head, KTX2)) return { type: 'KTX2', width: v.getUint32(20, true), height: v.getUint32(24, true) };
    if (starts(head, [0xff, 0xd8, 0xff])) {
        const size = jpegSize(read);
        return size && { type: 'JPEG', ...size };
    }
    if (starts(head, ascii('RIFF')) && starts(head, ascii('WEBP'), 8)) {
        const size = webpSize(head);
        return size && { type: 'WEBP', ...size };
    }
    return null;
}
