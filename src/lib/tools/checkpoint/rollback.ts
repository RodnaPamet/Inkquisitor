/**
 * TAKING A BATCH BACK (Phase 13.3, D78): the project as it was before, byte for byte, and nothing of the author's
 * overwritten on the way.
 *
 * WHAT MOVES. Only what changed between the two manifests of the checkpoint, so what the author did elsewhere since is
 * not touched. A file is put back, or one the batch made is taken away, only while it still is as the batch LEFT it.
 * Any other is a conflict: ROLLBACK_CONFLICT names them all, nothing changes, and the author says for each KEEP_MINE or
 * PUT_BACK. When nobody knows how the batch left a file (it was cut off, or its second look came from a later run of the
 * program), every file is such a question.
 *
 * IN THIS ORDER. The editor has nothing unsaved; a look for conflicts; a checkpoint of NOW, so that the rollback can be
 * rolled back; the look again, on that; everything that comes back laid out and hashed on the project's disk; the
 * editor lets go; the swap (`journal.ts`), which ends whole or not at all; the editor loads again; each file is compared.
 *
 * WHAT WAS LEFT IN GIT (`copies.ts`) is brought into the store before anything moves, so from then on a rollback, and one
 * that is taken up again after a crash, reads the store alone. A file whose old content cannot be had any more is LOST: it
 * is named, and left as it is; the rest can still go back.
 *
 * WHAT IT DOES NOT COVER, which the page has to say: changes still in an editor's memory, anything outside the project
 * folder, the folders of `caches.ts` (`.git` among them), times and owners. A file that comes back has the time of now, so that a
 * tool sees that it changed. One that was a hard link comes back as a file of its own (`shared` names them): its other name, which may be
 * outside the project, keeps what the batch wrote.
 */
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { isProjectPath, type AdapterError, type CallOptions, type EditorAdapter, type ProjectPath, type Session } from '../contract';
import { isDiskFull, look, placeOf } from './files';
import { Swap, type Step, type SwapEnd } from './journal';
import { CHECKPOINT_SPARE_BYTES } from './limits';
import { changedPaths, isUntouched, readEntry, sameEntry, takeManifest, type Entry, type FileEntry, type Manifest } from './manifest';
import { forgetLeft, heldBy } from './copies';
import {
    bringBack,
    declaredBy,
    filesOf,
    editorProblem,
    giveUp,
    listInfos,
    loadManifest,
    noteWeight,
    oneAtATime,
    openProject,
    pendingRollbacks,
    readInfo,
    refuse,
    saveInfo,
    saveManifest,
    roomFor,
    takeNow,
    THIS_RUN,
    type CheckpointInfo,
    type CheckpointSize,
    type Ground,
    type OpenEditor,
    type Outcome,
    type Project,
    type Refusal,
    type StoreCode,
    type Why,
} from './store';

export type Choice = 'KEEP_MINE' | 'PUT_BACK';
export type Choices = Readonly<Record<string, Choice>>;

export interface RollbackItem {
    path: string;
    does: 'PUT_BACK' | 'TAKE_AWAY';
    /** The author has to choose: it is not as the batch left it, or nobody knows. */
    conflict: boolean;
    /** Whether the plan had named it. */
    declared: boolean;
    /** It was one file with another name. */
    shared: boolean;
}

export interface Planned {
    items: RollbackItem[];
    steps: Step[];
    /** Undecided, and those that cannot be moved without moving a file the author keeps. */
    conflicts: string[];
    blocked: string[];
    keptMine: string[];
    shared: string[];
}

const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const parentOf = (p: string): string => p.slice(0, Math.max(0, p.lastIndexOf('/')));
const isMovable = (e: Entry | undefined) => e?.kind === 'FILE' || e?.kind === 'LINK';
const isFolderOrNothing = (e: Entry | undefined): boolean => !e || e.kind === 'FOLDER';

