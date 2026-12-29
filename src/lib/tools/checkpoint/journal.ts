/**
 * THE SWAP OF A ROLLBACK, STEP BY STEP (Phase 13.3, D78). Many renames are never one step, so this makes them safe to
 * be cut off anywhere: by a crash, a kill, or the power.
 *
 * THE PLAN (`rollback/plan.json` in the checkpoint) is written whole before anything in the project moves. It lists the
 * steps in order, and what each file has to be before and after. THE JOURNAL (`journal.jsonl`) gets one line, on the
 * disk itself, BEFORE each step is made. The files wait in the project's own `.inkquisitor/local/rollback-<id>/`, on the
 * project's disk, so that each step is a rename: `staged/<n>` is what comes back, `aside/<n>` what was taken away.
 *
 * WHETHER A STEP WAS MADE is read off the disk, never believed: a step taken has its file in `aside`, a step put has none
 * left in `staged`. So any step may be asked for twice, and a journal line whose rename was lost with the power harms
 * nothing.
 *
 * FORWARD OR BACK. The swap goes forward. When a step finds something else than it expects (a save made while we work, a
 * file a program holds), all steps are undone in reverse and the project is as it was. After a crash the same rule holds.
 * Going back, a file the author has changed since is THEIRS and stays; what we had taken from that place goes to
 * the quarantine. Whatever cannot be done now leaves the journal open (UNFINISHED), and it is tried again later.
 *
 * NOTHING IS LOST AT THE END EITHER. A file in `aside` is deleted only when its very bytes, hashed again there, are
 * held by the checkpoint taken just before the rollback. Any other goes to `quarantine/<undo id>/<n>`, with its old path in
 * `names.json` (a link is written down there alone, with its text): what the batch had created, and what somebody wrote
 * into it at the last moment. The same is asked of a file in `staged` that had been in the project for a while. In the
 * project we delete by name what we put there, never a whole folder.
 */
import { appendFile, mkdir, open, readFile, rm, rmdir, stat, symlink, unlink } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { LOCAL_FOLDER } from '../plan-file';
import { errorCode, hashFile, isMissing, isOneFile, isStoredPath, linkText, look, modeOf, placeFree, placeOf, placeWithFolders, setMode, settleFile, settleFolder, writeWhole } from './files';
import { isUntouched, movableSchema, readEntry, sameEntry, type Movable } from './manifest';
import { copyPlace, folderOf, heldBy, type Ground } from './store';

const at = z.custom<string>(isStoredPath);
const mode = z.int().min(0).max(0o7777);
const stepSchema = z.discriminatedUnion('do', [
    /** Take a file or a link away. `keep`: the batch had made it, so it goes to the quarantine. */
    z.strictObject({ do: z.literal('TAKE'), path: at, from: movableSchema, keep: z.boolean() }),
    /** Remove a folder that is empty by now. */
    z.strictObject({ do: z.literal('DROP'), path: at, mode }),
    z.strictObject({ do: z.literal('MAKE'), path: at, mode }),
    /** Put a file or a link on a free name. */
    z.strictObject({ do: z.literal('PUT'), path: at, to: movableSchema }),
    z.strictObject({ do: z.literal('MODE'), path: at, from: mode, to: mode }),
]);
export type Step = z.infer<typeof stepSchema>;

const planSchema = z.strictObject({
    formatVersion: z.literal(1),
    checkpointId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
    /** The checkpoint of just before the rollback. */
    undoId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
    /** The project's folder: where it was and which one it was. A swap is never taken up in another one. */
    root: z.strictObject({ path: z.string(), id: z.string() }),
    /** Which of our own folders in the project were there already. */
    hadFolders: z.array(at),
    steps: z.array(stepSchema),
});
export type SwapPlan = z.infer<typeof planSchema>;

const lineSchema = z.discriminatedUnion('t', [
    z.strictObject({ t: z.literal('STAGED') }),
    z.strictObject({ t: z.literal('DO'), n: z.int().min(0) }),
    z.strictObject({ t: z.literal('BACK') }),
    /** Every step is made. */
    z.strictObject({ t: z.literal('SWAPPED') }),
    /** Every step is undone. */
    z.strictObject({ t: z.literal('BACKED') }),
]);
type Line = z.infer<typeof lineSchema>;

