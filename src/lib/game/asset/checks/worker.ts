/**
 * ONE FILE OF A VERSION, FROM ITS BYTES TO ITS MEASURE (Phase 14.1): inside the checks' worker, and nowhere else. The file
 * is opened once; its claims are read before the whole of it is; and it is measured only while it is still the file that
 * was registered.
 */
import { closeSync, constants, openSync } from 'node:fs';
import { sha256Of } from '@/lib/tools/command';
import { openedFile } from '../opened-file';
import { prefilterGlb, type PrefilterBounds } from '../prefilter';
import { notMeasured, type Measured } from './facts';
import { measureGlb } from './measure';

export interface HeldFile {
    readonly path: string;
    readonly sha256: string;
}
export interface FileToMeasure extends HeldFile {
    readonly bounds: PrefilterBounds;
    /** Of a file that is one level of detail: the model it was made from (14.4). Null: there is none beside it. */
    readonly against?: HeldFile | null;
}

function bytesOf({ path, sha256 }: HeldFile, bounds: PrefilterBounds): Uint8Array | Measured {
    let fd: number;
    try {
        fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    } catch {
        return notMeasured('FILE_MISSING');
    }
    try {
        const file = openedFile(fd);
        const claims = prefilterGlb(file, bounds);
        if (!claims.ok) return notMeasured(claims.reason, claims.found, claims.about);
        const bytes = file.read(0, file.size);
        return sha256Of(bytes) === sha256 ? bytes : notMeasured('FILE_CHANGED');
    } finally {
        closeSync(fd);
    }
}

export async function measureFile({ bounds, against, ...file }: FileToMeasure): Promise<Measured> {
    const bytes = bytesOf(file, bounds);
    if (!(bytes instanceof Uint8Array)) return bytes;
    // What is wrong with the other file is said where that one is measured.
    const model = against && bytesOf(against, bounds);
    return measureGlb(bytes, model instanceof Uint8Array ? model : against === undefined ? undefined : null);
}