/** The steps from `now` to `before`, for what the batch changed. `left`: as the batch left the project, or null when nobody knows. Pure. */
export function planRollback(before: Manifest, left: Manifest | null, now: Manifest, choices: Choices, isDeclared: (at: string) => boolean = () => true): Planned {
    const items: RollbackItem[] = [];
    const [conflicts, blocked, keptMine, shared]: string[][] = [[], [], [], []];
    const going = new Set<string>();
    for (const p of changedPaths(before, left ?? now)) {
        const [was, is] = [before.get(p), now.get(p)];
        if (sameEntry(was, is)) continue;
        if (Object.hasOwn(choices, p) && choices[p] === 'KEEP_MINE') {
            keptMine.push(p);
            continue;
        }
        if (was?.kind === 'OTHER' || is?.kind === 'OTHER') {
            blocked.push(p); // a pipe or a device: nothing we can hold
            continue;
        }
        const asLeft = left !== null && sameEntry(left.get(p), is);
        const decided = Object.hasOwn(choices, p) && choices[p] === 'PUT_BACK';
        // a folder that is there or not is no question of its own: it holds nothing but its files
        const conflict = !asLeft && !decided && !(isFolderOrNothing(was) && isFolderOrNothing(is));
        const wasShared = was?.kind === 'FILE' && was.names > 1;
        items.push({ path: p, does: was ? 'PUT_BACK' : 'TAKE_AWAY', conflict, declared: isDeclared(p), shared: wasShared });
        if (wasShared) shared.push(p);
        if (conflict) conflicts.push(p);
        going.add(p);
    }

    // a file that comes back needs its folder, though the batch did not take that
    for (const p of [...going]) {
        if (!before.has(p)) continue;
        for (let up = parentOf(p); up !== '' && !going.has(up); up = parentOf(up)) {
            const [was, is] = [before.get(up), now.get(up)];
            if (is?.kind === 'FOLDER' || (!was && !is)) continue;
            if (!is && !keptMine.includes(up)) going.add(up);
            else blocked.push(p);
        }
    }

    const below = new Map<string, string[]>();
    for (const p of now.keys()) for (let up = parentOf(p); up !== ''; up = parentOf(up)) if (going.has(up)) (below.get(up) ?? below.set(up, []).get(up)!).push(p);
    const deepestFirst = [...going].sort((a, b) => b.split('/').length - a.split('/').length || byName(a, b));
    const dropped = new Set<string>();
    for (const p of deepestFirst) {
        const [was, is] = [before.get(p), now.get(p)];
        if (is?.kind !== 'FOLDER' || was?.kind === 'FOLDER') continue;
        const inside = below.get(p) ?? [];
        const empties = inside.every((q) => going.has(q) && (now.get(q)?.kind !== 'FOLDER' || dropped.has(q)));
        if (empties && (left || was || inside.length > 0)) dropped.add(p);
        else if (was) blocked.push(p); // a file has to come back where the author keeps something
    }

    // a folder nobody may write in lets no name in it change, so it is opened first, and at the end it is as it should be
    const opened = new Map<string, number>();
    for (const p of going) {
        const up = now.get(parentOf(p));
        if (up?.kind === 'FOLDER' && (up.mode & 0o200) === 0) opened.set(up.path, up.mode | 0o700);
    }

    const steps: Step[] = [...opened].sort(([a], [b]) => byName(a, b)).map(([p, to]) => ({ do: 'MODE', path: p, from: (now.get(p) as { mode: number }).mode, to }));
    const take = (p: string) => {
        const is = now.get(p);
        if (is?.kind === 'FILE' || is?.kind === 'LINK') steps.push({ do: 'TAKE', path: p, from: is, keep: !before.has(p) });
    };
    const inOrder = [...going].sort(byName);
    for (const p of inOrder) if (!isMovable(before.get(p))) take(p);
    for (const p of deepestFirst) if (dropped.has(p)) steps.push({ do: 'DROP', path: p, mode: opened.get(p) ?? (now.get(p) as { mode: number }).mode });
    const modes: Step[] = [];
    for (const [p, from] of opened) if (!dropped.has(p) && !(going.has(p) && before.get(p)?.kind === 'FOLDER')) modes.push({ do: 'MODE', path: p, from, to: (now.get(p) as { mode: number }).mode });
    for (const p of inOrder) {
        const [was, is] = [before.get(p), now.get(p)];
        if (was?.kind !== 'FOLDER') continue;
        if (is?.kind === 'FOLDER') {
            modes.push({ do: 'MODE', path: p, from: opened.get(p) ?? is.mode, to: was.mode });
            continue;
        }
        const open = was.mode | 0o700; // it has to take its files first
        steps.push({ do: 'MAKE', path: p, mode: open });
        if (open !== was.mode) modes.push({ do: 'MODE', path: p, from: open, to: was.mode });
    }
    for (const p of inOrder) {
        const was = before.get(p);
        if (was?.kind !== 'FILE' && was?.kind !== 'LINK') continue;
        take(p);
        steps.push({ do: 'PUT', path: p, to: was });
    }
    steps.push(...modes.reverse());
    const stays = (i: RollbackItem) => now.get(i.path)?.kind === 'FOLDER' && !before.has(i.path) && !dropped.has(i.path); // the author has something in it
    return { items: items.filter((i) => !stays(i)), steps, conflicts: conflicts.sort(byName), blocked: [...new Set(blocked)].sort(byName), keptMine, shared };
}