/** Why the swap turned round, and at which files. */
export interface Trouble {
    why: 'CHANGED_SINCE' | 'IN_THE_WAY' | 'FILE_HELD' | 'DISK_ERROR';
    files: string[];
}
export type SwapEnd =
    /** The project is as the plan says. `settled`: and surely on the disk itself, so that what was taken away may go. */
    | { end: 'SWAPPED'; settled: boolean }
    /** The project is as it was. `theirs`: files the author changed meanwhile, left alone. */
    | { end: 'BACK'; trouble: Trouble | null; theirs: string[] }
    /** Neither yet. Named files could not be moved; the journal is still open. */
    | { end: 'UNFINISHED'; files: string[] };

export const OUR_FOLDERS = ['.inkquisitor', LOCAL_FOLDER];
const stagingOf = (plan: SwapPlan): string => `${LOCAL_FOLDER}/rollback-${plan.undoId}`;

/** One swap, from its plan. */
export class Swap {
    /** The last step the journal has a line for. */
    private last = -1;
    private readonly said = new Set<Line['t']>();
    private readonly touched = new Set<string>();

    private constructor(
        private readonly g: Ground,
        readonly plan: SwapPlan,
    ) {}

    private get folder(): string {
        return path.join(folderOf(this.g, this.plan.checkpointId), 'rollback');
    }
    private get staging(): string {
        return path.join(this.g.root, stagingOf(this.plan));
    }
    private staged = (n: number): string => path.join(this.staging, 'staged', String(n));
    private aside = (n: number): string => path.join(this.staging, 'aside', String(n));

    /** Writes the plan down. Nothing in the project has moved yet. */
    static async begin(g: Ground, plan: Omit<SwapPlan, 'formatVersion' | 'hadFolders' | 'root'>): Promise<Swap> {
        const hadFolders: string[] = [];
        for (const f of OUR_FOLDERS) if (await look(path.join(g.root, f))) hadFolders.push(f);
        const swap = new Swap(g, { formatVersion: 1, ...plan, root: { path: g.root, id: await folderId(g.root) }, hadFolders });
        await rm(swap.folder, { recursive: true, force: true }); // what a finished one left
        await mkdir(swap.folder, { mode: 0o700 });
        await writeWhole(path.join(swap.folder, 'plan.json'), JSON.stringify(swap.plan));
        await settleFolder(path.dirname(swap.folder));
        await g.disk.step('plan written');
        return swap;
    }

    /** The swap a checkpoint was left with, or null when its plan cannot be read. */
    static async find(g: Ground, checkpointId: string): Promise<Swap | null> {
        const folder = path.join(folderOf(g, checkpointId), 'rollback');
        let plan: z.ZodSafeParseResult<SwapPlan>;
        try {
            plan = planSchema.safeParse(JSON.parse(await readFile(path.join(folder, 'plan.json'), 'utf8')));
        } catch (err) {
            if (isMissing(err) || err instanceof SyntaxError) return null;
            throw err;
        }
        if (!plan.success || plan.data.checkpointId !== checkpointId) return null;
        const swap = new Swap(g, plan.data);
        const file = path.join(folder, 'journal.jsonl');
        const text = await readFile(file, 'utf8').catch((err: unknown) => {
            if (isMissing(err)) return '';
            throw err;
        });
        for (const line of text.split('\n').map(readLine)) {
            if (!line) continue;
            swap.said.add(line.t);
            if (line.t === 'DO') swap.last = Math.max(swap.last, line.n);
        }
        if (swap.last < 0) swap.said.add('BACKED'); // no step was begun: it is not begun now, long after the author asked
        return swap;
    }

    /** Writes one line, on the disk itself. */
    private async note(line: Line): Promise<void> {
        await this.g.disk.step(`before note ${line.t}`);
        const handle = await open(path.join(this.folder, 'journal.jsonl'), 'a', 0o600);
        try {
            await appendFile(handle, `\n${JSON.stringify(line)}\n`); // a line cut off before this one stays a line of its own
            await handle.sync();
        } finally {
            await handle.close();
        }
        this.said.add(line.t);
        if (line.t === 'DO') this.last = Math.max(this.last, line.n);
        await this.g.disk.step(`after note ${line.t}`);
    }

    private async makeStaging(): Promise<void> {
        for (const f of ['staged', 'aside']) {
            const place = await placeWithFolders(this.g.root, `${stagingOf(this.plan)}/${f}/x`);
            if (!place.ok) throw Object.assign(new Error('a link where our folder should be'), { code: 'ENOTDIR' });
        }
    }

