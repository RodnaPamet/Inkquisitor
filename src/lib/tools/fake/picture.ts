/**
 * A small PNG for the fake tool's cameras (Phase 13.1): the size asked for and never one flat colour, so what checks a
 * picture has something true to check. Eight-bit grey, written here because nothing else in the application writes one.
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

/** A slope from dark to light; `turn` moves it, so two cameras do not see the same. */
export function fakePicture(width: number, height: number, turn: number): Buffer {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header.set([8, 0, 0, 0, 0], 8);
    const row = Buffer.alloc(1 + width); // the first byte is the row's filter: none
    for (let x = 0; x < width; x++) row[1 + x] = (Math.floor((x * 200) / width) + turn * 31) % 256;
    const rows = Buffer.concat(Array.from({ length: height }, () => row));
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