/** The project after those steps, worked out: what it was just before, with the steps made. */
function afterSteps(now: Manifest, steps: readonly Step[]): Manifest {
    const m = new Map(now);
    for (const s of steps) {
        if (s.do === 'TAKE' || s.do === 'DROP') m.delete(s.path);
        if (s.do === 'PUT') m.set(s.path, s.to);
        if (s.do === 'MAKE') m.set(s.path, { kind: 'FOLDER', path: s.path, mode: s.mode });
        if (s.do === 'MODE') m.set(s.path, { kind: 'FOLDER', path: s.path, mode: s.to });
    }
    return new Map([...m].sort(([a], [b]) => byName(a, b)));
}

const cannot = (why: Why, files: readonly string[] = [], more: Partial<Refusal> = {}, code: StoreCode = 'ROLLBACK_REFUSED') => refuse(code, why, files, more);

interface Known {
    info: CheckpointInfo;
    before: Manifest;
    left: Manifest | null;
}

/** A checkpoint that can be rolled back. */
async function known(g: Ground, id: string): Promise<Outcome<Known>> {
    const info = await readInfo(g, id);
    if (!info) return cannot('NO_SUCH_CHECKPOINT');
    if (info.state !== 'READY' && info.state !== 'ROLLED_BACK') return cannot('NOT_READY');
    const before = await loadManifest(g, info, 'before');
    if (!before) return cannot('COPY_DAMAGED');
    const left = info.afterSha256 && !info.afterLate ? await loadManifest(g, info, 'after') : null;
    if (info.afterSha256 && !info.afterLate && !left) return cannot('COPY_DAMAGED');
    return { ok: true, value: { info, before, left } };
}

export interface RollbackPreview {
    items: RollbackItem[];
    conflicts: string[];
    blocked: string[];
    /** What was there cannot be had any more, so they stay as they are (a `.git` that has gone among them). None is among the others. */
    lost: string[];
    /** Whether it is known how the batch left each file. */
    leftKnown: boolean;
    /** The checkpoint of now that is taken first. */
    size: CheckpointSize;
}

/** The files of the checkpoint that these steps put back, and the files of now that they take away. */
const wantedBack = (steps: readonly Step[]): FileEntry[] => steps.flatMap((s) => (s.do === 'PUT' && s.to.kind === 'FILE' ? [s.to] : []));
const takenOut = (steps: readonly Step[]): FileEntry[] => steps.flatMap((s) => (s.do === 'TAKE' && s.from.kind === 'FILE' ? [s.from] : []));
export const keepingMine = (files: readonly string[]): Choices => Object.fromEntries(files.map((f) => [f, 'KEEP_MINE' as const]));

const failure = (err: unknown): Outcome<never> => cannot(isDiskFull(err) ? 'NO_SPACE' : 'DISK_ERROR');

/** What a rollback would do, for the author to read. It changes nothing. */
export async function previewRollback(p: Project, id: string, choices: Choices = {}): Promise<Outcome<RollbackPreview>> {
    const opened = await openProject(p);
    if (!opened.ok) return opened;
    const g = opened.value;
    return oneAtATime(g, async () => {
        try {
            const k = await known(g, id);
            if (!k.ok) return k;
            const { info, before, left } = k.value;
            const now = await takeManifest({ ...g, previous: left ?? before });
            if (!now.ok) return cannot(now.why, now.files);
            const size = await roomFor(g);
            if (!size.ok) return size;
            const plan = (said: Choices) => planRollback(before, left, now.value.manifest, said, declaredBy(g, info.declared, before));
            const first = plan(choices);
            // A repository, or a pipe, that has gone: nobody holds it, and moving something out of the way does not bring it back.
            const gone = first.blocked.filter((at) => before.get(at)?.kind === 'OTHER' && !now.value.manifest.has(at));
            const lost = [...gone, ...(await bringBack(g, info, wantedBack(first.steps)))].sort(byName);
            const { items, conflicts, blocked } = plan({ ...choices, ...keepingMine(lost) });
            return { ok: true, value: { items, conflicts, blocked, lost, leftKnown: left !== null, size: size.value } };
        } catch (err) {
            return failure(err);
        }
    });
}