    /** Lays one thing out from the copies of a checkpoint. False: the copy is not there, or not what it was. */
    private async layOut(e: Movable, checkpointId: string, to: string): Promise<boolean> {
        if (e.kind === 'LINK') {
            await symlink(e.target, to, e.type);
            return true;
        }
        const copy = copyPlace(this.g, checkpointId, e.sha256);
        if (!(await look(copy))?.isFile()) return false;
        const beside = `${to}.new`; // the name is what says that a step is still to be made, so it is given last
        await rm(beside, { force: true });
        await this.g.disk.copyFile(copy, beside);
        if ((await hashFile(beside)).sha256 !== e.sha256) {
            await unlink(beside);
            return false;
        }
        await settleFile(beside);
        await setMode(beside, e.mode);
        await this.g.disk.step('laid out beside');
        await this.g.disk.rename(beside, to);
        return true;
    }

    /** Lays out everything that comes back, on the project's disk, and checks each hash there. Names copies that are damaged. */
    async stage(): Promise<{ damaged: string[] }> {
        const damaged: string[] = [];
        await this.makeStaging();
        for (const [n, s] of this.plan.steps.entries()) if (s.do === 'PUT' && !(await this.layOut(s.to, this.plan.checkpointId, this.staged(n)))) damaged.push(s.path);
        if (damaged.length > 0) return { damaged };
        await settleFolder(path.join(this.staging, 'staged'));
        await settleFolder(path.dirname(this.staging));
        await this.note({ t: 'STAGED' });
        await settleFolder(this.folder); // the journal's own name: a swap whose journal went with the power would read as never begun
        return { damaged };
    }

    /** Whether the project's folder is the one the swap was begun in. */
    async isHere(): Promise<boolean> {
        return this.plan.root.path === this.g.root || this.plan.root.id === (await folderId(this.g.root));
    }
    /** The same, of a folder that was let go and linked again: at the old place there may be a fresh copy of the project by now, which this swap never touched. */
    async wasBegunHere(): Promise<boolean> {
        return this.plan.root.id === (await folderId(this.g.root)) || (this.plan.root.path === this.g.root && (await look(this.staging)) !== null);
    }

    /**
     * Before a swap is taken up again: our folder in the project is one version control ignores, so a clean-up may have
     * emptied it since. Both sides of every file are in the store, and what is missing is laid out again. Where it is
     * not certain, a file comes back that somebody removed; none is lost. When what has to come back cannot be laid out
     * again, because its copy rotted meanwhile, the only whole end left is the way back, and that needs none of them.
     */
    async mend(): Promise<void> {
        if (!this.said.has('STAGED') || this.said.has('SWAPPED') || this.said.has('BACKED')) return;
        await this.makeStaging();
        for (const [n, s] of this.plan.steps.entries()) {
            if (s.do !== 'PUT' && s.do !== 'TAKE') continue;
            if (await look(s.do === 'PUT' ? this.staged(n) : this.aside(n))) continue;
            const place = await placeOf(this.g.root, s.path);
            if (s.do === 'PUT' && !this.said.has('BACK') && (n > this.last || !place.ok || !(await look(place.absolute)))) {
                if (!(await this.layOut(s.to, this.plan.checkpointId, this.staged(n)))) this.said.add('BACK');
            }
            if (s.do === 'TAKE' && n <= this.last && !(place.ok && (await this.holds(place.absolute, s.from)))) {
                if (!(await this.layOut(s.from, this.plan.undoId, this.aside(n)))) throw Object.assign(new Error('a copy is damaged'), { code: 'EIO' });
            }
        }
    }

    /** Says that the swap will not be made, while nothing has moved. After a crash it is not taken up again. */
    async abandon(): Promise<void> {
        await this.note({ t: 'BACKED' });
    }

    /** Carries the swap to one of its two ends, from wherever it stands. Safe to call again. It never throws. */
    async carryOut(): Promise<SwapEnd> {
        if (!this.said.has('STAGED') || this.said.has('BACKED')) return { end: 'BACK', trouble: null, theirs: [] }; // nothing is moved
        if (this.said.has('SWAPPED')) return { end: 'SWAPPED', settled: true };
        let trouble: Trouble | null = null;
        if (!this.said.has('BACK')) {
            trouble = await this.forward();
            if (!trouble) {
                const settled = await this.settleTouched();
                if (settled) await this.note({ t: 'SWAPPED' }).catch(() => undefined); // without the line every step is asked for again, and is found made
                return { end: 'SWAPPED', settled };
            }
            // a journal that takes no line now (a full disk) does not hold up the way back: each step says itself whether it was made
            await this.note({ t: 'BACK' }).catch(() => undefined);
        }
        const { stuck, theirs } = await this.back();
        if (stuck.length > 0) return { end: 'UNFINISHED', files: stuck };
        if (!(await this.settleTouched())) return { end: 'UNFINISHED', files: [] };
        await this.note({ t: 'BACKED' }).catch(() => undefined);
        return { end: 'BACK', trouble, theirs };
    }

