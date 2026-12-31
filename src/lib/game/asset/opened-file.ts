/** A file that is open, as the reading of its claims takes it (Phase 14.1). Node only. */
import { fstatSync, readSync } from 'node:fs';
import type { ByteSource } from './prefilter';

/** An open file, a piece at a time. */
export function openedFile(fd: number): ByteSource {
    const size = fstatSync(fd).size;
    return {
        size,
        read(at, length) {
            const bytes = Buffer.alloc(Math.max(Math.min(length, size - at), 0));
            let have = 0;
            while (have < bytes.length) {
                const n = readSync(fd, bytes, have, bytes.length - have, at + have);
                if (n === 0) break;
                have += n;
            }
            return bytes.subarray(0, have);
        },
    };
}