export interface RolledBack {
    /** The checkpoint of just before: rolling THAT back takes this rollback back. */
    undoId: string;
    restored: string[];
    takenAway: string[];
    keptMine: string[];
    /** Came back as files of their own. */
    shared: string[];
    /** Now in the checkpoint's quarantine. */
    quarantined: string[];
    /** Not as they should be when they were read again. Empty is what is expected. */
    differs: string[];
    /** The editor did not load the files again. */
    reload: AdapterError | null;
    /** Our own folder in the project is still to be cleared (`resumeRollbacks`). The project itself is done. */
    leftovers: boolean;
}

export interface RollbackOptions {
    choices?: Choices;
    /** The bytes the author said yes to for the checkpoint of now. */
    confirmedBytes: number;
    editor?: OpenEditor;
    /** The caller's id for the checkpoint of now. */
    undoId?: string;
    signal?: AbortSignal;
}

/** Takes a batch back. A refusal means that the project is as it was, but for UNFINISHED, which `resumeRollbacks` ends. */
export async function rollBack(p: Project, id: string, o: RollbackOptions): Promise<Outcome<RolledBack>> {
    const opened = await openProject(p);
    if (!opened.ok) return opened;
    const g = opened.value;
    const choices = o.choices ?? {};
    return oneAtATime(g, async () => {
        let swap: Swap | null = null;
        let undo: CheckpointInfo | null = null;
        let moving = false;
        try {
            if ((await pendingRollbacks(g)).length > 0) return refuse('ROLLBACK_PENDING', 'ROLLBACK_PENDING');
            const k = await known(g, id);
            if (!k.ok) return k;
            const { info, before, left } = k.value;
            const ready = await editorProblem(o.editor);
            if (!ready.ok) return ready;

            const first = await takeManifest({ ...g, previous: left ?? before, signal: o.signal });
            if (!first.ok) return cannot(first.why, first.files);
            const plan = planRollback(before, left, first.value.manifest, choices);
            const early = await problemOf(g, plan);
            if (early) return early;
            const lost = await bringBack(g, info, wantedBack(plan.steps), o.signal);
            if (lost.length > 0) return cannot('GONE_FROM_GIT', lost); // the caller keeps them as they are, or nothing moves

            const undoId = o.undoId ?? randomUUID();
            const taken = await takeNow(g, 'UNDO', { id: undoId, confirmedBytes: o.confirmedBytes, declared: [...new Set(plan.steps.map((s) => s.path))], signal: o.signal });
            if (!taken.ok) return taken;
            undo = taken.value;
            const now = await loadManifest(g, undo, 'before');
            if (!now) return cannot('COPY_DAMAGED');
            const planned = planRollback(before, left, now, choices);
            const late = await problemOf(g, planned);
            if (late) return await callOff(g, null, undo, late);
            // The way back of the swap, and of this whole rollback, needs the bytes of now here, whatever Git holds of them.
            const absent = [...(await bringBack(g, undo, takenOut(planned.steps), o.signal)), ...(await bringBack(g, info, wantedBack(planned.steps), o.signal))];
            if (absent.length > 0) return await callOff(g, null, undo, cannot('GONE_FROM_GIT', absent));

            swap = await Swap.begin(g, { checkpointId: id, undoId, steps: planned.steps });
            const { damaged } = await swap.stage();
            if (damaged.length > 0) return await callOff(g, swap, undo, cannot('COPY_DAMAGED', damaged));
            const paths = [...new Set(planned.steps.map((s) => s.path))].filter((at): at is ProjectPath => isProjectPath(at));
            const released = o.editor ? await o.editor.release(paths) : null;
            if (released && (!released.ok || released.value.unsaved)) {
                await o.editor!.reload(paths);
                return await callOff(g, swap, undo, released.ok ? refuse('UNSAVED_WORK', 'EDITOR') : refuse(released.error.code, 'EDITOR', [], { editor: released.error }));
            }
            await g.disk.step('last look');
            const moved = await movedSince(g, planned.steps);
            moving = moved.length === 0;
            const end: SwapEnd = moving ? await swap.carryOut() : { end: 'BACK', trouble: { why: 'CHANGED_SINCE', files: moved }, theirs: [] };
            const reloaded = o.editor ? await o.editor.reload(paths) : null;
            if (end.end === 'UNFINISHED') return cannot('UNFINISHED', end.files);
            if (end.end === 'BACK') {
                const t = end.trouble;
                return await callOff(g, swap, undo, cannot(t?.why ?? 'DISK_ERROR', [...new Set([...(t?.files ?? []), ...end.theirs])], {}, t?.why === 'CHANGED_SINCE' || t?.why === 'IN_THE_WAY' ? 'ROLLBACK_CONFLICT' : undefined));
            }
            // the project is done: whatever goes wrong from here on is about our own folders
            const done = end.settled ? await finishUp(g, swap).catch(() => null) : null;
            return {
                ok: true,
                value: {
                    undoId,
                    restored: planned.steps.filter((s) => s.do === 'PUT').map((s) => s.path),
                    takenAway: planned.steps.filter((s) => s.do === 'TAKE' && s.keep).map((s) => s.path),
                    keptMine: planned.keptMine,
                    shared: planned.shared,
                    quarantined: done ?? [],
                    differs: await differing(g, planned.steps).catch(() => []),
                    reload: reloaded && !reloaded.ok ? reloaded.error : null,
                    leftovers: done === null,
                },
            };
        } catch (err) {
            if (moving) return cannot('UNFINISHED'); // the journal is open, and says where it stands
            return await callOff(g, swap, undo, failure(err) as { ok: false; error: Refusal });
        }
    });
}

