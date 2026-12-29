/** What can still be lost in the last moment before a rename, or by two faults together (Phase 13.3). */
import { chmod, mkdir, readdir, readFile, rename, rm, stat, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Entry } from '@/lib/tools/checkpoint/manifest';
import { planRollback, resumeRollbacks, rollBack } from '@/lib/tools/checkpoint/rollback';
import { finishBatch, listCheckpoints, type Project } from '@/lib/tools/checkpoint/store';
import { batch, makeBench, pictureOf, PLENTY, take, valueOf, type Bench } from '../../../helpers/checkpoints';

let b: Bench;
beforeEach(async () => {
    b = await makeBench();
});
afterEach(() => b.clean());

const never = () => new Promise<never>(() => undefined);
const back = (id: string, p: Project = b.project, o: object = {}) => rollBack(p, id, { confirmedBytes: PLENTY, ...o });
/** Runs `then` at the n-th step of this name. */
const at = (name: string, n: number, then: () => Promise<unknown>): Project => {
    let seen = 0;
    return { ...b.project, disk: { ...b.project.disk, step: async (s) => void (s === name && ++seen === n && (await then())) } };
};
/** The next run of the program: another store lock, nothing in memory. */
const restarted = () => {
    let fresh: typeof import('@/lib/tools/checkpoint/rollback') | undefined;
    jest.isolateModules(() => {
        fresh = require('@/lib/tools/checkpoint/rollback') as typeof fresh; // eslint-disable-line @typescript-eslint/no-require-imports
    });
    return fresh!;
};
/** Every text and every link that is anywhere in the project or in the quarantine. */
const everything = async (id: string): Promise<string> => JSON.stringify([await b.picture(), await pictureOf(path.join(b.project.storeFolder, id, 'quarantine')).catch(() => null)]);

describe('a link of the batch, at the last moment', () => {
    const start = async () => {
        await b.set({ way: { link: 'before' } });
        return (
            await batch(b, [], async () => {
                await b.set({ way: null });
                await b.set({ way: { link: 'by the batch' } });
            })
        ).id;
    };

    it('replaced by a file of the author: the file stays', async () => {
        const id = await start();
        const p = at('before take', 1, async () => {
            await b.set({ way: null });
            await b.set({ way: 'written by the author' });
        });
        expect(await back(id, p)).toMatchObject({ ok: false, error: { code: 'ROLLBACK_CONFLICT' } });
        expect(await b.picture()).toEqual({ way: 'file 644 written by the author' });
    });

    it('pointed elsewhere by the author: it still points there', async () => {
        const id = await start();
        const p = at('before take', 1, async () => {
            await b.set({ way: null });
            await b.set({ way: { link: 'by the author' } });
        });
        expect(await back(id, p)).toMatchObject({ ok: false, error: { code: 'ROLLBACK_CONFLICT' } });
        expect(await b.picture()).toEqual({ way: 'link by the author' });
    });

    it('made anew by the author while its name was free: where the old one led is written down', async () => {
        const id = await start();
        const p = at('taken', 1, () => symlink('by the author', path.join(b.root, 'way')));
        expect(await back(id, p)).toMatchObject({ ok: false, error: { code: 'ROLLBACK_CONFLICT', files: ['way'] } });
        expect(await b.picture()).toEqual({ way: 'link by the author' });
        expect(await everything(id)).toContain('by the batch');
    });
});

it('a save in the moment a file is moved out of the way again, and then a death: the save is kept', async () => {
    await b.set({ 'a.txt': 'a', 'b.txt': 'b' });
    const { id } = await batch(b, [], () => b.set({ 'a.txt': 'a2', 'b.txt': 'b2' }));
    let died = false;
    const p: Project = {
        ...b.project,
        disk: {
            ...b.project.disk,
            rename: async (from, to) => {
                if (from.endsWith(`${path.sep}b.txt`)) throw Object.assign(new Error('held'), { code: 'EBUSY' });
                if (from.endsWith(`${path.sep}a.txt`) && to.includes('staged')) {
                    await writeFile(from, 'saved by the author');
                    await rename(from, to);
                    died = true;
                    await never();
                }
                await rename(from, to);
            },
        },
    };
    void restarted().rollBack(p, id, { confirmedBytes: PLENTY });
    while (!died) await new Promise((r) => setImmediate(r));
    valueOf(await restarted().resumeRollbacks(b.project));
    expect(await everything(id)).toContain('saved by the author');
});

it('a death between the two names on a way back that was not written down: the batch\'s file is in one place, not in two', async () => {
    const { id } = await batch(b, [], () => b.set({ 'a.txt': 'made', 'b.txt': 'made too' }));
    let turned = false;
    let died = false;
    const p: Project = {
        ...b.project,
        disk: {
            ...b.project.disk,
            rename: async (from, to) => {
                if (from.endsWith(`${path.sep}b.txt`)) throw Object.assign(new Error('held'), { code: 'EBUSY' });
                await rename(from, to);
            },
            step: async (name) => {
                if (name === 'before note BACK') {
                    turned = true;
                    throw Object.assign(new Error('full'), { code: 'ENOSPC' });
                }
                if (turned && name === 'placed, both names') {
                    died = true;
                    await never();
                }
            },
        },
    };
    void restarted().rollBack(p, id, { confirmedBytes: PLENTY });
    while (!died) await new Promise((r) => setImmediate(r));
    expect(valueOf(await restarted().resumeRollbacks(b.project))).toMatchObject([{ end: 'ROLLED_BACK' }]);
    expect(await b.picture()).toEqual({});
});

