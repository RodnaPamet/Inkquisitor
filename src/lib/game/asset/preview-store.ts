/**
 * WHERE PREVIEWS LIE (Phase 14.5): `<app data>/projects/<projectId>/previews/<hash of the file shown>/`, beside the blobs
 * and not among them: a version's files are what an approval is for, and a preview is made from one and can be made again.
 * So a backup leaves this folder out (11.6), and the purges of a game and of a workspace take it with the rest.
 *
 *     preview.json          the list of its files (`preview-list.ts`), or why there is none
 *     <hash>.gltf .bin .webp
 *
 * THE TOOL HOST WRITES here (`preview-keep.ts`), a whole folder at a time. THE WEB SERVER READS here, and only through
 * `readPreviewFile`: a name that is on the list, opened once, no link followed, and handed on only while its bytes are the
 * ones it is named by. NOT ENCRYPTED, as the files it was made from are not. Node only.
 */
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import path from 'node:path';
import { projectDataFolder } from '@/lib/tools/app-data';
import { sha256Of } from '@/lib/tools/command';
import { previewFileParts, previewRecordSchema, type PreviewFailure, type PreviewList } from './preview-list';

export const PREVIEW_RECORD = 'preview.json';
/** Room for a list of the longest names there are. */
const RECORD_BYTES_MAX = 4 * 1024 * 1024;
const SHA256 = /^[0-9a-f]{64}$/;

export const previewsOf = (appData: string, bookId: string): string => path.join(projectDataFolder(appData, bookId), 'previews');
export function previewFolder(appData: string, bookId: string, sha256: string): string {
    if (!SHA256.test(sha256)) throw new Error('not a hash');
    return path.join(previewsOf(appData, bookId), sha256);
}

/** A file's bytes, opened once; null when it is not there, is no file, or is larger than it is said to be. */
async function bytesAt(file: string, most: number): Promise<Buffer | null> {
    let from;
    try {
        from = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    } catch {
        return null;
    }
    try {
        const at = await from.stat();
        return at.isFile() && at.size <= most ? await from.readFile() : null;
    } finally {
        await from.close();
    }
}

/** What is kept for one file: its preview's list, why there is none, or null: nobody asked, or another version of this application made it. */
export async function readPreviewRecord(appData: string, bookId: string, sha256: string): Promise<PreviewList | PreviewFailure | null> {
    const bytes = await bytesAt(path.join(previewFolder(appData, bookId, sha256), PREVIEW_RECORD), RECORD_BYTES_MAX);
    if (!bytes) return null;
    try {
        const read = previewRecordSchema.safeParse(JSON.parse(bytes.toString('utf8')));
        return read.success && (read.data.state === 'FAILED' || read.data.of === sha256) ? read.data : null;
    } catch {
        return null;
    }
}

/** One file of a preview, by a name on its list. Null for any other name, and for one whose bytes are not the ones it is named by. */
export async function readPreviewFile(appData: string, bookId: string, list: PreviewList, name: string): Promise<{ bytes: Buffer; contentType: string } | null> {
    const listed = list.files.find((f) => f.name === name);
    const parts = listed && previewFileParts(listed.name);
    if (!listed || !parts) return null;
    const bytes = await bytesAt(path.join(previewFolder(appData, bookId, list.of), listed.name), listed.bytes);
    return bytes && sha256Of(bytes) === parts.sha256 ? { bytes, contentType: parts.contentType } : null;
}

/** Whether every file of it is there, whole. */
export async function previewStands(appData: string, bookId: string, sha256: string): Promise<boolean> {
    const list = await readPreviewRecord(appData, bookId, sha256);
    if (list?.state !== 'READY') return false;
    for (const f of list.files) if (!(await readPreviewFile(appData, bookId, list, f.name))) return false;
    return true;
}
