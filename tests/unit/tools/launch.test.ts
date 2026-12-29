/**
 * THE LAUNCH POLICY (Phase 13.2, D77), on real programs: what a program we start is given, what it is never given, and
 * that it ends with everything it started. The Windows rules are asked of the functions; nothing of Windows runs here.
 */
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { takeMachineLock, ToolSlotTakenError, type MachineLock } from '@/lib/tools/host/machine-lock';
import { startOf } from '@/lib/tools/host/processes';
import { launchableProgram, launchEnvironment, launchTool, type LaunchPlace, type LaunchProfile } from '@/lib/tools/launch';

let top: string;
let place: LaunchPlace;
let lock: MachineLock;
const never = new AbortController().signal;

beforeEach(async () => {
    top = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ink-launch-')));
    for (const n of ['Project', 'job', 'app data']) await mkdir(path.join(top, n));
    place = { executable: process.execPath, projectRoot: path.join(top, 'Project'), jobFolder: path.join(top, 'job') };
    lock = await takeMachineLock(path.join(top, 'app data'));
});
afterEach(async () => {
    lock.release();
    await rm(top, { recursive: true, force: true });
});

const profile = (args: LaunchProfile['args'], over: Partial<LaunchProfile> = {}): LaunchProfile => ({ id: 'test', args, memoryMaxBytes: 1_024 ** 3, timeMaxMs: 60_000, ...over });
const program = (code: string, over: Partial<LaunchProfile> = {}): LaunchProfile => profile(['-e', code, { folder: 'PROJECT' }, { folder: 'JOB' }], over);
/** Until it says so. */
async function said(tool: Awaited<ReturnType<typeof launchTool>>, what: RegExp): Promise<RegExpExecArray> {
    for (;;) {
        const m = what.exec(tool.printed().text);
        if (m) return m;
        await new Promise((r) => setTimeout(r, 20));
    }
}

/** What this process holds and a tool must never see. */
const SECRETS = {
    ANTHROPIC_API_KEY: 'a-provider-key',
    ANTHROPIC_WORKSPACE_ID: 'a-workspace',
    DATABASE_URL: 'postgresql://a:b@localhost/c',
    DIRECT_DATABASE_URL: 'postgresql://a:b@localhost/c',
    REDIS_URL: 'redis://localhost',
    AUTH_SECRET: 'a-secret',
    DATA_ENCRYPTION_KEY: 'a-data-key',
    INKQUISITOR_LAUNCH_SECRET: 'a-launch-secret',
    NODE_OPTIONS: '--require /tmp/evil.js',
    LD_PRELOAD: '/tmp/evil.so',
    PYTHONPATH: '/nowhere/python',
};

it('a program is given the two folders whole, starts in the job’s, and sees none of our secrets', async () => {
    const tool = await launchTool(program('console.log(JSON.stringify([process.argv.slice(1), process.cwd(), process.env]))'), place, { lock, signal: never, environment: { ...process.env, ...SECRETS, HOME: '/home/author' } });
    expect(await tool.over).toMatchObject({ end: 'EXITED', exitCode: 0, gone: true });
    const [args, cwd, env] = JSON.parse(tool.printed().text) as [string[], string, Record<string, string>];
    expect([args, cwd]).toEqual([[place.projectRoot, place.jobFolder], place.jobFolder]);
    expect(env).toMatchObject({ HOME: '/home/author', PATH: '/usr/bin:/bin:/usr/sbin:/sbin' });
    for (const [name, value] of Object.entries(SECRETS)) {
        expect(env).not.toHaveProperty(name);
        expect(tool.printed().text).not.toContain(value);
    }
    expect(Object.keys(env).filter((n) => n.startsWith('ANTHROPIC_') || n.startsWith('INKQUISITOR_'))).toEqual([]);
    expect(lock.busy()).toBe(false);
});

it('a profile’s own variables are all the program gets, with no sandbox around it too: the author’s home is not among them', async () => {
    await mkdir(path.join(top, 'private'));
    const own = { ...place, privateFolder: path.join(top, 'private') };
    const tool = await launchTool(program('console.log(JSON.stringify(process.env))', { variables: { HOME: { folder: 'PRIVATE' }, OURS: 'constant' } }), own, { lock, signal: never, environment: { ...process.env, ...SECRETS, HOME: '/home/author', DISPLAY: ':0' } });
    expect(await tool.over).toMatchObject({ end: 'EXITED', exitCode: 0, gone: true });
    const env = JSON.parse(tool.printed().text) as Record<string, string>;
    expect(env).toMatchObject({ HOME: own.privateFolder, OURS: 'constant', PATH: '/usr/bin:/bin:/usr/sbin:/sbin' });
    expect(env).not.toHaveProperty('DISPLAY');
});

it('the environment is a list of names on every system, and on Windows the names are taken however they are spelt', () => {
    const from = { ...SECRETS, systemroot: 'D:\\Windows', Temp: 'D:\\Temp', USERPROFILE: 'D:\\Users\\a', Path: 'D:\\Evil', HOME: '/home/a', TMPDIR: '/tmp/a', DISPLAY: ':0' };
    expect(launchEnvironment(from, 'win32')).toEqual({ SystemRoot: 'D:\\Windows', TEMP: 'D:\\Temp', USERPROFILE: 'D:\\Users\\a', PATH: 'D:\\Windows\\System32' });
    expect(launchEnvironment(from, 'darwin')).toEqual({ HOME: '/home/a', TMPDIR: '/tmp/a', PATH: '/usr/bin:/bin:/usr/sbin:/sbin' });
    expect(launchEnvironment(from, 'linux')).toEqual({ HOME: '/home/a', DISPLAY: ':0', PATH: '/usr/bin:/bin:/usr/sbin:/sbin' });
});