/** Why a plan cannot be carried out as it is, or null. */
async function problemOf(g: Ground, planned: Planned): Promise<{ ok: false; error: Refusal } | null> {
    if (planned.conflicts.length > 0) return cannot('CHANGED_SINCE', planned.conflicts, {}, 'ROLLBACK_CONFLICT');
    if (planned.blocked.length > 0) return cannot('IN_THE_WAY', planned.blocked, {}, 'ROLLBACK_CONFLICT');
    if (planned.steps.length === 0) return cannot('NOTHING_TO_DO');
    const freeBytes = await g.disk.freeBytes(g.root);
    const neededBytes = CHECKPOINT_SPARE_BYTES + planned.steps.reduce((n, s) => n + (s.do === 'PUT' && s.to.kind === 'FILE' ? s.to.size : 0), 0);
    return freeBytes >= neededBytes ? null : cannot('NO_SPACE', [], { space: { neededBytes, freeBytes, disk: 'PROJECT' } }, 'CHECKPOINT_NO_SPACE');
}

/** Ends a rollback that moved nothing, or moved everything back. The checkpoint of now was for it alone, so it goes too. */
async function callOff(g: Ground, swap: Swap | null, undo: CheckpointInfo | null, why: { ok: false; error: Refusal }): Promise<{ ok: false; error: Refusal }> {
    try {
        if (swap) {
            await swap.abandon().catch(() => undefined); // a full disk takes no line; the plan can still be taken away
            await clearAfterBack(g, swap);
        }
        if (undo) await giveUp(g, undo, 'CALLED_OFF');
    } catch {
        // left as it is: `resumeRollbacks` clears it
    }
    return why;
}

/** After a swap that was undone, or never began: our folder in the project goes, and what nobody else holds is in the quarantine. */
async function clearAfterBack(g: Ground, swap: Swap): Promise<void> {
    if ((await swap.tidy('BACK')).length > 0) {
        const info = await readInfo(g, swap.plan.checkpointId);
        if (info) await saveInfo(g, await noteWeight(g, info));
    }
    await swap.close();
}