it('our folder emptied after a death, and a copy that rotted: what cannot go on goes back', async () => {
    await b.set({ 'a.txt': 'a', 'b.txt': 'b' });
    const { id } = await batch(b, [], () => b.set({ 'a.txt': 'a2', 'b.txt': 'b2' }));
    let died = false;
    const p = at('before take', 2, async () => {
        died = true;
        await never();
    });
    void restarted().rollBack(p, id, { confirmedBytes: PLENTY });
    while (!died) await new Promise((r) => setImmediate(r));
    await rm(path.join(b.root, '.inkquisitor'), { recursive: true });
    const copies = path.join(b.project.storeFolder, id, 'copies');
    for (const two of await readdir(copies)) for (const f of await readdir(path.join(copies, two))) if ((await readFile(path.join(copies, two, f), 'utf8')) === 'b') await writeFile(path.join(copies, two, f), 'rot');
    expect(valueOf(await restarted().resumeRollbacks(b.project))).toMatchObject([{ end: 'AS_BEFORE' }]);
    expect(await b.picture()).toEqual({ 'a.txt': 'file 644 a2', 'b.txt': 'file 644 b2' });
});

it('a folder nobody may write in is opened for the swap and closed again, both ways', async () => {
    await b.set({ 'Shut/in.txt': 'in', 'Shut/gone.txt': 'gone' });
    const shut = path.join(b.root, 'Shut');
    await chmod(shut, 0o555);
    const before = await b.picture();
    const { id } = await batch(b, [], async () => {
        await chmod(shut, 0o755);
        await b.set({ 'Shut/in.txt': 'in2', 'Shut/gone.txt': null, 'Made/x.txt': 'x' });
        await chmod(shut, 0o555);
        await chmod(path.join(b.root, 'Made'), 0o555);
    });
    const after = await b.picture();
    const done = valueOf(await back(id));
    expect(await b.picture()).toEqual(before);
    valueOf(await back(done.undoId));
    expect(await b.picture()).toEqual(after);

    // root may write anywhere, so the plan itself is asked too
    const folder = (p: string, mode: number): [string, Entry] => [p, { kind: 'FOLDER', path: p, mode }];
    const file = (p: string, sha: string): [string, Entry] => [p, { kind: 'FILE', path: p, mode: 0o644, size: 1, sha256: sha.repeat(64), id: '1:1', mtime: '1', ctime: '1', names: 1, fresh: false }] as never;
    const [was, is] = [new Map([folder('S', 0o555), file('S/a', 'a')]), new Map([folder('S', 0o555), file('S/a', 'b')])];
    expect(planRollback(was, is, is, {}).steps.map((s) => [s.do, s.path, 'to' in s && s.do === 'MODE' ? s.to : null])).toEqual([
        ['MODE', 'S', 0o755],
        ['TAKE', 'S/a', null],
        ['PUT', 'S/a', null],
        ['MODE', 'S', 0o555],
    ]);
});

it('a repository inside the project that a batch removed is named, and nobody says that it came back', async () => {
    await b.set({ 'nested/.git/HEAD': 'ref', 'nested/x.txt': 'x' });
    const { id, end } = await batch(b, ['nested/x.txt'], () => b.set({ nested: null }));
    expect(end).toMatchObject({ stop: 'UNDECLARED_WRITE' });
    expect(end.changes.map((c) => c.path)).toContain('nested/.git');
    expect(await back(id)).toMatchObject({ ok: false, error: { code: 'ROLLBACK_CONFLICT', why: 'IN_THE_WAY', files: ['nested/.git'] } });
    valueOf(await back(id, b.project, { choices: { 'nested/.git': 'KEEP_MINE' } }));
    expect(await b.picture()).toEqual({ nested: 'folder 755', 'nested/x.txt': 'file 644 x' });
});

it('what is in the quarantine counts towards the weight of its checkpoint', async () => {
    await b.set({ 'a.txt': 'abc' });
    const { id } = await batch(b, [], () => b.set({ 'big.bin': 'x'.repeat(5_000) }));
    valueOf(await back(id));
    const info = valueOf(await listCheckpoints(b.project)).find((c) => c.id === id)!;
    expect(info.bytes).toBeGreaterThanOrEqual(5_003);
});

it('a store that cannot be read is a refusal, never a throw', async () => {
    await b.set({ 'a.txt': 'a' });
    const { id } = await take(b);
    await rm(path.join(b.project.storeFolder, id, 'before.jsonl'));
    await mkdir(path.join(b.project.storeFolder, id, 'before.jsonl'));
    expect(await finishBatch(b.project, id)).toMatchObject({ ok: false });
    const { declaredStillHeld } = await import('@/lib/tools/checkpoint/store');
    expect(await declaredStillHeld(b.project, id)).toMatchObject({ ok: false });
    expect((await stat(b.root)).isDirectory()).toBe(true);
    expect(valueOf(await resumeRollbacks(b.project))).toEqual([]);
});
