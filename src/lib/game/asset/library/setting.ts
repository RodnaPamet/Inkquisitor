/**
 * WHETHER THIS COMPUTER MAY ASK THE FREE LIBRARY (Phase 14.6), for one workspace: `<app data>/libraries/<workspaceId>.json`.
 * Off until somebody turns it on, and anything that cannot be read is off. A setting of this computer and not a row of the
 * database, because it says whether THIS machine may ask a server on the internet. It holds a yes or a no and nothing of
 * the author's; the workspace's purge leaves the small file, which names an id alone. Node only; it asks no server.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

const WORKSPACE_ID = /^[a-z0-9]{8,64}$/;

const settingFile = (appData: string, workspaceId: string): string => {
    if (!WORKSPACE_ID.test(workspaceId)) throw new Error('not a workspace id');
    return path.join(appData, 'libraries', `${workspaceId}.json`);
};
const settingSchema = z.strictObject({ POLYHAVEN: z.boolean() });

/** Whether this workspace, on this computer, turned the library on. Anything that cannot be read is off. */
export async function libraryIsOn(appData: string, workspaceId: string): Promise<boolean> {
    try {
        return settingSchema.parse(JSON.parse(await readFile(settingFile(appData, workspaceId), 'utf8'))).POLYHAVEN;
    } catch {
        return false;
    }
}
/** A setting of this computer: it says whether THIS machine may ask a server on the internet, so it is kept on its disk. */
export async function setLibraryOn(appData: string, workspaceId: string, on: boolean): Promise<void> {
    const file = settingFile(appData, workspaceId);
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    await writeFile(`${file}.new`, JSON.stringify({ POLYHAVEN: on }), { mode: 0o600 });
    await rename(`${file}.new`, file);
}
