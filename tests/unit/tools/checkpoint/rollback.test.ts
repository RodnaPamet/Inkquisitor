/** Taking a batch back (Phase 13.3): byte for byte, and nothing of the author's lost on the way. */
import { chmod, link, lstat, mkdir, open, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { previewRollback, resumeRollbacks, rollBack, type RolledBack, type RollbackOptions } from '@/lib/tools/checkpoint/rollback';
import { finishBatch, listCheckpoints, takeCheckpoint, type OpenEditor, type Outcome } from '@/lib/tools/checkpoint/store';
import { batch, makeBench, PLENTY, take, valueOf, type Bench } from '../../../helpers/checkpoints';

let b: Bench;
beforeEach(async () => {
    b = await makeBench();
});
afterEach(() => b.clean());

const back = (id: string, o: Partial<RollbackOptions> = {}): Promise<Outcome<RolledBack>> => rollBack(b.project, id, { confirmedBytes: PLENTY, ...o });
const conflict = (...files: string[]) => ({ ok: false, error: { code: 'ROLLBACK_CONFLICT', files } });

it('a batch that changes, adds and removes comes back byte for byte: links, bits and empty folders too, and again when that is taken back', async () => {
    await b.set({ 'Art/gate.txt': 'gate', 'Art/tower.bin': Buffer.from([0, 255, 13, 10, 0]), 'run.sh': '#!/bin/sh', 'Old/gone.txt': 'gone', 'Same/two.txt': 'gate', 'to-gate': { link: 'Art/gate.txt' }, 'to-old': { link: 'Old' }, away: { link: '/nowhere/at/all' }, 'becomes-folder': 'a file' });
    await mkdir(path.join(b.root, 'Empty'));
    await chmod(path.join(b.root, 'run.sh'), 0o751);
    await b.set({ 'becomes-file/deep/x.txt': 'x' });
    const before = await b.picture();
    const { id } = await batch(b, [], async () => {
        await b.set({ 'Art/gate.txt': 'another gate', 'New/deep/file.txt': 'new', 'Old/gone.txt': null, Empty: null, away: null, 'to-old': null, 'becomes-folder': null, 'becomes-file': null });
        await b.set({ Old: null, away: { link: '/somewhere/else' }, 'to-old': 'no link any more', 'becomes-folder/in.txt': 'in', 'becomes-file': 'now a file', 'New/link': { link: '../Art' } });
        await chmod(path.join(b.root, 'run.sh'), 0o600);
        await chmod(path.join(b.root, 'Art'), 0o700);
        await mkdir(path.join(b.root, 'NewEmpty'));
    });
    const after = await b.picture();
    const done = valueOf(await back(id));
    expect(await b.picture()).toEqual(before);
    expect(done).toMatchObject({ differs: [], leftovers: false, reload: null, keptMine: [] });
    expect(done.takenAway).toEqual(['New/deep/file.txt', 'New/link', 'becomes-folder/in.txt']);
    expect(done.quarantined).toEqual(['New/deep/file.txt', 'New/link', 'becomes-folder/in.txt']);
    expect(valueOf(await listCheckpoints(b.project)).map((c) => [c.id, c.kind, c.state])).toEqual([
        [done.undoId, 'UNDO', 'READY'],
        [id, 'BATCH', 'ROLLED_BACK'],
    ]);
    // the rollback is one more thing that can be taken back
    valueOf(await back(done.undoId));
    expect(await b.picture()).toEqual(after);
    valueOf(await back(id));
    expect(await b.picture()).toEqual(before);
});

it('what the batch had made is in the quarantine, with its old name and its bytes', async () => {
    const { id } = await batch(b, [], () => b.set({ 'New/a.txt': 'made by the batch' }));
    const { undoId } = valueOf(await back(id));
    const kept = path.join(b.project.storeFolder, id, 'quarantine', undoId);
    const names = JSON.parse(await readFile(path.join(kept, 'names.json'), 'utf8')) as Record<string, { path: string }>;
    const [[n, { path: at }]] = Object.entries(names);
    expect([at, await readFile(path.join(kept, n), 'utf8')]).toEqual(['New/a.txt', 'made by the batch']);
    expect(await b.picture()).toEqual({});
});

it('a file edited by hand after the batch stops the rollback, all of them are named, and nothing changed', async () => {
    await b.set({ 'a.txt': 'a', 'b.txt': 'b', 'c.txt': 'c', 'd.txt': 'd' });
    const { id } = await batch(b, [], () => b.set({ 'a.txt': 'a2', 'b.txt': 'b2', 'c.txt': 'c2', 'd.txt': null, 'e.txt': 'e2', 'f.txt': 'f2' }));
    await b.set({ 'b.txt': 'by hand', 'd.txt': 'made again by hand', 'e.txt': 'e by hand', 'f.txt': null, 'other.txt': 'elsewhere' });
    const now = await b.picture();
    expect(await back(id)).toMatchObject(conflict('b.txt', 'd.txt', 'e.txt'));
    expect(await b.picture()).toEqual(now);
    expect(valueOf(await listCheckpoints(b.project))).toHaveLength(1); // no copy was made for nothing
    expect(valueOf(await previewRollback(b.project, id))).toMatchObject({ conflicts: ['b.txt', 'd.txt', 'e.txt'], leftKnown: true });

    // the author picks for each one; what is put back over their edit is still in the checkpoint of just before
    const done = valueOf(await back(id, { choices: { 'b.txt': 'KEEP_MINE', 'd.txt': 'PUT_BACK', 'e.txt': 'KEEP_MINE' } }));
    expect(await b.picture()).toEqual({ 'a.txt': 'file 644 a', 'b.txt': 'file 644 by hand', 'c.txt': 'file 644 c', 'd.txt': 'file 644 d', 'e.txt': 'file 644 e by hand', 'other.txt': 'file 644 elsewhere' });
    expect(done.keptMine).toEqual(['b.txt', 'e.txt']);
    valueOf(await back(done.undoId));
    expect(await b.picture()).toEqual(now);
});

it('a file the author put back by hand is no conflict, and one whose bits alone moved is', async () => {
    await b.set({ 'a.txt': 'a', 'b.txt': 'b' });
    const { id } = await batch(b, [], () => b.set({ 'a.txt': 'a2', 'b.txt': 'b2' }));
    await b.set({ 'a.txt': 'a' });
    await chmod(path.join(b.root, 'b.txt'), 0o600);
    expect(await back(id)).toMatchObject(conflict('b.txt'));
    await chmod(path.join(b.root, 'b.txt'), 0o644);
    valueOf(await back(id));
    expect(await b.picture()).toEqual({ 'a.txt': 'file 644 a', 'b.txt': 'file 644 b' });
    expect(await back(id)).toMatchObject({ ok: false, error: { why: 'NOTHING_TO_DO' } });
});

it('a later batch on the same file has to be taken back first', async () => {
    await b.set({ 'a.txt': '1' });
    const first = await batch(b, [], () => b.set({ 'a.txt': '2' }));
    const second = await batch(b, [], () => b.set({ 'a.txt': '3' }));
    expect(await back(first.id)).toMatchObject(conflict('a.txt'));
    valueOf(await back(second.id));
    valueOf(await back(first.id));
    expect(await b.picture()).toEqual({ 'a.txt': 'file 644 1' });
});

it('a folder the batch made stays when the author has something in it, and so does what they keep', async () => {
    const { id } = await batch(b, [], () => b.set({ 'New/a.txt': 'a', 'New/b.txt': 'b', 'New/sub/c.txt': 'c' }));
    await b.set({ 'New/mine.txt': 'mine' });
    valueOf(await back(id, { choices: { 'New/b.txt': 'KEEP_MINE' } }));
    expect(await b.picture()).toEqual({ New: 'folder 755', 'New/b.txt': 'file 644 b', 'New/mine.txt': 'file 644 mine' });
});

it('a file cannot come back where a folder now holds something of the author, and a folder not where they have a file', async () => {
    await b.set({ thing: 'a file', 'Dir/x.txt': 'x' });
    const { id } = await batch(b, [], async () => {
        await b.set({ thing: null, Dir: null });
        await b.set({ 'thing/made.txt': 'made' });
    });
    await b.set({ 'thing/mine.txt': 'mine', Dir: 'a file of theirs' });
    const now = await b.picture();
    expect(await back(id)).toMatchObject(conflict('Dir'));
    expect(await back(id, { choices: { Dir: 'KEEP_MINE' } })).toMatchObject(conflict('Dir/x.txt', 'thing'));
    expect(await b.picture()).toEqual(now);
});

it('a folder the author removed since is made again for a file that comes back into it', async () => {
    await b.set({ 'Deep/er/x.txt': 'x', 'Deep/er/y.txt': 'y' });
    const { id } = await batch(b, [], () => b.set({ 'Deep/er/x.txt': 'x2' }));
    await b.set({ Deep: null });
    expect(await back(id)).toMatchObject(conflict('Deep/er/x.txt'));
    valueOf(await back(id, { choices: { 'Deep/er/x.txt': 'PUT_BACK' } }));
    expect(await b.picture()).toEqual({ Deep: 'folder 755', 'Deep/er': 'folder 755', 'Deep/er/x.txt': 'file 644 x' });
});

it('a folder swapped for a link since leads nowhere: nothing outside the project is read or written', async () => {
    await b.set({ 'Art/x.txt': 'x' });
    const outside = path.join(b.top, 'outside');
    await mkdir(outside);
    await writeFile(path.join(outside, 'x.txt'), 'x2'); // just what the batch left
    const { id } = await batch(b, [], () => b.set({ 'Art/x.txt': 'x2' }));
    await b.set({ Art: null });
    await b.set({ Art: { link: outside } });
    expect(await back(id)).toMatchObject(conflict('Art/x.txt'));
    expect(await back(id, { choices: { 'Art/x.txt': 'PUT_BACK' } })).toMatchObject(conflict('Art/x.txt'));
    expect(await readFile(path.join(outside, 'x.txt'), 'utf8')).toBe('x2');
    // and when the BATCH swapped it, the link goes and the folder comes back
    await b.set({ Art: null });
    await b.set({ 'Art/x.txt': 'x' });
    const again = await batch(b, [], async () => {
        await b.set({ Art: null });
        await b.set({ Art: { link: outside } });
    });
    valueOf(await back(again.id));
    expect(await b.picture()).toEqual({ Art: 'folder 755', 'Art/x.txt': 'file 644 x' });
    expect(await readdir(outside)).toEqual(['x.txt']);
});

describe('two names of one file', () => {
    it('both come back with their bytes, as files of their own, and the page is told; a name outside keeps what was written', async () => {
        await b.set({ 'one.txt': 'before' });
        const outside = path.join(b.top, 'outside.txt');
        await link(path.join(b.root, 'one.txt'), path.join(b.root, 'two.txt'));
        await link(path.join(b.root, 'one.txt'), outside);
        const { id, end } = await batch(b, ['one.txt'], () => b.set({ 'one.txt': 'written in place' }));
        expect(end).toMatchObject({ stop: 'UNDECLARED_WRITE', changes: [{ path: 'one.txt', declared: true }, { path: 'two.txt', declared: false }] });
        const done = valueOf(await back(id));
        expect(done.shared).toEqual(['one.txt', 'two.txt']);
        expect(await b.picture()).toEqual({ 'one.txt': 'file 644 before', 'two.txt': 'file 644 before' });
        expect(await readFile(outside, 'utf8')).toBe('written in place');
    });

    it('nothing in the project ever shares a file with the store: writing in place reaches no copy', async () => {
        await b.set({ 'a.txt': 'before' });
        const { id } = await batch(b, [], () => b.set({ 'a.txt': 'after' }));
        const done = valueOf(await back(id));
        expect((await stat(path.join(b.root, 'a.txt'))).nlink).toBe(1);
        await b.set({ 'a.txt': 'over the restored one' }); // in place: the same file on the disk
        expect(await back(done.undoId)).toMatchObject(conflict('a.txt'));
        valueOf(await back(id, { choices: { 'a.txt': 'PUT_BACK' } }));
        expect(await b.picture()).toEqual({ 'a.txt': 'file 644 before' });
    });
});

it('a file that comes back has the time of now, so that a tool sees it changed', async () => {
    await b.set({ 'a.txt': 'before' });
    await utimes(path.join(b.root, 'a.txt'), 1_000_000_000, 1_000_000_000);
    const { id } = await batch(b, [], () => b.set({ 'a.txt': 'after' }));
    const written = (await stat(path.join(b.root, 'a.txt'))).mtimeMs;
    valueOf(await back(id));
    expect((await stat(path.join(b.root, 'a.txt'))).mtimeMs).toBeGreaterThanOrEqual(written);
});

describe('when nobody knows how the batch left the files', () => {
    it('a batch without a second look asks about every file', async () => {
        await b.set({ 'a.txt': 'a' });
        const { id } = await take(b);
        await b.set({ 'a.txt': 'a2', 'New/n.txt': 'n' });
        expect(valueOf(await previewRollback(b.project, id))).toMatchObject({ leftKnown: false, conflicts: ['New/n.txt', 'a.txt'] });
        expect(await back(id)).toMatchObject(conflict('New/n.txt', 'a.txt'));
        valueOf(await back(id, { choices: { 'a.txt': 'PUT_BACK', 'New/n.txt': 'PUT_BACK' } }));
        expect(await b.picture()).toEqual({ 'a.txt': 'file 644 a' });
    });

    it('so does a second look by a later run of the program, which cannot tell the author from the batch', async () => {
        await b.set({ 'a.txt': 'a' });
        const { id } = await take(b);
        const note = path.join(b.project.storeFolder, id, 'checkpoint.json');
        await writeFile(note, JSON.stringify({ ...JSON.parse(await readFile(note, 'utf8')), takenBy: 'an-earlier-run' }));
        await b.set({ 'a.txt': 'a2' });
        expect(valueOf(await finishBatch(b.project, id))).toMatchObject({ late: true });
        expect(await back(id)).toMatchObject(conflict('a.txt'));
    });
});

describe('something moves while the rollback works', () => {
    /** Runs `then` once, at the n-th time a step of this name is reached. */
    const at = (name: string, n: number, then: () => Promise<void>) => {
        let seen = 0;
        b.project.disk = { ...b.project.disk, step: async (s) => void (s === name && ++seen === n && (await then())) };
    };
    const start = async () => {
        await b.set({ 'a.txt': 'a', 'b.txt': 'b', 'c.txt': 'c' });
        return (await batch(b, [], () => b.set({ 'a.txt': 'a2', 'b.txt': 'b2', 'c.txt': 'c2', 'd.txt': 'd2' }))).id;
    };

    it.each(['last look', 'before take', 'taken'])('a save at "%s" is kept, and everything else is as it was', async (name) => {
        const id = await start();
        // `taken`: a program that still has the file open writes into it where it now lies
        const file = await open(path.join(b.root, 'b.txt'), 'r+');
        try {
            at(name, name === 'last look' ? 1 : 3, () => file.write('saved by the author', 0).then(() => undefined));
            expect(await back(id)).toMatchObject(conflict('b.txt'));
        } finally {
            await file.close();
        }
        expect(await b.picture()).toEqual({ 'a.txt': 'file 644 a2', 'b.txt': 'file 644 saved by the author', 'c.txt': 'file 644 c2', 'd.txt': 'file 644 d2' });
        expect(valueOf(await resumeRollbacks(b.project))).toEqual([]);
        b.project.disk = { ...b.project.disk, step: async () => undefined };
        valueOf(await back(id, { choices: { 'b.txt': 'KEEP_MINE' } }));
        expect(await b.picture()).toMatchObject({ 'a.txt': 'file 644 a', 'b.txt': 'file 644 saved by the author' });
    });

    it('a new file saved onto a name that is free for a moment is never written over, and what lay there is kept', async () => {
        const id = await start();
        at('taken', 3, () => b.set({ 'b.txt': 'saved whole by the author' }));
        expect(await back(id)).toMatchObject(conflict('b.txt'));
        expect(await b.picture()).toEqual({ 'a.txt': 'file 644 a2', 'b.txt': 'file 644 saved whole by the author', 'c.txt': 'file 644 c2', 'd.txt': 'file 644 d2' });
        const kept = path.join(b.project.storeFolder, id, 'quarantine');
        const [undoId] = await readdir(kept);
        const texts = await Promise.all((await readdir(path.join(kept, undoId))).map((n) => readFile(path.join(kept, undoId, n), 'utf8')));
        expect(texts).toContain('b2');
    });

    it('a new file that comes in the very moment of placing is not written over either', async () => {
        const id = await start();
        at('before place', 2, () => b.set({ 'b.txt': 'saved whole by the author' }));
        expect(await back(id)).toMatchObject(conflict('b.txt'));
        expect(await b.picture()).toEqual({ 'a.txt': 'file 644 a2', 'b.txt': 'file 644 saved whole by the author', 'c.txt': 'file 644 c2', 'd.txt': 'file 644 d2' });
    });

    it('a folder swapped for a link in the middle leads nowhere', async () => {
        const outside = path.join(b.top, 'outside');
        await mkdir(outside);
        await writeFile(path.join(outside, 'x.txt'), 'x2'); // just what the batch left
        await b.set({ 'Art/x.txt': 'x' });
        const { id } = await batch(b, [], () => b.set({ 'Art/x.txt': 'x2' }));
        at('last look', 1, async () => {
            await b.set({ Art: null });
            await b.set({ Art: { link: outside } });
        });
        expect(await back(id)).toMatchObject(conflict('Art/x.txt'));
        expect(await readdir(outside)).toEqual(['x.txt']);
        expect(await readFile(path.join(outside, 'x.txt'), 'utf8')).toBe('x2');
    });

    it('a file changed again right after it came back is the author\'s when the rest goes back', async () => {
        const id = await start();
        at('before take', 3, async () => {
            await b.set({ 'a.txt': 'the author was quick', 'b.txt': 'and here too' });
        });
        expect(await back(id)).toMatchObject({ ok: false, error: { code: 'ROLLBACK_CONFLICT', files: ['b.txt', 'a.txt'] } });
        expect(await b.picture()).toEqual({ 'a.txt': 'file 644 the author was quick', 'b.txt': 'file 644 and here too', 'c.txt': 'file 644 c2', 'd.txt': 'file 644 d2' });
    });

    it('what is written into a file already taken away, after it was looked at, goes to the quarantine and is not deleted', async () => {
        const id = await start();
        const file = await open(path.join(b.root, 'b.txt'), 'r+');
        try {
            at('made PUT', 3, () => file.write('late words', 0).then(() => undefined));
            const done = valueOf(await back(id));
            expect(done.quarantined).toEqual(['b.txt', 'd.txt']);
        } finally {
            await file.close();
        }
        expect(await b.picture()).toMatchObject({ 'b.txt': 'file 644 b' });
    });

    it('a file a program holds changes nothing and is named', async () => {
        const id = await start();
        const now = await b.picture();
        const held = async (from: string, to: string) => {
            if (from.endsWith(`${path.sep}c.txt`)) throw Object.assign(new Error('held'), { code: 'EBUSY' });
            await rename(from, to);
        };
        b.project.disk = { ...b.project.disk, rename: held };
        expect(await back(id)).toMatchObject({ ok: false, error: { code: 'ROLLBACK_REFUSED', why: 'FILE_HELD', files: ['c.txt'] } });
        expect(await b.picture()).toEqual(now);
    });

    it('when the way back is held too it says so, nothing else starts, and the next try ends it', async () => {
        const id = await start();
        const now = await b.picture();
        const free = b.project.disk;
        const held = async (from: string, to: string) => {
            if (from.endsWith(`${path.sep}c.txt`) || (from.endsWith(`${path.sep}a.txt`) && to.includes('staged'))) throw Object.assign(new Error('held'), { code: 'EPERM' });
            await rename(from, to);
        };
        b.project.disk = { ...free, rename: held };
        expect(await back(id)).toMatchObject({ ok: false, error: { why: 'UNFINISHED', files: ['a.txt'] } });
        expect(await takeCheckpoint(b.project, { writes: [], confirmedBytes: PLENTY })).toMatchObject({ ok: false, error: { code: 'ROLLBACK_PENDING' } });
        expect(valueOf(await resumeRollbacks(b.project))).toMatchObject([{ end: 'UNFINISHED', files: ['a.txt'] }]);
        b.project.disk = free;
        expect(valueOf(await resumeRollbacks(b.project))).toEqual([{ checkpointId: id, end: 'AS_BEFORE', files: [] }]);
        expect(await b.picture()).toEqual(now);
    });

    it.each(['before note DO', 'before note STAGED', 'before note SWAPPED', 'quarantine full', 'undo noted'])('a disk that is full from "%s" on leaves the project whole, and the next try clears up', async (from) => {
        const id = await start();
        const [now, free] = [await b.picture(), b.project.disk];
        let seen = 0;
        let full = false;
        b.project.disk = {
            ...free,
            step: async (name) => {
                full ||= name === from && ++seen === (from === 'before note DO' ? 4 : 1);
                if (full && (name.startsWith('before note') || name === from)) throw Object.assign(new Error('full'), { code: 'ENOSPC' });
            },
        };
        const done = await back(id);
        const swapped = ['before note SWAPPED', 'quarantine full', 'undo noted'].includes(from);
        expect(done.ok).toBe(swapped);
        if (done.ok) expect(done.value.leftovers).toBe(from !== 'before note SWAPPED');
        const files = (p: Record<string, string>) => Object.fromEntries(Object.entries(p).filter(([at]) => !at.startsWith('.inkquisitor')));
        const wanted = swapped ? { 'a.txt': 'file 644 a', 'b.txt': 'file 644 b', 'c.txt': 'file 644 c' } : now;
        expect(files(await b.picture())).toEqual(wanted);
        b.project.disk = free;
        expect(valueOf(await resumeRollbacks(b.project)).filter((r) => r.end === 'UNFINISHED')).toEqual([]);
        expect(await b.picture()).toEqual(wanted);
        expect(valueOf(await resumeRollbacks(b.project))).toEqual([]);
    });
});

it('a disk without hard links, and a store on another disk, give the same end', async () => {
    await b.set({ 'a.txt': 'a' });
    const before = await b.picture();
    const { id } = await batch(b, [], () => b.set({ 'a.txt': 'a2', 'new.txt': 'n' }));
    const stagedElsewhere = async (from: string, to: string) => {
        if (from.startsWith(b.root) !== to.startsWith(b.root)) throw Object.assign(new Error('another disk'), { code: 'EXDEV' });
        await rename(from, to);
    };
    b.project.disk = { ...b.project.disk, rename: stagedElsewhere };
    const done = valueOf(await back(id));
    expect(await b.picture()).toEqual(before);
    expect(done).toMatchObject({ quarantined: ['new.txt'], leftovers: false });
});

it('a damaged copy is found before anything moves', async () => {
    await b.set({ 'a.txt': 'a', 'b.txt': 'b' });
    const { id } = await batch(b, [], () => b.set({ 'a.txt': 'a2', 'b.txt': 'b2' }));
    const now = await b.picture();
    const copies = path.join(b.project.storeFolder, id, 'copies');
    for (const two of await readdir(copies)) for (const f of await readdir(path.join(copies, two))) if ((await readFile(path.join(copies, two, f), 'utf8')) === 'b') await writeFile(path.join(copies, two, f), 'rot');
    expect(await back(id)).toMatchObject({ ok: false, error: { why: 'COPY_DAMAGED', files: ['b.txt'] } });
    expect(await b.picture()).toEqual(now);
    await writeFile(path.join(b.project.storeFolder, id, 'before.jsonl'), '');
    expect(await back(id)).toMatchObject({ ok: false, error: { why: 'COPY_DAMAGED' } });
});

it('no room for what comes back, on either disk, is refused with both numbers and changes nothing', async () => {
    await b.set({ 'a.txt': 'a' });
    const { id } = await batch(b, [], () => b.set({ 'a.txt': 'a2' }));
    b.project.disk = { ...b.project.disk, freeBytes: async (folder) => (folder === b.root ? 10 : PLENTY) };
    expect(await back(id)).toMatchObject({ ok: false, error: { code: 'CHECKPOINT_NO_SPACE', space: { disk: 'PROJECT', freeBytes: 10, neededBytes: 1_024 ** 3 + 1 } } });
    b.project.disk = { ...b.project.disk, freeBytes: async (folder) => (folder === b.root ? PLENTY : 10) };
    expect(await back(id)).toMatchObject({ ok: false, error: { code: 'CHECKPOINT_NO_SPACE', space: { disk: 'STORE', freeBytes: 10 } } });
    expect(await back(id, { confirmedBytes: 0 })).toMatchObject({ ok: false, error: { why: 'SIZE_NOT_CONFIRMED' } });
    expect(await b.picture()).toEqual({ 'a.txt': 'file 644 a2' });
});

it('our own folder in the project stays when it was there, with what is in it', async () => {
    await b.set({ '.inkquisitor/project.json': '{}', '.inkquisitor/local/plans/p.json': 'plan', 'a.txt': 'a' });
    const { id } = await batch(b, [], () => b.set({ 'a.txt': 'a2' }));
    valueOf(await back(id));
    expect(await b.picture()).toMatchObject({ '.inkquisitor/project.json': 'file 644 {}', '.inkquisitor/local/plans/p.json': 'file 644 plan', 'a.txt': 'file 644 a' });
    expect(await readdir(path.join(b.root, '.inkquisitor/local'))).toEqual(['plans']);
});

it('a link where our folder should be is not followed', async () => {
    await b.set({ 'a.txt': 'a' });
    const { id } = await batch(b, [], () => b.set({ 'a.txt': 'a2' }));
    const outside = path.join(b.top, 'outside');
    await mkdir(outside);
    await b.set({ '.inkquisitor': { link: outside } });
    expect(await back(id)).toMatchObject({ ok: false, error: { why: 'DISK_ERROR' } });
    expect([await readdir(outside), (await b.picture())['a.txt']]).toEqual([[], 'file 644 a2']);
});

describe('with the editor open', () => {
    const state = { stateSha256: 'a'.repeat(64), unsaved: false, busy: 'NO', objects: [], truncated: false } as const;
    const editor = (o: { unsaved?: boolean; busy?: boolean; release?: 'BUSY' } = {}) => {
        const said: string[] = [];
        const ok = { ok: true, value: { ...state, unsaved: o.unsaved ?? false, busy: o.busy ? 'PLAYING' : 'NO' } } as never;
        const e: OpenEditor = {
            ask: async () => (said.push('ask'), ok),
            release: async (p) => (said.push(`release ${p.join()} ${(await b.picture())['a.txt']}`), o.release ? { ok: false, error: { code: o.release, retry: 'SAFE' } } : ok),
            reload: async (p) => (said.push(`reload ${p.join()} ${(await b.picture())['a.txt']}`), ok),
        };
        return { e, said };
    };
    let id: string;
    beforeEach(async () => {
        await b.set({ 'a.txt': 'a' });
        ({ id } = await batch(b, [], () => b.set({ 'a.txt': 'a2' })));
    });

    it('it lets go before the swap and loads after it', async () => {
        const { e, said } = editor();
        valueOf(await back(id, { editor: e }));
        expect(said).toEqual(['ask', 'release a.txt file 644 a2', 'reload a.txt file 644 a']);
    });

    it('unsaved work, a busy editor and one that will not let go each change nothing', async () => {
        expect(await back(id, { editor: editor({ unsaved: true }).e })).toMatchObject({ ok: false, error: { code: 'UNSAVED_WORK' } });
        expect(await back(id, { editor: editor({ busy: true }).e })).toMatchObject({ ok: false, error: { code: 'BUSY' } });
        const { e, said } = editor({ release: 'BUSY' });
        expect(await back(id, { editor: e })).toMatchObject({ ok: false, error: { code: 'BUSY', why: 'EDITOR' } });
        expect(said.at(-1)).toMatch(/^reload/);
        expect(await b.picture()).toEqual({ 'a.txt': 'file 644 a2' });
        expect(await takeCheckpoint(b.project, { writes: [], confirmedBytes: PLENTY, editor: editor({ unsaved: true }).e })).toMatchObject({ ok: false, error: { code: 'UNSAVED_WORK' } });
    });
});

it('names no plan may use come back like any other', async () => {
    const odd = ['Icon\r', 'aux.txt', 'ends in a dot.', ' spaces ', 'back\\slash', 'co:lon', '門/塔.txt', 'e\u0301', 'n'.repeat(250)];
    await b.set(Object.fromEntries(odd.map((n) => [n, n])));
    const deep = Array.from({ length: 12 }, (_, i) => `folder number ${i} of a long way down`).join('/');
    await b.set({ [`${deep}/x.txt`]: 'deep' });
    const before = await b.picture();
    const { id } = await batch(b, [], () => b.set({ ...Object.fromEntries(odd.map((n) => [n, 'changed'])), [`${deep}/x.txt`]: null }));
    valueOf(await back(id));
    expect(await b.picture()).toEqual(before);
});

it('random projects, batches and later edits: what the batch left alone comes back, and what the author changed since stays or is asked about', async () => {
    let seed = 20_261_229;
    const rand = (n: number) => {
        seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
        return Math.floor((seed / 2_147_483_648) * n);
    };
    const names = ['a', 'b', 'c', 'a/a', 'a/b', 'a/b/c', 'b/a', 'b/c', 'c/a/b', 'c/a/c'];
    const mutate = async (times: number, word: string) => {
        for (let i = 0; i < times; i++) {
            const at = path.join(b.root, names[rand(names.length)]);
            const what = rand(6);
            if (what === 0) await rm(at, { recursive: true, force: true }).catch(() => undefined); // a file on the way
            else if (what === 1 && (await lstat(at).catch(() => null))?.isFile()) await chmod(at, rand(2) ? 0o600 : 0o755);
            else {
                // whatever stands in the way goes, as a careless tool would do it
                const parts = path.relative(b.root, at).split(path.sep);
                for (let n = 1; n <= parts.length; n++) {
                    const p = path.join(b.root, ...parts.slice(0, n));
                    const s = await lstat(p).catch(() => null);
                    if (s && (n === parts.length ? s.isDirectory() || s.isSymbolicLink() : !s.isDirectory())) await rm(p, { recursive: true });
                }
                await b.set({ [path.relative(b.root, at)]: what === 2 ? 'the same' : `${word} ${rand(4)}` });
            }
        }
    };
    let clean = 0;
    let asked = 0;
    for (let round = 0; round < 40; round++) {
        await mutate(4, 'before');
        const before = await b.picture();
        const { id } = await batch(b, [], () => mutate(1 + rand(5), 'batch'));
        const left = await b.picture();
        if (rand(2)) await mutate(1 + rand(2), 'author');
        const now = await b.picture();
        const first = await back(id);
        if (first.ok) {
            clean++;
            const then = await b.picture();
            for (const p of new Set([...Object.keys(before), ...Object.keys(now), ...Object.keys(then)])) {
                const batchDid = before[p] !== left[p];
                const wanted = batchDid ? before[p] : now[p];
                // a folder is there exactly as long as something needs it
                if (wanted?.startsWith('folder') || then[p]?.startsWith('folder')) continue;
                expect([round, p, then[p]]).toEqual([round, p, wanted]);
            }
            if (JSON.stringify(now) === JSON.stringify(left)) expect(then).toEqual(before);
        } else if (first.error.why === 'NOTHING_TO_DO') {
            expect(await b.picture()).toEqual(now);
        } else {
            asked++;
            expect(first.error.code).toBe('ROLLBACK_CONFLICT');
            expect(first.error.files.length).toBeGreaterThan(0);
            for (const f of first.error.files) expect([round, f, before[f] === left[f] && now[f] === left[f]]).toEqual([round, f, false]);
            expect(await b.picture()).toEqual(now);
        }
        expect(await readdir(b.root)).not.toContain('.inkquisitor');
    }
    expect([clean > 10, asked > 3]).toEqual([true, true]);
}, 120_000);
