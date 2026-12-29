/**
 * A program that dies while a rollback works (Phase 13.3): at every step in turn, the project ends whole after a restart.
 *
 * A death is a step that never returns: no `catch` and no `finally` runs after it, as after a kill. The restart loads the
 * modules anew, with nothing in memory. One test kills a real process, to show that the two are the same.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmod, link, mkdir, readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Project } from '@/lib/tools/checkpoint/store';
import { batch, makeBench, PLENTY, valueOf, type Bench } from '../../../helpers/checkpoints';

type Rollback = typeof import('@/lib/tools/checkpoint/rollback');
/** The next run of the program. */
function restarted(): Rollback {
    let fresh: Rollback | undefined;
    jest.isolateModules(() => {
        fresh = require('@/lib/tools/checkpoint/rollback') as Rollback; // eslint-disable-line @typescript-eslint/no-require-imports
    });
    return fresh!;
}

let b: Bench;
let before: Record<string, string>;
let after: Record<string, string>;
let id: string;
const setUp = async () => {
    b = await makeBench();
    await b.set({ 'a.txt': 'a', 'Art/b.txt': 'b', 'Gone/c.txt': 'c', link: { link: 'Art' }, 'shape/in.txt': 'in', 'x.txt': 'x' });
    before = await b.picture();
    ({ id } = await batch(b, [], async () => {
        await b.set({ 'a.txt': 'a2', 'Art/b.txt': 'b2', Gone: null, link: null, 'New/d.txt': 'd2', shape: null });
        await b.set({ link: { link: 'New' }, shape: 'now a file' });
        await chmod(path.join(b.root, 'x.txt'), 0o755);
    }));
    after = await b.picture();
};
afterEach(() => b.clean());

const dying = (n: number, seen: { steps: number; last: string }, wrap?: (name: string, n: number) => Promise<void>): Project => ({
    ...b.project,
    disk: {
        ...b.project.disk,
        step: async (name) => {
            seen.steps++;
            seen.last = name;
            await wrap?.(name, seen.steps);
            if (seen.steps === n) await new Promise(() => undefined);
        },
    },
});
/** Runs `work` until it ends or dies. */
const untilDeath = async (work: Promise<unknown>, seen: { steps: number }, n: number) => {
    let ended = false;
    void work.then(() => (ended = true));
    while (!ended && seen.steps < n) await new Promise((r) => setImmediate(r));
    await new Promise((r) => setTimeout(r, 2));
    return ended;
};
const inside = async () => (await readdir(path.join(b.root, '.inkquisitor')).catch(() => [])).length;

it('at every step: the project is wholly as it was, or wholly put back, and the same rollback can be asked for again', async () => {
    const ends = new Set<string>();
    let n = 1;
    for (; ; n++) {
        await setUp();
        const seen = { steps: 0, last: '' };
        const ended = await untilDeath(restarted().rollBack(dying(n, seen), id, { confirmedBytes: PLENTY }), seen, n);
        if (ended) break;
        const next = restarted();
        const resumed = valueOf(await next.resumeRollbacks(b.project));
        const now = await b.picture();
        const end: string = resumed[0]?.end ?? 'NOT_BEGUN';
        ends.add(end);
        expect([n, seen.last, end, now]).toEqual([n, seen.last, end, end === 'ROLLED_BACK' || (end === 'NOT_BEGUN' && now['a.txt'] === before['a.txt']) ? before : after]);
        expect([n, await inside(), valueOf(await next.resumeRollbacks(b.project))]).toEqual([n, 0, []]);
        const again = await next.rollBack(b.project, id, { confirmedBytes: PLENTY });
        expect([n, again.ok || again.error.why]).toEqual([n, now['a.txt'] === before['a.txt'] ? 'NOTHING_TO_DO' : true]);
        expect(await b.picture()).toEqual(before);
        await b.clean();
    }
    expect(n).toBeGreaterThan(60);
    expect([...ends].sort()).toEqual(['AS_BEFORE', 'NOT_BEGUN', 'ROLLED_BACK']);
}, 240_000);

it('a second death while the first is being mended, and our folder emptied by a clean-up in between', async () => {
    for (let n = 20; n < 90; n += 13) {
        for (const m of [1, 4, 11, 19]) {
            for (const wiped of [false, true]) {
                await setUp();
                const seen = { steps: 0, last: '' };
                await untilDeath(restarted().rollBack(dying(n, seen), id, { confirmedBytes: PLENTY }), seen, n);
                if (wiped) await rm(path.join(b.root, '.inkquisitor/local'), { recursive: true, force: true }); // `git clean -fdx`
                const second = { steps: 0, last: '' };
                await untilDeath(restarted().resumeRollbacks(dying(m, second)), second, m);
                const resumed = valueOf(await restarted().resumeRollbacks(b.project));
                const now = await b.picture();
                const whole = now['a.txt'] === before['a.txt'] ? before : after;
                expect([n, m, wiped, resumed.map((r) => r.end).filter((e) => e === 'UNFINISHED'), now]).toEqual([n, m, wiped, [], whole]);
                expect([n, m, wiped, await inside()]).toEqual([n, m, wiped, 0]);
                await b.clean();
            }
        }
    }
    await setUp();
}, 240_000);

