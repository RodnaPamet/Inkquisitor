/**
 * WHAT WE WROTE INTO A PROJECT (Phase 14.2). A GLB has no first line to carry our mark, so the files of ours are known by
 * the hashes we wrote, kept in the app data, outside the project. A file whose bytes are none of them is the author's, or
 * was changed by them, and is never replaced.
 *
 * SEVERAL HASHES A PATH, newest last, because a rollback puts back an earlier one, and that one is ours too.
 *
 * It is written BEFORE the file is: cut off between the two, a file with exactly our bytes is still known for ours. When it
 * cannot be read, nothing is ours, and nothing is replaced.
 */
import { constants } from 'node:fs';
import { mkdir, open } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { writeWhole } from '../../checkpoint/files';
import { sha256Of } from '../../command';
import { projectPathSchema, sha256Schema, type ProjectPath, type Sha256 } from '../../contract';

const HASHES_MAX = 50;
const FILES_MAX = 20_000;
const LEDGER_MAX_BYTES = 64 * 1_024 * 1_024;
const ledgerSchema = z.strictObject({ format: z.literal(1), files: z.array(z.strictObject({ path: projectPathSchema, hashes: z.array(sha256Schema).min(1).max(HASHES_MAX) })).max(FILES_MAX) });

export class WrittenLedger {
    private readonly file: string;
    private files: Map<ProjectPath, Sha256[]> | null = null;

    /** One ledger for each folder a project is linked to. `realRoot` is where it really is. */
    constructor(dataFolder: string, realRoot: string) {
        this.file = path.join(dataFolder, `blender-written-${sha256Of(realRoot).slice(0, 16)}.json`);
    }

    private async all(): Promise<Map<ProjectPath, Sha256[]>> {
        return (this.files ??= await this.read());
    }
    private async read(): Promise<Map<ProjectPath, Sha256[]>> {
        const handle = await open(this.file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)).catch(() => null);
        if (!handle) return new Map();
        try {
            const about = await handle.stat();
            if (!about.isFile() || about.size > LEDGER_MAX_BYTES) return new Map();
            const read = ledgerSchema.safeParse(JSON.parse(await handle.readFile('utf8')));
            return new Map(read.success ? read.data.files.map((f) => [f.path, f.hashes]) : []);
        } catch {
            return new Map();
        } finally {
            await handle.close();
        }
    }

    async paths(): Promise<ProjectPath[]> {
        return [...(await this.all()).keys()].sort();
    }
    async isOurs(file: ProjectPath, sha256: Sha256): Promise<boolean> {
        return (await this.all()).get(file)?.includes(sha256) ?? false;
    }
    /** Notes that these bytes, at this place, are ours. The path written longest ago goes first when there are too many. */
    async note(file: ProjectPath, sha256: Sha256): Promise<void> {
        const files = await this.all();
        const hashes = [...(files.get(file) ?? []).filter((h) => h !== sha256), sha256].slice(-HASHES_MAX);
        files.delete(file);
        files.set(file, hashes);
        for (const oldest of files.keys()) if (files.size > FILES_MAX) files.delete(oldest);
        await mkdir(path.dirname(this.file), { recursive: true });
        await writeWhole(this.file, `${JSON.stringify({ format: 1, files: [...files].map(([p, h]) => ({ path: p, hashes: h })) })}\n`);
    }
}
