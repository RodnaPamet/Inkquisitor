/**
 * THE FINDER ON THIS VERY COMPUTER (Phase 13.4): its disk, a real shell and real programs, small ones we wrote. What is asked
 * of Windows and macOS is asked of the functions alone; nobody has run those halves yet.
 */
import { chmod, mkdir, mkdtemp, readdir, realpath, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { lookForTools } from '@/lib/tools/discovery';
import { placesOf, thisComputer } from '@/lib/tools/discovery/host';
import { foldersOf, LOGIN_PATH_ARGS, loginShellPath } from '@/lib/tools/discovery/login-path';
import { takeMachineLock, type MachineLock } from '@/lib/tools/host/machine-lock';
import { launchTool } from '@/lib/tools/launch';

let top: string;
let lock: MachineLock;
const kept = { ...process.env };
const never = new AbortController().signal;

beforeEach(async () => {
    top = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ink-find-')));
    for (const f of ['app data', 'My tools', 'Game']) await mkdir(path.join(top, f));
    lock = await takeMachineLock(path.join(top, 'app data'));
});
afterEach(async () => {
    process.env = { ...kept };
    lock.release();
    await rm(top, { recursive: true, force: true });
});

const program = async (at: string, text: string): Promise<string> => {
    await writeFile(at, `#!/bin/sh\n${text}\n`);
    await chmod(at, 0o755);
    return at;
};
const computer = (o: { signal?: AbortSignal; apart?: string[] } = {}) => thisComputer({ appData: path.join(top, 'app data'), lock, signal: o.signal ?? never, apart: o.apart ?? [] });

it('a program on the path of the author’s own shell is found and says its version; its shell sees none of our secrets', async () => {
    const own = await program(path.join(top, 'My tools', 'blender'), 'echo "Blender 4.5.1 LTS"');
    // A shell whose profile prints, and that adds a folder nobody else knows.
    process.env.SHELL = await program(path.join(top, 'shell'), `env > "${top}/seen"; echo "$@" >> "${top}/seen"; echo "Welcome back"; echo "/usr/nothing:${path.join(top, 'My tools')}"`);
    process.env.ANTHROPIC_API_KEY = 'a-provider-key';
    const { found } = await lookForTools(computer(), { tools: ['BLENDER'], known: [], apart: [] });
    expect(found.filter((f) => f.executable === own)).toMatchObject([{ toolVersion: '4.5.1', foundBy: 'PATH', publisherChecked: false }]);
    const seen = await computer().read(path.join(top, 'seen'));
    expect(seen).toContain(LOGIN_PATH_ARGS.join(' '));
    expect(seen).not.toContain('a-provider-key');
    // The empty folder a program was asked in is gone again, and the place is free.
    expect((await readdir(path.join(top, 'app data', 'tool-host'))).filter((n) => n.startsWith('ask-'))).toEqual([]);
    expect(lock.busy()).toBe(false);
});

it('a program is told the constants it is asked with, and they take nothing of its environment', async () => {
    const says = await program(path.join(top, 'My tools', 'says'), 'echo "$UNITY_NO_CLOUD $PATH"');
    expect((await computer().run(says, [], 5_000, { UNITY_NO_CLOUD: '1', PATH: '/nowhere' })).text.trim()).toBe('1 /usr/bin:/bin:/usr/sbin:/sbin');
});

it('a real login shell says its path', async () => {
    const c = computer();
    const said = await loginShellPath('linux', '/bin/bash', c.run);
    expect(foldersOf(said ?? '', 'linux')).toContain('/usr/bin');
});

it('a shell that fails, or is none, says nothing', async () => {
    const ask = async (over: object) => loginShellPath('linux', '/bin/x', async () => ({ end: 'EXITED', exitCode: 0, text: '/a', ...over }));
    expect([await ask({}), await ask({ exitCode: 1 }), await ask({ end: 'TOO_LONG' }), await ask({ text: ' \n' })]).toEqual(['/a', null, null, null]);
    expect([await loginShellPath('win32', '/bin/bash', computer().run), await loginShellPath('linux', null, computer().run), await loginShellPath('linux', 'bash', computer().run)]).toEqual([null, null, null]);
    expect(await loginShellPath('linux', '/bin/x', () => Promise.reject(new Error('no')))).toBeNull();
});

it('a search path is its full folders on this computer, each once', () => {
    expect(foldersOf('/usr/bin::/usr/bin:relative://share/x:/opt/a b', 'linux')).toEqual(['/usr/bin', '/opt/a b']);
    expect(foldersOf('C:\\A;"D:\\B c";\\\\server\\x;.;%X%', 'win32')).toEqual(['C:\\A', 'D:\\B c']);
});

it('the places are the ones the system names, on Windows however they are spelt', () => {
    expect(placesOf({ appdata: 'C:\\U\\a', PROGRAMDATA: 'C:\\PD', ProgramFiles: 'D:\\P', UNITY_CLI_HOME: 'relative' }, 'win32', 'C:\\U')).toEqual({ home: 'C:\\U', appData: 'C:\\U\\a', programData: 'C:\\PD', programFiles: ['D:\\P'], unityCliHome: null });
    expect(placesOf({ APPDATA: '/x', UNITY_CLI_HOME: '/opt/u' }, 'linux', '')).toEqual({ home: null, appData: null, programData: null, programFiles: [], unityCliHome: '/opt/u' });
});

it('a link is followed; a pipe is not read and not waited for; what is not there is nothing; a huge list is refused', async () => {
    const c = computer();
    const file = path.join(top, 'My tools', 'list.json');
    await writeFile(file, '\uFEFF{"a":1}');
    await symlink(file, path.join(top, 'link'));
    expect(await c.where(path.join(top, 'link'))).toEqual({ path: file, kind: 'FILE' });
    expect(await c.where(path.join(top, 'My tools'))).toEqual({ path: path.join(top, 'My tools'), kind: 'FOLDER' });
    expect([await c.read(file), await c.read(top), await c.read(path.join(top, 'no')), await c.where(path.join(top, 'no')), await c.list(path.join(top, 'no'))]).toEqual(['{"a":1}', null, null, null, []]);
    const { execFileSync } = await import('node:child_process');
    execFileSync('mkfifo', [path.join(top, 'pipe')]);
    expect(await c.read(path.join(top, 'pipe'))).toBeNull();
    await truncate(file, 5 * 1_024 * 1_024);
    await expect(c.read(file)).rejects.toThrow('too large');
    expect([await c.registry('HKLM\\X'), await c.signature(file)]).toEqual([null, null]);
});

it('a program in a linked project’s folder is not started, and its version stays unknown', async () => {
    const inside = await program(path.join(top, 'Game', 'blender'), `touch "${top}/ran"; echo "Blender 9.9.9"`);
    await symlink(inside, path.join(top, 'My tools', 'blender'));
    expect(await computer({ apart: [path.join(top, 'Game')] }).run(path.join(top, 'My tools', 'blender'), ['--version'], 5_000)).toEqual({ end: 'NOT_STARTED', exitCode: null, text: '', cut: false });
    expect(await readdir(top)).not.toContain('ran');
});

it('while a tool of ours runs, or where one cannot be started at all, the look goes on without the answer', async () => {
    const own = await program(path.join(top, 'My tools', 'blender'), 'echo "Blender 4.5.1"');
    const known = [{ id: 'k', tool: 'BLENDER' as const, executable: own, foundBy: 'AUTHOR' as const, chosenByAuthor: true }];
    const said = async () => (await lookForTools(computer(), { tools: ['BLENDER'], known, apart: [] })).found.find((f) => f.executable === own);
    const editor = await launchTool({ id: 'editor', args: ['-c', 'sleep 600'], memoryMaxBytes: 1_024 ** 3, timeMaxMs: 60_000 }, { executable: '/bin/sh', projectRoot: path.join(top, 'Game'), jobFolder: path.join(top, 'app data') }, { lock, signal: never });
    expect(await said()).toMatchObject({ toolVersion: 'unknown', problem: 'NO_ANSWER' });
    await editor.stop();
    expect(await said()).toMatchObject({ toolVersion: '4.5.1', problem: null });
    await chmod(own, 0o644);
    expect(await said()).toMatchObject({ toolVersion: 'unknown', problem: 'NO_ANSWER' });
});

it('one that hangs is ended with all it started; a look that is called off stops there', async () => {
    const hangs = await program(path.join(top, 'My tools', 'hangs'), 'sleep 600 & echo started; sleep 600');
    expect(await computer().run(hangs, [], 300)).toMatchObject({ end: 'TOO_LONG', exitCode: null });
    expect(lock.busy()).toBe(false);
    const stop = new AbortController();
    const asked = computer({ signal: stop.signal }).run(hangs, [], 60_000);
    setTimeout(() => stop.abort(), 200);
    await expect(asked).rejects.toThrow();
    expect(lock.busy()).toBe(false);
});
