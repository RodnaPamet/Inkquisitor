/**
 * THE TOOL HOST PUTS A PREVIEW IN ITS PLACE (Phase 14.5; `preview-store.ts` says where, and is what the web server reads
 * with). It is made in a folder of its own and takes its name when it is finished, so nobody ever reads half of one; a file
 * that could not be shown leaves its reason there instead.
 */
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PREVIEW_VERSION, type MadePreview, type PreviewFailure, type PreviewList, type PreviewReason } from './preview-list';
import { PREVIEW_RECORD, previewFolder, previewsOf } from './preview-store';

/** No file is called so by its hash. */
const STAGING = 'staging';
const NO_ROOM: ReadonlySet<unknown> = new Set(['ENOSPC', 'EDQUOT']);

/** The tool host's: make the preview of one file in a folder of its own, and put it in its place. */
export async function keepPreview(appData: string, bookId: string, sha256: string, make: (folder: string) => Promise<MadePreview>, signal: AbortSignal): Promise<'READY' | PreviewReason> {
    const place = previewFolder(appData, bookId, sha256);
    const staged = path.join(previewsOf(appData, bookId), STAGING, randomUUID());
    const settle = async (record: PreviewList | PreviewFailure): Promise<void> => {
        await writeFile(path.join(staged, PREVIEW_RECORD), JSON.stringify(record), { flag: 'wx', mode: 0o600 });
        // What was there is an older one, a damaged one, or why it did not work the last time.
        await rm(place, { recursive: true, force: true });
        await rename(staged, place);
    };
    const failed = async (reason: PreviewReason): Promise<PreviewReason> => {
        await rm(staged, { recursive: true, force: true });
        await mkdir(staged, { recursive: true, mode: 0o700 });
        await settle({ state: 'FAILED', version: PREVIEW_VERSION, reason, at: new Date().toISOString() });
        return reason;
    };
    try {
        await mkdir(staged, { recursive: true, mode: 0o700 });
        const made = await make(staged);
        signal.throwIfAborted();
        if (!made.ok) return await failed(made.reason);
        await settle(made.list);
        return 'READY';
    } catch (err) {
        signal.throwIfAborted();
        return await failed(NO_ROOM.has((err as NodeJS.ErrnoException).code) ? 'NO_ROOM' : 'NOT_KEPT');
    } finally {
        await rm(staged, { recursive: true, force: true }).catch(() => undefined);
    }
}

/** What a host that died was still making, in every game. */
export async function clearPreviewStaging(appData: string): Promise<void> {
    const projects = path.join(appData, 'projects');
    const games = await readdir(projects, { withFileTypes: true }).catch(() => []);
    for (const game of games) if (game.isDirectory()) await rm(path.join(projects, game.name, 'previews', STAGING), { recursive: true, force: true });
}
