/**
 * A COVER IMAGE, read by its bytes (Phase 6.2, D39): JPEG or PNG, decided by the magic bytes and never by the file's
 * name or the browser's content type, and its pixel dimensions read from the format's own header (a PNG's IHDR, a
 * JPEG's first start-of-frame marker). Nothing here decodes the image: the bytes are stored (sealed) and handed to
 * the EPUB writer as they came. Anything else is refused with a reason.
 *
 * Bounds: at most `COVER_MAX_BYTES` (the route's bounded read enforces it first) and at most
 * `COVER_MAX_EDGE_PX` on a side (a header claiming more is refused: no store wants it and a reader would choke).
 */

export type CoverMediaType = 'image/jpeg' | 'image/png';

export const COVER_MAX_EDGE_PX = 20_000;

export type CoverRefusal = 'COVER_NOT_AN_IMAGE' | 'COVER_UNREADABLE' | 'COVER_TOO_LARGE_DIMENSIONS';

export type CoverSniff = { ok: true; mediaType: CoverMediaType; width: number; height: number } | { ok: false; reason: CoverRefusal };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function sized(mediaType: CoverMediaType, width: number, height: number): CoverSniff {
    if (!(width > 0 && height > 0)) return { ok: false, reason: 'COVER_UNREADABLE' };
    if (width > COVER_MAX_EDGE_PX || height > COVER_MAX_EDGE_PX) return { ok: false, reason: 'COVER_TOO_LARGE_DIMENSIONS' };
    return { ok: true, mediaType, width, height };
}

function png(b: Uint8Array): CoverSniff {
    // Signature, then the first chunk must be IHDR (length 13): width and height big-endian at 16 and 20.
    if (b.length < 33) return { ok: false, reason: 'COVER_UNREADABLE' };
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (dv.getUint32(8) !== 13 || String.fromCharCode(b[12], b[13], b[14], b[15]) !== 'IHDR') return { ok: false, reason: 'COVER_UNREADABLE' };
    return sized('image/png', dv.getUint32(16), dv.getUint32(20));
}

/** Start-of-frame markers that carry dimensions (SOF0..SOF15 but DHT C4, JPG C8 and DAC CC). */
function isSof(marker: number): boolean {
    return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}

function jpeg(b: Uint8Array): CoverSniff {
    let i = 2;
    // Walk the segments to the first frame header; each step moves forward, so the walk ends.
    while (i + 4 <= b.length) {
        if (b[i] !== 0xff) return { ok: false, reason: 'COVER_UNREADABLE' };
        const marker = b[i + 1];
        if (marker === 0xff) {
            i++; // fill byte
            continue;
        }
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
            i += 2; // a marker without a length
            continue;
        }
        if (marker === 0xd9 || marker === 0xda) return { ok: false, reason: 'COVER_UNREADABLE' }; // end, or scan data before any frame
        const length = (b[i + 2] << 8) | b[i + 3];
        if (length < 2) return { ok: false, reason: 'COVER_UNREADABLE' };
        if (isSof(marker)) {
            if (i + 9 > b.length || length < 7) return { ok: false, reason: 'COVER_UNREADABLE' };
            const height = (b[i + 5] << 8) | b[i + 6];
            const width = (b[i + 7] << 8) | b[i + 8];
            return sized('image/jpeg', width, height);
        }
        i += 2 + length;
    }
    return { ok: false, reason: 'COVER_UNREADABLE' };
}

export function sniffCover(bytes: Uint8Array): CoverSniff {
    if (bytes.length >= 8 && PNG_SIGNATURE.every((v, i) => bytes[i] === v)) return png(bytes);
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return jpeg(bytes);
    return { ok: false, reason: 'COVER_NOT_AN_IMAGE' };
}
