/** Project folders for the checkpoint store's tests (Phase 13.3), read by a walk of their own: never by the store's. */
import { constants } from 'node:fs';
import { chmod, lstat, mkdir, mkdtemp, open, readdir, readlink, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ProjectPath } from '@/lib/tools/contract';
import type { Disk } from '@/lib/tools/checkpoint/files';
import { finishBatch, takeCheckpoint, type BatchEnd, type CheckpointInfo, type Outcome, type Project, type TakeOptions } from '@/lib/tools/checkpoint/store';

export const PLENTY = 1_024 ** 4;

export interface Bench {
    top: string;
    root: string;
    project: Project;
    /** Writes, links and removes by hand. `null` removes; `{ link }` links. */
    set(files: Record<string, string | Buffer | null | { link: string }>): Promise<void>;
    /** Everything in the project: kind, bits, bytes or target. `.git` too. */
    picture(at?: string): Promise<Record<string, string>>;
    clean(): Promise<void>;
}

export async function makeBench(o: { tool?: Project['tool']; disk?: Partial<Disk> } = {}): Promise<Bench> {
    const top = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ink-checkpoint-')));
    const root = path.join(top, 'My Project é');
    await mkdir(root);
    const project: Project = { storeFolder: path.join(top, 'app data', 'checkpoints'), projectKey: 'link-one', projectRoot: root, tool: o.tool ?? 'BLENDER', disk: { freeBytes: async () => PLENTY, ...o.disk } };
    return {
        top,
        root,
        project,
        async set(files) {
            for (const [at, what] of Object.entries(files)) {
                const place = path.join(root, at);
                if (what === null || typeof what === 'string' || Buffer.isBuffer(what)) {
                    if (what === null) await rm(place, { recursive: true });
                    else {
                        await mkdir(path.dirname(place), { recursive: true });
                        await writeFile(place, what);
                    }
                    continue;
                }
                await mkdir(path.dirname(place), { recursive: true });
                await symlink(what.link, place);
            }
        },
        picture: (at = root) => pictureOf(at),
        clean: async () => {
            await openUp(top);
            await rm(top, { recursive: true, force: true });
        },
    };
}

/** Folders a test closed are opened again, so that they can be removed. */
async function openUp(folder: string): Promise<void> {
    await chmod(folder, 0o755);
    for (const d of await readdir(folder, { withFileTypes: true })) if (d.isDirectory()) await openUp(path.join(folder, d.name));
}

export async function pictureOf(folder: string, prefix = ''): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    const inside = (await readdir(folder, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1));
    const bits = (mode: number) => (mode & 0o7777).toString(8);
    for (const d of inside) {
        const [at, place] = [prefix + d.name, path.join(folder, d.name)];
        if (d.isSymbolicLink()) out[at] = `link ${await readlink(place)}`;
        else if (d.isDirectory()) Object.assign(out, { [at]: `folder ${bits((await lstat(place)).mode)}` }, await pictureOf(place, `${at}/`));
        else if (!d.isFile()) out[at] = 'other';
        else {
            const file = await open(place, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)); // opened once: its bits and its bytes are of one file
            try {
                out[at] = `file ${bits((await file.stat()).mode)} ${(await file.readFile()).toString('latin1')}`;
            } finally {
                await file.close();
            }
        }
    }
    return out;
}

export const paths = (...p: string[]) => p as ProjectPath[];

/** The value, or a failure that says what was refused. */
export function valueOf<T>(o: Outcome<T>): T {
    if (!o.ok) throw new Error(`refused: ${JSON.stringify(o.error)}`);
    return o.value;
}

export const take = async (b: Bench, writes: string[] = [], o: Partial<TakeOptions> = {}): Promise<CheckpointInfo> => valueOf(await takeCheckpoint(b.project, { writes: paths(...writes), confirmedBytes: PLENTY, ...o }));

/** One whole batch: the checkpoint, the change, the second look. */
export async function batch(b: Bench, writes: string[], change: () => Promise<void>): Promise<{ id: string; end: BatchEnd }> {
    const { id } = await take(b, writes);
    await change();
    return { id, end: valueOf(await finishBatch(b.project, id)) };
}
