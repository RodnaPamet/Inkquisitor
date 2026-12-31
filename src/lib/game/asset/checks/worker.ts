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

export interface HeldFile {
    readonly path: string;
    readonly sha256: string;
}
export interface FileToMeasure extends HeldFile {
    readonly bounds: PrefilterBounds;
    /** Of a file that is one level of detail: the model it was made from (14.4). Null: there is none beside it. */
    readonly against?: HeldFile | null;
}

/** What is made of it, where only a preview has a place to be written. */
export interface FileToShow extends FileToMeasure {
    readonly folder: string;
}

type Opened = { bytes: Uint8Array } | { no: { reason: Extract<Measured, { ok: false }>['reason']; found: number | null; about: string | null } };
function opened({ path, sha256 }: HeldFile, bounds: PrefilterBounds): Opened {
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

export async function measureFile({ bounds, against, ...held }: FileToMeasure): Promise<Measured> {
    const file = opened(held, bounds);
    if ('no' in file) return notMeasured(file.no.reason, file.no.found, file.no.about);
    // What is wrong with the other file is said where that one is measured.
    const model = against && opened(against, bounds);
    return measureGlb(file.bytes, model && 'bytes' in model ? model.bytes : against === undefined ? undefined : null);
}
export async function showFile({ bounds, folder, ...held }: FileToShow): Promise<MadePreview> {
    const file = opened(held, bounds);
    if ('bytes' in file) return makePreview(file.bytes, held.sha256, folder);
    return { ok: false, reason: isPreviewReason(file.no.reason) ? file.no.reason : 'NOT_READABLE' };
}
