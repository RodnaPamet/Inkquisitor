/**
 * A small PNG writer (from Phase 13.1's fake tool, shared since 14.1): eight-bit grey or colour, no filter, no metadata.
 * Two things of ours draw pictures: the fake tool's cameras and the normal-map fixture.
 */
import { crc32, deflateSync } from 'node:zlib';

const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(8 + body.length);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), 4 + body.length);
    return out;
};

/**
 * `channels` 1 is grey and 3 is colour; `pixel` fills one pixel's bytes. `packed: false` stores the pixels unpacked, so the
 * bytes are the same whatever version of zlib writes them: for a file whose hash a test holds.
 */
export function encodePng(width: number, height: number, channels: 1 | 3, pixel: (x: number, y: number) => readonly number[], { packed = true }: { packed?: boolean } = {}): Buffer {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header.set([8, channels === 1 ? 0 : 2, 0, 0, 0], 8);
    const stride = 1 + width * channels; // the first byte of a row is its filter: none
    const rows = Buffer.alloc(stride * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows.set(pixel(x, y), y * stride + 1 + x * channels);
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', header),
        chunk('IDAT', packed ? deflateSync(rows) : deflateSync(rows, { level: 0 })),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}
