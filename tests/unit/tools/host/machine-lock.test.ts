/** The one place for a tool host, and for a program of ours, on this computer (Phase 13.2): who may take it, and what is ended first. */
import childProcess, { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { HostAlreadyRunningError, takeMachineLock, ToolSlotTakenError } from '@/lib/tools/host/machine-lock';
import { endTree, isAlive, learn, markOf, memoryOf, parseProcessTable, startOf, treeOf } from '@/lib/tools/host/processes';

let appData: string;
const started: ChildProcess[] = [];
beforeEach(async () => {
    appData = await mkdtemp(path.join(os.tmpdir(), 'ink-lock-'));
});
afterEach(async () => {
    for (const c of started.splice(0)) if (c.exitCode === null && c.signalCode === null) c.kill('SIGKILL');
    await rm(appData, { recursive: true, force: true });
});
const sleeper = (): ChildProcess => {
    const c = spawn('/bin/sleep', ['600'], { stdio: 'ignore' });
    started.push(c);
    return c;
};
const file = () => path.join(appData, 'tool-host/lock.json');
const held = async (content: unknown): Promise<void> => {
    await mkdir(path.dirname(file()), { recursive: true });
    await writeFile(file(), typeof content === 'string' ? content : JSON.stringify(content));
};
const GONE = { pid: 4_194_303, startedAt: 'a boot long ago:1' };

it('a second host is refused while the first lives, and may start once it has given the place back', async () => {
    const first = await takeMachineLock(appData);
    await expect(takeMachineLock(appData)).rejects.toBeInstanceOf(HostAlreadyRunningError);
    first.release();
    const second = await takeMachineLock(appData);
    expect(second.endedChild).toBe(false);
    // One that gave its place back takes nothing from whoever has it now.
    second.release();
    expect(await readdir(path.dirname(file()))).toEqual([]);
});

it('several that start at once: one gets it', async () => {
    await held({ host: GONE, child: null });
    const tried = await Promise.allSettled(Array.from({ length: 6 }, () => takeMachineLock(appData)));
    expect(tried.filter((t) => t.status === 'fulfilled')).toHaveLength(1);
    expect(tried.flatMap((t) => (t.status === 'rejected' ? [(t.reason as Error).name] : []))).toEqual(Array(5).fill('HostAlreadyRunningError'));
    expect(await readdir(path.dirname(file()))).toEqual(['lock.json']);
});

it('it holds two ids and two start times, and nothing else', async () => {
    const lock = await takeMachineLock(appData);
    const child = markOf(sleeper().pid!)!;
    lock.started(child);
    expect(JSON.parse(await readFile(file(), 'utf8'))).toEqual({ host: markOf(process.pid), child });
    expect(lock.busy()).toBe(true);
    expect(() => lock.started(child)).toThrow(ToolSlotTakenError);
    lock.ended(child);
    // Not given back while it runs, or the next host would know nothing of it.
    lock.started(child);
    lock.release();
    expect((JSON.parse(await readFile(file(), 'utf8')) as { child: unknown }).child).toEqual(child);
    lock.ended(child);
    expect([lock.busy(), (JSON.parse(await readFile(file(), 'utf8')) as { child: unknown }).child]).toEqual([false, null]);
});

it('what a host that is gone had started is ended, and only if it is that very process', async () => {
    const [ours, theirs] = [sleeper(), sleeper()];
    const mark = markOf(ours.pid!)!;
    // The id of a program the author opened, given to it after ours was gone.
    await held({ host: GONE, child: { pid: theirs.pid!, startedAt: `${mark.startedAt}0` } });
    const first = await takeMachineLock(appData);
    expect([first.endedChild, startOf(theirs.pid!) !== null]).toEqual([false, true]);
    first.release();
    await held({ host: { pid: process.pid, startedAt: 'another start' }, child: mark });
    const second = await takeMachineLock(appData);
    expect([second.endedChild, isAlive(mark), startOf(theirs.pid!) !== null]).toEqual([true, false, true]);
});

it('what such a program left behind when it ended by itself is ended too', async () => {
    const leader = spawn('/bin/sh', ['-c', '/bin/sleep 600 >/dev/null 2>&1 & echo $!; read x'], { stdio: ['pipe', 'pipe', 'ignore'], detached: true });
    started.push(leader);
    const left = await new Promise<number>((resolve) => leader.stdout!.once('data', (d: Buffer) => resolve(Number(d.toString()))));
    const mark = markOf(leader.pid!)!;
    const over = new Promise((resolve) => leader.once('exit', resolve));
    leader.stdin!.end();
    await over;
    expect([isAlive(mark), startOf(left) !== null]).toEqual([false, true]);
    await held({ host: GONE, child: mark });
    expect([(await takeMachineLock(appData)).endedChild, startOf(left)]).toEqual([true, null]);
});

it.each(['', '{', '{"host":{"pid":"1"}}', JSON.stringify({ host: { pid: 1, startedAt: 'x' }, child: null, more: 1 })])('a file nobody can read (%j) is no host', async (content) => {
    await held(content);
    await expect(takeMachineLock(appData)).resolves.toBeDefined();
});

describe('processes', () => {
    it('a process that is not there, or was never one, has no start', () => {
        expect([GONE.pid, 0, -1, Number.NaN].map((pid) => startOf(pid))).toEqual([null, null, null, null]);
        expect(isAlive(markOf(process.pid)!)).toBe(true);
    });

    it('the walk of a table: everything below a process, each once, whatever a parent’s id says', () => {
        const table = parseProcessTable(' 1 0 1 10 a\n10 1 10 100 Tue Dec  9 07:00:00 2026 \n11 10 10 200 b\n12 11 12 300 c\n20 1 20 5 d\n 13 13 0 1 e\n14 1 9 1 f\n15 14 15 1 g\nPID PPID PGID RSS\nx y z\n1 2 3 4\n');
        expect(table).toHaveLength(8);
        expect(table[1]).toEqual({ pid: 10, ppid: 1, group: 10, kb: 100, startedAt: 'Tue Dec  9 07:00:00 2026' });
        expect(treeOf(table, 10).map((p) => p.pid)).toEqual([10, 11, 12]);
        expect(treeOf(table, 13).map((p) => p.pid)).toEqual([13]);
        expect(treeOf(table, 99)).toEqual([]);
        // The one that led group 9 is gone: what is left of its group, and below that.
        expect(treeOf(table, 9).map((p) => p.pid)).toEqual([14, 15]);
        const line = (pid: number, ppid: number) => ({ pid, ppid, group: 0, kb: 0, startedAt: 's' });
        expect(treeOf([line(1, 2), line(2, 1)], 1).map((p) => p.pid)).toEqual([1, 2]);
    });

    it('what belongs to one of ours: never on an id alone, and never what was there before it', () => {
        const line = (pid: number, ppid: number, startedAt: string, group = 0) => ({ pid, ppid, group, kb: 0, startedAt });
        const found = (table: ReturnType<typeof line>[], platform: 'linux' | 'win32' | 'darwin', startedAt: string, known = new Map<number, string>()) => {
            learn(table, { pid: 10, startedAt }, known, platform);
            return [...known.keys()].slice(1);
        };
        // Windows: it is gone, and its id stands as the parent of what it started and of what an earlier one had.
        expect(found([line(11, 10, '200'), line(12, 11, '300'), line(13, 10, '50')], 'win32', '100')).toEqual([11, 12]);
        // Its id is somebody else's by now: theirs is theirs. What was known of ours is still ours, and what that started.
        expect(found([line(10, 1, '900'), line(11, 10, '950'), line(12, 5, '300'), line(13, 12, '400')], 'win32', '100', new Map([[10, '100'], [12, '300']]))).toEqual([12, 13]);
        // Another boot, on Linux: the same id and the same group are chance.
        expect(found([line(11, 1, 'b:5', 10)], 'linux', 'a:1')).toEqual([]);
        expect(found([line(11, 1, 'a:5', 10)], 'linux', 'a:1')).toEqual([11]);
        expect(found([line(11, 1, 'Tue Dec 29 07:00:01 2026', 10), line(12, 1, 'Mon Dec 28 07:00:01 2026', 10)], 'darwin', 'Tue Dec 29 07:00:00 2026')).toEqual([11]);
    });

    it('macOS is asked in UTC and in plain words, so a computer that travels still knows its own', () => {
        const asked = jest.spyOn(childProcess, 'execFileSync');
        try {
            const start = startOf(process.pid, 'darwin');
            expect(asked.mock.calls.map(([file, , o]) => [file, (o as { env: object }).env])).toEqual([['/bin/ps', expect.objectContaining({ TZ: 'UTC', LC_ALL: 'C' })]]);
            expect(Math.abs(Date.parse(`${start} UTC`) - (Date.now() - process.uptime() * 1_000))).toBeLessThan(60_000);
        } finally {
            asked.mockRestore();
        }
    });

    // `ps` is the same program on Linux, so the macOS half runs here.
    it('the walk of `ps` measures a tree and ends it', async () => {
        const parent = spawn(process.execPath, ['-e', "const c = require('child_process').spawn('/bin/sleep', ['600'], { stdio: 'ignore' }); console.log(c.pid); setInterval(() => {}, 1000)"], { stdio: ['ignore', 'pipe', 'ignore'] });
        started.push(parent);
        const child = await new Promise<number>((resolve) => parent.stdout!.once('data', (d: Buffer) => resolve(Number(d.toString()))));
        expect(await memoryOf(parent.pid!, 'darwin')).toBeGreaterThan(10 * 1_024 * 1_024);
        expect(startOf(parent.pid!, 'darwin')).toMatch(/\d{2}:\d{2}:\d{2}/);
        expect(await endTree(markOf(parent.pid!, 'darwin')!, { platform: 'darwin' })).toBe(true);
        expect([startOf(parent.pid!), startOf(child)]).toEqual([null, null]);
    });
});