it('what the author did between the death and the restart is never written over', async () => {
    const texts = new Set<string>();
    for (let n = 1; ; n++) {
        await setUp();
        const seen = { steps: 0, last: '' };
        if (await untilDeath(restarted().rollBack(dying(n, seen), id, { confirmedBytes: PLENTY }), seen, n)) break;
        const mine = { 'a.txt': 'mine a', 'Art/b.txt': 'mine b', 'x.txt': 'mine x', 'New/d.txt': 'mine d', 'other.txt': 'mine too' };
        await b.set(mine);
        const next = restarted();
        const resumed = valueOf(await next.resumeRollbacks(b.project));
        expect([n, resumed.filter((r) => r.end === 'UNFINISHED')]).toEqual([n, []]);
        const now = await b.picture();
        for (const [at, text] of Object.entries(mine)) expect([n, seen.last, at, now[at]?.split(' ').slice(2).join(' ')]).toEqual([n, seen.last, at, text]);
        texts.add(resumed[0]?.end ?? 'NONE');
        expect(await inside()).toBe(0);
        await b.clean();
    }
    expect(texts.has('AS_BEFORE')).toBe(true);
}, 240_000);

it('a death on the way back ends whole too', async () => {
    for (let n = 1; ; n++) {
        await setUp();
        const seen = { steps: 0, last: '' };
        // the last file is held, so the swap turns round; the count starts there
        let turned = 0;
        const project = dying(-1, seen);
        const step = project.disk!.step!;
        let died = false;
        project.disk = {
            ...project.disk,
            step: async (name) => {
                await step(name);
                if (turned > 0 && ++turned > n) {
                    died = true;
                    await new Promise(() => undefined);
                }
                if (name === 'before take' && (await readFile(path.join(b.root, 'a.txt'), 'utf8').catch(() => '')) === 'a' && turned === 0) {
                    turned = 1;
                    throw Object.assign(new Error('held'), { code: 'EBUSY' });
                }
            },
        };
        let ended = false;
        void restarted()
            .rollBack(project, id, { confirmedBytes: PLENTY })
            .then(() => (ended = true));
        while (!ended && !died) await new Promise((r) => setImmediate(r));
        expect(turned).toBeGreaterThan(0);
        const resumed = valueOf(await restarted().resumeRollbacks(b.project));
        // before the turn is written down the way is forward again, and the file is held no more
        expect([n, resumed.map((r) => r.end).filter((e) => e !== 'AS_BEFORE'), await b.picture()]).toEqual(n === 1 ? [n, ['ROLLED_BACK'], before] : [n, [], after]);
        await b.clean();
        if (ended) {
            expect(n).toBeGreaterThan(8);
            break;
        }
    }
    await setUp();
}, 240_000);

it('a swap is not taken up in another folder than it was begun in, and nothing else starts until it has ended', async () => {
    await setUp();
    const seen = { steps: 0, last: '' };
    await untilDeath(restarted().rollBack(dying(50, seen), id, { confirmedBytes: PLENTY }), seen, 50);
    const other = path.join(b.top, 'Another');
    await mkdir(other);
    const next = restarted();
    expect(valueOf(await next.resumeRollbacks({ ...b.project, projectRoot: other }))).toMatchObject([{ checkpointId: id, end: 'UNFINISHED' }]);
    expect(await readdir(other)).toEqual([]);
    expect(await next.rollBack(b.project, id, { confirmedBytes: PLENTY })).toMatchObject({ ok: false, error: { code: 'ROLLBACK_PENDING' } });
    expect(valueOf(await next.resumeRollbacks(b.project))).toMatchObject([{ end: 'ROLLED_BACK' }]);
    expect(await b.picture()).toEqual(before);
});

it('a file cut off between its two names is one file again', async () => {
    await setUp();
    const seen = { steps: 0, last: '' };
    const project = dying(-1, seen);
    let died = false;
    project.disk = {
        ...project.disk,
        step: async (name) => {
            if (name !== 'placed, both names') return;
            died = true;
            await new Promise(() => undefined);
        },
    };
    void restarted().rollBack(project, id, { confirmedBytes: PLENTY });
    while (!died) await new Promise((r) => setImmediate(r));
    valueOf(await restarted().resumeRollbacks(b.project));
    expect(await b.picture()).toEqual(before);
    await link(path.join(b.root, 'a.txt'), path.join(b.top, 'probe'));
    expect((await readdir(b.root)).includes('.inkquisitor')).toBe(false);
});

it('a real process, killed', async () => {
    for (const n of [12, 40, 60, 80]) {
        await setUp();
        const child = spawn(process.execPath, ['--import', 'tsx', path.resolve('tests/helpers/checkpoint-child.ts'), b.project.storeFolder, b.root, id, String(n)], { stdio: ['ignore', 'pipe', 'inherit'] });
        let out = '';
        child.stdout.on('data', (d: Buffer) => (out += d.toString()));
        const [, signal] = (await once(child, 'exit')) as [number | null, string | null];
        expect([n, signal, out]).toEqual([n, 'SIGKILL', '']);
        valueOf(await restarted().resumeRollbacks(b.project));
        const now = await b.picture();
        expect([n, now]).toEqual([n, now['a.txt'] === before['a.txt'] ? before : after]);
        await b.clean();
    }
    await setUp();
}, 120_000);