    private async forward(): Promise<Trouble | null> {
        for (const [n, s] of this.plan.steps.entries()) {
            try {
                if (n > this.last) await this.note({ t: 'DO', n });
                const trouble = await this.make(s, n);
                if (trouble) return { why: trouble, files: [s.path] };
                await this.g.disk.step(`made ${s.do}`);
            } catch (err) {
                return { why: ['EACCES', 'EPERM', 'EBUSY', 'ETXTBSY'].includes(errorCode(err)) ? 'FILE_HELD' : 'DISK_ERROR', files: [s.path] };
            }
        }
        return null;
    }

    private touch(relative: string): void {
        this.touched.add(path.dirname(path.join(this.g.root, relative)));
    }
    private async settleTouched(): Promise<boolean> {
        try {
            for (const folder of this.touched) await settleFolder(folder);
            for (const f of ['staged', 'aside']) await settleFolder(path.join(this.staging, f));
            return true;
        } catch {
            return false;
        }
    }

    /** Whether what lies at `absolute` is what an entry says. */
    private async holds(absolute: string, e: Movable): Promise<boolean> {
        const there = await look(absolute);
        if (there && isUntouched(e, there) && modeOf(there) === e.mode) return true;
        const now = await readEntry(absolute, e.path, this.g.disk);
        return now !== 'MOVING' && sameEntry(now, e);
    }

    private async make(s: Step, n: number): Promise<Trouble['why'] | null> {
        this.touch(s.path);
        switch (s.do) {
            case 'TAKE': {
                const [aside, place] = [await look(this.aside(n)), await placeOf(this.g.root, s.path)];
                if (aside) {
                    // a way back that was cut off between the two names, and could not be written down
                    const there = place.ok ? await look(place.absolute) : null;
                    if (place.ok && there && isOneFile(there, aside)) await unlink(place.absolute);
                } else {
                    if (!place.ok || !(await this.holds(place.absolute, s.from))) return 'CHANGED_SINCE';
                    await this.g.disk.step('before take');
                    try {
                        await this.g.disk.rename(place.absolute, this.aside(n));
                    } catch (err) {
                        if (isMissing(err)) return 'CHANGED_SINCE';
                        throw err;
                    }
                    await this.g.disk.step('taken');
                }
                return (await this.holds(this.aside(n), s.from)) ? null : 'CHANGED_SINCE'; // a save at the very last moment
            }
            case 'PUT': {
                if (!(await look(this.staged(n)))) return null; // it was put; what the author did with it since is theirs
                const place = await placeWithFolders(this.g.root, s.path);
                if (!place.ok) return 'IN_THE_WAY';
                return (await placeFree(this.g.disk, this.staged(n), place.absolute, linkTypeOf(s.to))) === 'PLACED' ? null : 'IN_THE_WAY';
            }
            case 'DROP': {
                const place = await placeOf(this.g.root, s.path);
                if (place.ok) await removeEmpty(place.absolute); // one that is not empty stays
                return null;
            }
            case 'MAKE': {
                const place = await placeWithFolders(this.g.root, s.path);
                if (!place.ok) return 'IN_THE_WAY';
                return (await makeFolder(place.absolute, s.mode)) ? null : 'IN_THE_WAY';
            }
            case 'MODE': {
                const place = await placeOf(this.g.root, s.path);
                if (place.ok && (await look(place.absolute))?.isDirectory()) await setMode(place.absolute, s.to);
                return null;
            }
        }
    }

    private async back(): Promise<{ stuck: string[]; theirs: string[] }> {
        const [stuck, theirs]: [string[], string[]] = [[], []];
        for (let n = Math.min(this.last + 1, this.plan.steps.length - 1); n >= 0; n--) {
            const s = this.plan.steps[n];
            this.touch(s.path);
            try {
                if (!(await this.undo(s, n))) theirs.push(s.path);
                await this.g.disk.step(`undone ${s.do}`);
            } catch {
                stuck.push(s.path);
            }
        }
        return { stuck: [...new Set(stuck)].sort(), theirs: [...new Set(theirs)].sort() };
    }