describe('what is never started', () => {
    const refusal = async (over: Partial<LaunchPlace>, platform?: 'win32') => launchableProgram({ ...place, ...over }, platform).then(() => null, (e: { reason: string }) => e.reason);

    it('a program inside the project, by its path or by where a link leads; a folder; a name that is looked up', async () => {
        const inside = path.join(place.projectRoot, 'Tools');
        await writeFile(inside, '#!/bin/sh\n');
        await chmod(inside, 0o755);
        await symlink(inside, path.join(top, 'looks outside'));
        expect(await refusal({ executable: inside })).toBe('INSIDE_THE_PROJECT');
        expect(await refusal({ executable: path.join(top, 'looks outside') })).toBe('INSIDE_THE_PROJECT');
        expect(await refusal({ executable: top })).toBe('NOT_A_PROGRAM');
        expect(await refusal({ executable: path.join(top, 'nothing') })).toBe('NOT_A_PROGRAM');
        expect(await refusal({ executable: 'node' })).toBe('NOT_A_FULL_PATH');
        expect(await refusal({ jobFolder: place.projectRoot })).toBe('JOB_INSIDE_THE_PROJECT');
        expect(await refusal({})).toBeNull();
    });

    it.each(['.cmd', '.bat', '.CMD', '.ps1', ''])('on Windows a "%s" file, which a shell would read', async (ending) => {
        const file = path.join(top, `tool${ending}`);
        await writeFile(file, '');
        expect(await refusal({ executable: file }, 'win32')).toBe('NEEDS_A_SHELL');
    });

    it('an argument is not read by a shell', async () => {
        const tool = await launchTool(profile(['-e', 'console.log(process.argv[1])', '$(echo no); `echo no` && echo no']), place, { lock, signal: never });
        await tool.over;
        expect(tool.printed().text).toBe('$(echo no); `echo no` && echo no\n');
    });
});

describe('its end', () => {
    /** A program that starts another in a group of its own and tells who it is. */
    const FAMILY = "const c = require('child_process').spawn('/bin/sleep', ['600'], { detached: true, stdio: 'ignore' }); console.log('child ' + c.pid); setInterval(() => {}, 1000)";

    it('it is told to stop, and what it started goes with it', async () => {
        const tool = await launchTool(program(FAMILY), place, { lock, signal: never });
        const child = Number((await said(tool, /child (\d+)/))[1]);
        expect([startOf(child) !== null, lock.busy()]).toEqual([true, true]);
        await tool.stop();
        expect(await tool.over).toMatchObject({ end: 'STOPPED', gone: true });
        expect([startOf(tool.mark.pid), startOf(child), lock.busy()]).toEqual([null, null, false]);
    });

    it.each([
        ['in its own group', '', 0],
        ['in a group of its own, once it was seen', ", detached: true", 400],
    ])('it ends by itself and leaves another running, %s: that goes too, before the place is free', async (_which, how, forMs) => {
        const leaves = `const c = require('child_process').spawn('/bin/sleep', ['600'], { stdio: 'ignore'${how} }); c.unref(); console.log('child ' + c.pid); setTimeout(() => process.exit(3), ${forMs})`;
        // No job folder among the arguments: nothing on a command line leads to it.
        const tool = await launchTool(profile(['-e', leaves]), place, { lock, signal: never });
        const result = await tool.over;
        const child = Number(/child (\d+)/.exec(tool.printed().text)![1]);
        expect([startOf(child), lock.busy()]).toEqual([null, false]);
        expect(result).toEqual({ end: 'EXITED', exitCode: 3, gone: true });
    });

    it('the host goes down', async () => {
        const host = new AbortController();
        const tool = await launchTool(program(FAMILY), place, { lock, signal: host.signal });
        await said(tool, /child/);
        host.abort();
        expect(await tool.over).toMatchObject({ end: 'STOPPED', gone: true });
    });

    it('its time is up', async () => {
        const tool = await launchTool(program(FAMILY, { timeMaxMs: 300 }), place, { lock, signal: never });
        expect(await tool.over).toMatchObject({ end: 'TOO_LONG', gone: true });
    });

    it('it takes more memory than it may', async () => {
        const hungry = "const all = []; setInterval(() => all.push(Buffer.alloc(32 * 1024 * 1024, 1)), 5)";
        const tool = await launchTool(program(hungry, { memoryMaxBytes: 300 * 1_024 * 1_024 }), place, { lock, signal: never });
        expect(await tool.over).toMatchObject({ end: 'TOO_MUCH_MEMORY', gone: true });
    });

    it('it prints more than is kept', async () => {
        const tool = await launchTool(program("process.stdout.write('x'.repeat(200000))"), place, { lock, signal: never });
        await tool.over;
        expect([tool.printed().text.length, tool.printed().cut]).toEqual([64 * 1_024, true]);
    });

    it('a file that is no program is NOT_STARTED, and the place is free', async () => {
        const file = path.join(top, 'not a program');
        await writeFile(file, 'words');
        const tool = await launchTool(profile([]), { ...place, executable: file }, { lock, signal: never });
        expect(await tool.over).toMatchObject({ end: 'NOT_STARTED' });
        expect(lock.busy()).toBe(false);
    });
});

it('one at a time: a second program waits its turn by being refused', async () => {
    const first = await launchTool(profile(['-e', 'setInterval(() => {}, 1000)']), place, { lock, signal: never });
    await expect(launchTool(profile(['-e', '0']), place, { lock, signal: never })).rejects.toBeInstanceOf(ToolSlotTakenError);
    await first.stop();
    const second = await launchTool(profile(['-e', '0']), place, { lock, signal: never });
    expect((await second.over).end).toBe('EXITED');
});