/** Files that are no longer as the checkpoint of now has them. A quick look, so that nothing moves for a rollback that cannot be. */
async function movedSince(g: Ground, steps: readonly Step[]): Promise<string[]> {
    const moved: string[] = [];
    for (const s of steps) {
        if (s.do !== 'TAKE') continue;
        const place = await placeOf(g.root, s.path);
        const there = place.ok ? await look(place.absolute) : null;
        if (place.ok && there && isUntouched(s.from, there)) continue;
        const is = place.ok ? await readEntry(place.absolute, s.path, g.disk) : undefined;
        if (is === 'MOVING' || !sameEntry(is, s.from)) moved.push(s.path);
    }
    return moved;
}

/** Reads back every file that came back, and asks for every one that went. */
async function differing(g: Ground, steps: readonly Step[]): Promise<string[]> {
    const wanted = new Map<string, Entry | undefined>();
    for (const s of steps) if (s.do === 'TAKE' || s.do === 'PUT') wanted.set(s.path, s.do === 'PUT' ? s.to : wanted.get(s.path));
    const differs: string[] = [];
    for (const [at, e] of wanted) {
        const place = await placeOf(g.root, at);
        const is = place.ok ? await readEntry(place.absolute, at, g.disk) : undefined;
        const right = e ? is !== 'MOVING' && sameEntry(is, e) : !is || (is !== 'MOVING' && is.kind === 'FOLDER');
        if (!right) differs.push(at);
    }
    return differs;
}

/**
 * After the swap: our folder in the project is cleared, and both checkpoints say what happened. What the rollback LEFT is
 * worked out from its steps, never looked up: after a crash a look would take the author's own later work for ours.
 */
async function finishUp(g: Ground, swap: Swap): Promise<string[]> {
    const { checkpointId, undoId, steps } = swap.plan;
    const quarantined = await swap.tidy('SWAPPED');
    const undo = await readInfo(g, undoId);
    const now = undo ? await loadManifest(g, undo, 'before') : null;
    if (undo && now) await saveInfo(g, { ...undo, declared: [...new Set(steps.map((s) => s.path))], afterSha256: await saveManifest(g, undoId, 'after', afterSteps(now, steps)), afterLate: false });
    await g.disk.step('undo noted');
    const info = await readInfo(g, checkpointId);
    if (info) await saveInfo(g, { ...(quarantined.length > 0 ? await noteWeight(g, info) : info), state: 'ROLLED_BACK', rolledBackAt: info.rolledBackAt ?? g.disk.now().toISOString() });
    await swap.close();
    return quarantined;
}

export interface Resumed {
    checkpointId: string;
    /** ROLLED_BACK, or AS_BEFORE: the project is whole either way. UNFINISHED: try again; `files` could not be moved. */
    end: 'ROLLED_BACK' | 'AS_BEFORE' | 'UNFINISHED';
    files: string[];
}

/**
 * At the start of the tool host, before anything else is done to the project: ends every rollback that was cut off, and
 * gives up what was only half copied. Safe to call at any time.
 */
export async function resumeRollbacks(p: Project): Promise<Outcome<Resumed[]>> {
    const opened = await openProject(p);
    if (!opened.ok) return opened;
    const g = opened.value;
    return oneAtATime(g, async () => {
        try {
            const resumed: Resumed[] = [];
            for (const { id } of await pendingRollbacks(g)) {
                const end = await resumeOne(g, id).catch((): Omit<Resumed, 'checkpointId'> => ({ end: 'UNFINISHED', files: [] }));
                resumed.push({ checkpointId: id, ...end });
            }
            const needed = new Set<string>();
            for (const { id } of await pendingRollbacks(g)) needed.add((await Swap.find(g, id))?.plan.undoId ?? '');
            for (const info of await listInfos(g)) {
                if (info.state === 'WRITING' && info.takenBy !== THIS_RUN) await giveUp(g, info, 'CUT_OFF');
                // the checkpoint of just before a rollback that never came to move anything
                if (info.kind === 'UNDO' && info.state === 'READY' && !info.afterSha256 && !needed.has(info.id) && !needed.has('')) await giveUp(g, info, 'CALLED_OFF');
                else if (info.kind === 'BATCH' && info.state === 'READY' && (info.afterSha256 || info.takenBy !== THIS_RUN) && info.kept?.sought === false) await seek(g, info).catch(() => undefined);
            }
            return { ok: true, value: resumed };
        } catch (err) {
            return failure(err);
        }
    });
}