    /** Undoes one step, if it was made. False: the author has something else there now, and it stays. */
    private async undo(s: Step, n: number): Promise<boolean> {
        switch (s.do) {
            case 'TAKE': {
                if (!(await look(this.aside(n)))) return true;
                const place = await placeWithFolders(this.g.root, s.path);
                return place.ok && (await placeFree(this.g.disk, this.aside(n), place.absolute, linkTypeOf(s.from))) === 'PLACED';
            }
            case 'PUT': {
                const place = await placeOf(this.g.root, s.path);
                const [waiting, there] = [await look(this.staged(n)), place.ok ? await look(place.absolute) : null];
                if (waiting && there && isOneFile(waiting, there)) await unlink(this.staged(n)); // cut off between its two names
                else if (waiting) {
                    if (s.to.kind === 'LINK' && place.ok && there?.isSymbolicLink() && (await this.holds(place.absolute, s.to))) await unlink(place.absolute); // the same, for a link
                    return true;
                }
                if (!place.ok || !there) return true; // the author took it away
                if (!(await this.holds(place.absolute, s.to))) return false;
                await this.g.disk.rename(place.absolute, this.staged(n));
                if (await this.holds(this.staged(n), s.to)) return true;
                await placeFree(this.g.disk, this.staged(n), place.absolute, linkTypeOf(s.to)); // a save at the very last moment
                return false;
            }
            case 'DROP': {
                const place = await placeWithFolders(this.g.root, s.path);
                return place.ok && (await makeFolder(place.absolute, s.mode));
            }
            case 'MAKE': {
                const place = await placeOf(this.g.root, s.path);
                if (place.ok) await removeEmpty(place.absolute);
                return true;
            }
            case 'MODE': {
                const place = await placeOf(this.g.root, s.path);
                if (place.ok && (await look(place.absolute))?.isDirectory()) await setMode(place.absolute, s.from);
                return true;
            }
        }
    }

    /**
     * Clears our folder in the project once the swap has ended. After a swap that was made, a file whose bytes the
     * checkpoint of just before holds may go. After one that was undone that checkpoint goes too, so whatever is still
     * here goes to the quarantine. Safe to call again. Returns the paths whose files are in the quarantine now.
     */
    async tidy(end: 'SWAPPED' | 'BACK'): Promise<string[]> {
        const kept = path.join(folderOf(this.g, this.plan.checkpointId), 'quarantine', this.plan.undoId);
        const held = end === 'SWAPPED' ? await heldBy(this.g, this.plan.undoId) : new Set<string>();
        const list = path.join(kept, 'names.json');
        const names: Record<string, { path: string; link?: string }> = namesSchema.parse(JSON.parse(await readFile(list, 'utf8').catch(() => '{}')));
        const inside = await placeOf(this.g.root, `${stagingOf(this.plan)}/x`);
        if (inside.ok) {
            for (const [n, s] of this.plan.steps.entries()) {
                if (s.do !== 'TAKE' && s.do !== 'PUT') continue;
                const lies = s.do === 'TAKE' ? this.aside(n) : this.staged(n);
                const there = await look(lies);
                const link = there?.isSymbolicLink() ? await linkText(lies) : null;
                if (link !== null) {
                    const known = s.do === 'TAKE' ? end === 'SWAPPED' && !s.keep && s.from.kind === 'LINK' && s.from.target === link : s.to.kind === 'LINK' && s.to.target === link;
                    if (!known) names[n] = { path: s.path, link };
                    continue;
                }
                if (there && !(s.do === 'TAKE' ? await this.mayGo(n, s.keep, held) : n > this.last || (await this.isAsLaidOut(n, s.to)))) {
                    await makeSettled(kept);
                    await this.toQuarantine(lies, path.join(kept, String(n)));
                    await this.g.disk.step('in quarantine');
                }
                if (await look(path.join(kept, String(n)))) names[n] = { path: s.path };
            }
            if (Object.keys(names).length > 0) {
                await makeSettled(kept);
                await writeWhole(list, JSON.stringify(names));
            }
            await this.g.disk.step('quarantine full');
            for (const [n, s] of this.plan.steps.entries()) {
                if (s.do === 'TAKE') await unlink(this.aside(n)).catch(ignoreMissing);
                if (s.do === 'PUT') await unlink(this.staged(n)).catch(ignoreMissing);
                await this.g.disk.step('cleared');
                if (s.do === 'PUT' || s.do === 'TAKE') await rm(`${s.do === 'PUT' ? this.staged(n) : this.aside(n)}.new`, { force: true });
            }
            await this.g.disk.step('our folder empty');
            for (const f of [path.join(this.staging, 'staged'), path.join(this.staging, 'aside'), this.staging]) await removeEmpty(f);
        }
        for (const f of [...OUR_FOLDERS].reverse()) if (!this.plan.hadFolders.includes(f)) await removeEmpty(path.join(this.g.root, f));
        return Object.values(names).map((k) => k.path).sort();
    }

