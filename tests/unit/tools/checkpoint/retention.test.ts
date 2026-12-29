/** How long checkpoints are kept (Phase 13.3, Q25). */
import { mkdir, readdir, readFile, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CHECKPOINT_DAYS, CHECKPOINT_KEEP_MIN, CHECKPOINT_MAX_BYTES } from '@/lib/tools/checkpoint/limits';
import { dueForPruning, pruneCheckpoints } from '@/lib/tools/checkpoint/retention';
import { resumeRollbacks, rollBack } from '@/lib/tools/checkpoint/rollback';
import { listCheckpoints, type CheckpointInfo } from '@/lib/tools/checkpoint/store';
import { batch, makeBench, PLENTY, take, valueOf, type Bench } from '../../../helpers/checkpoints';

const NOW = new Date('2027-03-01T00:00:00.000Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
const info = (n: number, o: Partial<CheckpointInfo> = {}) => ({ id: `checkpoint-${n}`, state: 'READY', kind: 'BATCH', bytes: 1, createdAt: daysAgo(n).toISOString(), ...o }) as CheckpointInfo;
const due = (infos: CheckpointInfo[], busy: string[] = []) => dueForPruning(infos, NOW, new Set(busy));

describe('which ones go', () => {
    it('those past the days, but never the newest few', () => {
        expect([CHECKPOINT_DAYS, CHECKPOINT_KEEP_MIN, CHECKPOINT_MAX_BYTES]).toEqual([14, 5, 20 * 1_024 ** 3]);
        const all = [1, 2, 3, 4, 13, 14, 15, 40].map((n) => info(n));
        expect(due(all)).toEqual(['checkpoint-40', 'checkpoint-15']);
        expect(due([100, 101, 102, 103, 104].map((n) => info(n)))).toEqual([]);
        expect(due([100, 101, 102, 103, 104, 105].map((n) => info(n)))).toEqual(['checkpoint-105']);
    });

    it('the oldest first while they weigh too much; the newest five stay though they alone pass the bound', () => {
        const heavy = (n: number) => info(n, { bytes: CHECKPOINT_MAX_BYTES / 6 });
        expect(due([1, 2, 3, 4, 5, 6].map(heavy))).toEqual([]);
        expect(due([1, 2, 3, 4, 5, 6, 7, 8].map(heavy))).toEqual(['checkpoint-8', 'checkpoint-7']);
        expect(due([1, 2, 3, 4, 5, 6].map((n) => info(n, { bytes: CHECKPOINT_MAX_BYTES })))).toEqual(['checkpoint-6']);
    });

    it('one that holds nothing takes no place among the newest, and one that is needed stays', () => {
        const all = [info(0, { state: 'INCOMPLETE' }), info(0, { state: 'PRUNED' }), ...[20, 21, 22, 23, 24, 25, 26].map((n) => info(n))];
        expect(due(all)).toEqual(['checkpoint-26', 'checkpoint-25']);
        expect(due(all, ['checkpoint-26'])).toEqual(['checkpoint-25']);
    });
});

describe('on the disk', () => {
    let b: Bench;
    let clock = NOW;
    beforeEach(async () => {
        b = await makeBench({ disk: { now: () => clock } });
        await b.set({ 'a.txt': 'a' });
    });
    afterEach(() => b.clean());
    const takeAt = async (days: number) => {
        clock = daysAgo(days);
        const { id } = await batch(b, [], () => b.set({ 'a.txt': `batch of ${days}` }));
        clock = NOW;
        return id;
    };
    const inside = async (id: string) => (await readdir(path.join(b.project.storeFolder, id))).sort();

    it('a pruned one keeps a note with no path in it, offers no rollback, and what a link in it leads to is not touched', async () => {
        const old = await takeAt(50);
        const kept: string[] = [];
        for (const d of [49, 48, 47, 46, 45]) kept.push(await takeAt(d));
        await writeFile(path.join(b.top, 'outside.txt'), 'theirs');
        await symlink(b.root, path.join(b.project.storeFolder, old, 'copies', 'to-the-project'));
        const picture = await b.picture();
        expect(valueOf(await pruneCheckpoints(b.project))).toEqual({ pruned: [old] });
        expect([await inside(old), await b.picture()]).toEqual([['checkpoint.json'], picture]);
        expect(await readFile(path.join(b.project.storeFolder, old, 'checkpoint.json'), 'utf8')).not.toContain('a.txt');
        expect(await rollBack(b.project, old, { confirmedBytes: PLENTY })).toMatchObject({ ok: false, error: { why: 'NOT_READY' } });
        expect(valueOf(await listCheckpoints(b.project)).filter((c) => c.state === 'READY').map((c) => c.id).sort()).toEqual([...kept].sort());
        expect(valueOf(await pruneCheckpoints(b.project))).toEqual({ pruned: [] });
        valueOf(await rollBack(b.project, kept[4], { confirmedBytes: PLENTY }));
    });

    it('a death between the note and the clearing leaves one that reads as pruned, and the next run clears it', async () => {
        const old = await takeAt(50);
        for (const d of [49, 48, 47, 46, 45]) await takeAt(d);
        const dies = { ...b.project, disk: { ...b.project.disk, step: async () => Promise.reject(new Error('died')) } };
        expect(await pruneCheckpoints(dies)).toMatchObject({ ok: false });
        expect((await inside(old)).length).toBeGreaterThan(1);
        expect(valueOf(await listCheckpoints(b.project)).at(-1)).toMatchObject({ id: old, state: 'PRUNED' });
        valueOf(await pruneCheckpoints(b.project));
        expect(await inside(old)).toEqual(['checkpoint.json']);
    });

    it('the checkpoint of a batch that still runs stays, and so do both of a rollback that was cut off', async () => {
        clock = daysAgo(60);
        const running = (await take(b)).id;
        const cut = await takeAt(50);
        // a program that dies in the middle of the swap, a long time ago
        clock = daysAgo(49);
        let died = false;
        const dying = {
            ...b.project,
            disk: {
                ...b.project.disk,
                step: async (s: string) => {
                    if (s !== 'taken') return;
                    died = true;
                    await new Promise(() => undefined);
                },
            },
        };
        await jest.isolateModulesAsync(async () => {
            const other = (await import('@/lib/tools/checkpoint/rollback')) as { rollBack: typeof rollBack };
            void other.rollBack(dying, cut, { confirmedBytes: PLENTY });
            while (!died) await new Promise((r) => setImmediate(r));
        });
        clock = NOW;
        const before = valueOf(await listCheckpoints(b.project)).map((c) => c.state);
        // enough newer ones to push all three out
        const note = path.join(b.project.storeFolder, cut, 'checkpoint.json');
        for (let i = 0; i < 6; i++) {
            const id = `later-one-${i}`;
            await mkdir(path.join(b.project.storeFolder, id));
            await writeFile(path.join(b.project.storeFolder, id, 'checkpoint.json'), JSON.stringify({ ...JSON.parse(await readFile(note, 'utf8')), id, createdAt: daysAgo(20 + i).toISOString() }));
        }
        expect(valueOf(await pruneCheckpoints(b.project))).toEqual({ pruned: ['later-one-5'] });
        expect(before).toEqual(['READY', 'READY', 'READY']);
        expect(await inside(running)).toContain('copies');
        expect(valueOf(await resumeRollbacks(b.project))).toMatchObject([{ checkpointId: cut, end: 'ROLLED_BACK' }]);
        expect(await b.picture()).toEqual({ 'a.txt': 'file 644 a' });
    });
});
