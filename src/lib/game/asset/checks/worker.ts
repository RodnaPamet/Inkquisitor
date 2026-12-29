/**
 * ONE FILE OF A VERSION, FROM ITS BYTES TO ITS MEASURE (Phase 14.1) OR TO ITS PREVIEW (14.5): inside the checks' worker, and
 * nowhere else. The file is opened once; its claims are read before the whole of it is; and it is read on only while it is
 * still the file that was registered.
 */
import { closeSync, constants, openSync } from 'node:fs';
import { sha256Of } from '@/lib/tools/command';
import { openedFile } from '../opened-file';
import { prefilterGlb, type PrefilterBounds } from '../prefilter';
import { makePreview } from '../preview';
import { isPreviewReason, type MadePreview } from '../preview-list';
import { notMeasured, type Measured } from './facts';
import { measureGlb } from './measure';

export interface FileToMeasure {
    readonly path: string;
    readonly sha256: string;
    readonly bounds: PrefilterBounds;
}

/** What is made of it, where only a preview has a place to be written. */
export interface FileToShow extends FileToMeasure {
    readonly folder: string;
}

type Opened = { bytes: Uint8Array } | { no: { reason: Extract<Measured, { ok: false }>['reason']; found: number | null; about: string | null } };
function opened({ path, sha256, bounds }: FileToMeasure): Opened {
    const no = (reason: 'FILE_MISSING' | 'FILE_CHANGED'): Opened => ({ no: { reason, found: null, about: null } });
    let fd: number;
    try {
        fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    } catch {
        return no('FILE_MISSING');
    }
    try {
        const file = openedFile(fd);
        const claims = prefilterGlb(file, bounds);
        if (!claims.ok) return { no: claims };
        const bytes = file.read(0, file.size);
        return sha256Of(bytes) === sha256 ? { bytes } : no('FILE_CHANGED');
    } finally {
        closeSync(fd);
    }
}

export async function measureFile(of: FileToMeasure): Promise<Measured> {
    const file = opened(of);
    return 'no' in file ? notMeasured(file.no.reason, file.no.found, file.no.about) : measureGlb(file.bytes);
}
export async function showFile(of: FileToShow): Promise<MadePreview> {
    const file = opened(of);
    if ('bytes' in file) return makePreview(file.bytes, of.sha256, of.folder);
    return { ok: false, reason: isPreviewReason(file.no.reason) ? file.no.reason : 'NOT_READABLE' };
}