    /** Whether a file in `aside` may be deleted: its bytes as they are NOW are held by the checkpoint of just before. */
    private async mayGo(n: number, keep: boolean, held: ReadonlySet<string>): Promise<boolean> {
        if (keep) return false;
        const there = await look(this.aside(n));
        return there?.isFile() === true && held.has((await hashFile(this.aside(n))).sha256);
    }

    /** Whether a file that waits in `staged` is still what we laid there. One that had its place in the project for a while may hold a save. */
    private async isAsLaidOut(n: number, to: Movable): Promise<boolean> {
        const there = await look(this.staged(n));
        return there?.isFile() === true && to.kind === 'FILE' && (await hashFile(this.staged(n))).sha256 === to.sha256;
    }

    private async toQuarantine(from: string, to: string): Promise<void> {
        try {
            await this.g.disk.rename(from, to);
            await settleFolder(path.dirname(to));
        } catch (err) {
            if (errorCode(err) !== 'EXDEV') throw err;
            const beside = `${to}.new`;
            await rm(beside, { force: true });
            const wanted = await hashFile(from);
            await this.g.disk.copyFile(from, beside);
            await setMode(beside, 0o600);
            if ((await hashFile(beside)).sha256 !== wanted.sha256) throw Object.assign(new Error('the copy differs'), { code: 'EIO' }, { cause: err });
            await settleFile(beside);
            await this.g.disk.rename(beside, to);
            await settleFolder(path.dirname(to));
            await this.g.disk.step('copied to quarantine');
            await unlink(from);
        }
    }

    /** Takes the plan away: the swap is over. The last thing to happen. */
    async close(): Promise<void> {
        await this.g.disk.step('before close');
        await unlink(path.join(this.folder, 'plan.json')).catch(ignoreMissing);
        await settleFolder(this.folder);
        await this.g.disk.step('plan gone');
        await rm(this.folder, { recursive: true, force: true });
    }
}

const namesSchema = z.record(z.string(), z.strictObject({ path: z.string(), link: z.string().optional() }));

const folderId = async (folder: string): Promise<string> => {
    const s = await stat(folder, { bigint: true });
    return `${s.dev}:${s.ino}`;
};

/** One line of the journal. One that was cut off says nothing: its step was not made. */
function readLine(text: string): Line | null {
    try {
        const read = lineSchema.safeParse(JSON.parse(text));
        return read.success ? read.data : null;
    } catch {
        return null;
    }
}

const linkTypeOf = (e: Movable) => (e.kind === 'LINK' ? e.type : undefined);

const ignoreMissing = (err: unknown): void => {
    if (!isMissing(err)) throw err;
};

/** Makes the quarantine of one rollback, `<checkpoint>/quarantine/<undo id>`, with its names on the disk itself before anything is moved in. */
async function makeSettled(kept: string): Promise<void> {
    if (!(await mkdir(kept, { recursive: true, mode: 0o700 }))) return;
    await settleFolder(path.dirname(kept));
    await settleFolder(path.dirname(path.dirname(kept)));
}

/** Removes a folder only while it is empty. */
async function removeEmpty(folder: string): Promise<void> {
    await rmdir(folder).catch((err: unknown) => {
        if (!isMissing(err) && !['ENOTEMPTY', 'EEXIST'].includes(errorCode(err))) throw err;
    });
}

/** Makes a folder, or finds the one that is there. False when something else has the name. */
async function makeFolder(folder: string, wanted: number): Promise<boolean> {
    try {
        await mkdir(folder);
        await setMode(folder, wanted);
    } catch (err) {
        if (errorCode(err) !== 'EEXIST') throw err;
        return (await look(folder))?.isDirectory() === true;
    }
    return true;
}