/** A batch, or the look after it, that was cut off: what has changed is brought in once, while Git most likely still has it. */
async function seek(g: Ground, info: CheckpointInfo): Promise<void> {
    const before = await loadManifest(g, info, 'before');
    if (!before) return;
    let after = await loadManifest(g, info, 'after');
    if (!after) {
        const now = await takeManifest({ ...g, previous: before });
        if (!now.ok) return;
        after = now.value.manifest;
    }
    if ((await bringBack(g, info, filesOf(before, changedPaths(before, after)))).length > 0) return;
    const seen = await readInfo(g, info.id);
    if (seen?.kept) await saveInfo(g, { ...seen, kept: { ...seen.kept, sought: true } });
}

/**
 * The author no longer trusts the project's files: everything a rollback may still ask Git for is brought in, and then the
 * marks go. A checkpoint this cannot be done for whole, for want of room or of an answer, keeps its mark; ask again later.
 */
export async function leaveGit(p: Project): Promise<Outcome<{ stillThere: number }>> {
    const opened = await openProject(p);
    if (!opened.ok) return opened;
    const g = opened.value;
    return oneAtATime(g, async () => {
        try {
            let stillThere = 0;
            for (const { id, state, kept } of await listInfos(g)) {
                if (state !== 'READY' && state !== 'ROLLED_BACK') continue;
                if (!kept) {
                    if (!((await g.versionControl?.unpin(id, g.root)) ?? true)) stillThere++; // one that could not be taken away the last time
                    continue;
                }
                const k = await known(g, id);
                if (!k.ok) continue;
                const { info, before, left } = k.value;
                const held = await heldBy(g, id);
                const old = filesOf(before, left ? changedPaths(before, left) : before.keys()).filter((e) => !held.has(e.sha256));
                const fits = (await g.disk.freeBytes(g.store)) >= CHECKPOINT_SPARE_BYTES + old.reduce((n, e) => n + e.size, 0);
                if (!fits || (await bringBack(g, info, old)).length > 0) {
                    stillThere++;
                    continue;
                }
                const now = await readInfo(g, id);
                if (now) await saveInfo(g, { ...now, kept: null });
                await forgetLeft(g, id);
                if (!((await g.versionControl?.unpin(id, g.root)) ?? true)) stillThere++;
            }
            return { ok: true, value: { stillThere } };
        } catch (err) {
            return failure(err);
        }
    });
}

/** Whether a rollback that was cut off is one of this very folder: under another link, or another name. */
export async function wasCutOffHere(p: Project): Promise<boolean> {
    const opened = await openProject(p);
    if (!opened.ok) return false;
    for (const { id } of await pendingRollbacks(opened.value)) if (await (await Swap.find(opened.value, id))?.wasBegunHere()) return true;
    return false;
}

async function resumeOne(g: Ground, id: string): Promise<Omit<Resumed, 'checkpointId'>> {
    const swap = await Swap.find(g, id);
    if (!swap || !(await swap.isHere())) return { end: 'UNFINISHED', files: [] };
    await swap.mend();
    const end = await swap.carryOut();
    if (end.end === 'UNFINISHED') return end;
    if (end.end === 'SWAPPED') {
        if (!end.settled) return { end: 'UNFINISHED', files: [] };
        await finishUp(g, swap);
        return { end: 'ROLLED_BACK', files: [] };
    }
    await clearAfterBack(g, swap);
    const undo = await readInfo(g, swap.plan.undoId);
    if (undo?.kind === 'UNDO' && undo.state === 'READY') await giveUp(g, undo, 'CALLED_OFF');
    return { end: 'AS_BEFORE', files: [...new Set([...(end.trouble?.files ?? []), ...end.theirs])].sort(byName) };
}

/** The questions of `OpenEditor`, asked of an adapter. `call` makes each call's own id and time limit. */
export function openEditorOf(adapter: EditorAdapter, session: Session, call: () => CallOptions): OpenEditor {
    return {
        ask: () => adapter.read(session, { limit: 1 }, call()),
        release: (paths) => adapter.rollback(session, { phase: 'RELEASE', paths }, call()),
        reload: (paths) => adapter.rollback(session, { phase: 'RELOAD', paths }, call()),
    };
}

/** Where the quarantine of a rollback is, for the page to name. */
export const quarantineFolder = (p: Pick<Project, 'storeFolder'>, checkpointId: string, undoId: string): string => path.join(p.storeFolder, checkpointId, 'quarantine', undoId);
