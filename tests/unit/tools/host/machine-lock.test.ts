/** The one place for a tool host, and for a program of ours, on this computer (Phase 13.2): who may take it, and what is ended first. */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { HostAlreadyRunningError, takeMachineLock, ToolSlotTakenError } from '@/lib/tools/host/machine-lock';
import { endTree, isAlive, markOf, memoryOf, parseProcessTable, startOf, treeOf } from '@/lib/tools/host/processes';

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
        const table = parseProcessTable(' 1 0 10\n10 1 100\n11 10 200\n12 11 300\n20 1 5\n 13 13 1 \nPID PPID RSS\nx y z\n');
        expect(table).toHaveLength(6);
        expect(treeOf(table, 10).map((p) => p.pid)).toEqual([10, 11, 12]);
        expect(treeOf(table, 13).map((p) => p.pid)).toEqual([13]);
        expect(treeOf(table, 99)).toEqual([]);
        expect(treeOf([{ pid: 1, ppid: 2, kb: 0 }, { pid: 2, ppid: 1, kb: 0 }], 1).map((p) => p.pid)).toEqual([1, 2]);
    });

    // `ps` is the same program on Linux, so the macOS half runs here.
    it('the walk of `ps` measures a tree and ends it', async () => {
        const parent = spawn(process.execPath, ['-e', "const c = require('child_process').spawn('/bin/sleep', ['600'], { stdio: 'ignore' }); console.log(c.pid); setInterval(() => {}, 1000)"], { stdio: ['ignore', 'pipe', 'ignore'] });
        started.push(parent);
        const child = await new Promise<number>((resolve) => parent.stdout!.once('data', (d: Buffer) => resolve(Number(d.toString()))));
        expect(await memoryOf(parent.pid!, 'darwin')).toBeGreaterThan(10 * 1_024 * 1_024);
        expect(startOf(parent.pid!, 'darwin')).toMatch(/\d{2}:\d{2}:\d{2}/);
        expect(await endTree(parent.pid!, { platform: 'darwin' })).toBe(true);
        expect([startOf(parent.pid!), startOf(child)]).toEqual([null, null]);
    });
});
