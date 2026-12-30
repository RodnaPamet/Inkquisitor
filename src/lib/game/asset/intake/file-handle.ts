/**
 * A ONE-USE HANDLE TO A FILE OR A FOLDER THE AUTHOR CHOSE (Phase 14.6): what the desktop application's own file dialog
 * hands on, so that the page never holds a path and a file of 400 MB never passes through a request. The shell writes a
 * small record into the app data and gives the page its name; the page sends that name; the tool host takes the record
 * and reads the file itself. Node only.
 *
 * THE RULES, each held by a test:
 *   - a name is 32 random bytes, and nothing of the path can be told from it
 *   - ONE USE: taking a record renames it first, which only one taker can do, and then removes it. A second use, and a
 *     name nobody issued, are the same answer (HANDLE_UNKNOWN): which of the two it was is not said
 *   - TEN MINUTES: an older record is removed and refused (HANDLE_OLD), by the clock of whoever takes it
 *   - it says what was chosen, a FILE or a FOLDER, and of a file how many bytes it had, and its hash where the shell took
 *     one: a file put in its place between the dialog and the copy is caught by `takeIn` (FILE_CHANGED)
 *   - the record is the author's own path on their own disk, mode 600, never in a log line or a job's payload
 *
 * WHO ISSUES ONE: the shell alone (11.5, its preload's `chooseAssetFiles`). Until that lands nothing in service calls
 * `issueFileHandle`, and `hasShell()` (`src/lib/edition.ts`) is false everywhere, so every route takes a typed path.
 */
import { randomBytes } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

export const HANDLE_LIFETIME_MS = 10 * 60 * 1_000;
export const HANDLE_PATTERN = /^[0-9a-f]{64}$/;
export const isFileHandle = (text: unknown): text is string => typeof text === 'string' && HANDLE_PATTERN.test(text);

const recordSchema = z.strictObject({
    is: z.enum(['FILE', 'FOLDER']),
    path: z.string().min(1).max(4_096),
    /** Of a file, as the dialog found it. */
    bytes: z.int().min(0).nullable(),
    sha256: z.string().regex(HANDLE_PATTERN).nullable(),
    issuedAt: z.int().min(0),
});
export type ChosenRecord = z.infer<typeof recordSchema>;
export type Chosen = Omit<ChosenRecord, 'issuedAt'>;
export type Redeemed = { ok: true; chosen: Chosen } | { ok: false; reason: 'HANDLE_UNKNOWN' | 'HANDLE_OLD' };

const folderOf = (appData: string): string => path.join(appData, 'file-handles');
const TAKEN = '.taken';

/** The shell's side: write down what the dialog gave, and answer the name to send. */
export async function issueFileHandle(appData: string, chosen: Chosen, now: number = Date.now()): Promise<string> {
    if (!path.isAbsolute(chosen.path)) throw new Error('not a full path');
    const handle = randomBytes(32).toString('hex');
    const folder = folderOf(appData);
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const file = await open(path.join(folder, `${handle}.json`), 'wx', 0o600);
    try {
        await file.writeFile(JSON.stringify(recordSchema.parse({ ...chosen, issuedAt: now })));
        await file.sync();
    } finally {
        await file.close();
    }
    return handle;
}

/** The tool host's side: take the record, once. */
export async function redeemFileHandle(appData: string, handle: string, now: number = Date.now()): Promise<Redeemed> {
    if (!isFileHandle(handle)) return { ok: false, reason: 'HANDLE_UNKNOWN' };
    const folder = folderOf(appData);
    const mine = path.join(folder, `${handle}.${randomBytes(8).toString('hex')}${TAKEN}`);
    try {
        // Only one of two takers renames it: the other finds nothing under the name.
        await rename(path.join(folder, `${handle}.json`), mine);
    } catch {
        return { ok: false, reason: 'HANDLE_UNKNOWN' };
    }
    try {
        const read = recordSchema.safeParse(JSON.parse(await readFile(mine, 'utf8')));
        if (!read.success) return { ok: false, reason: 'HANDLE_UNKNOWN' };
        const { issuedAt, ...chosen } = read.data;
        if (now - issuedAt > HANDLE_LIFETIME_MS || issuedAt > now + HANDLE_LIFETIME_MS) return { ok: false, reason: 'HANDLE_OLD' };
        return { ok: true, chosen };
    } catch {
        return { ok: false, reason: 'HANDLE_UNKNOWN' };
    } finally {
        await rm(mine, { force: true });
    }
}

/** As a host starts: the records that are too old to be taken, and what a host that died had taken. How many went. */
export async function sweepFileHandles(appData: string, now: number = Date.now()): Promise<number> {
    const folder = folderOf(appData);
    let gone = 0;
    for (const name of await readdir(folder).catch(() => [] as string[])) {
        const file = path.join(folder, name);
        let old = true;
        if (name.endsWith('.json')) {
            const read = await readFile(file, 'utf8').then((text) => recordSchema.safeParse(JSON.parse(text)), () => null).catch(() => null);
            old = !read?.success || now - read.data.issuedAt > HANDLE_LIFETIME_MS;
        }
        if (!old) continue;
        await rm(file, { force: true });
        gone++;
    }
    return gone;
}
