/**
 * A TOOL SHUT IN (Phase 14.2): the launch policy with `sandbox`, in the real bubblewrap and with Node in the place of
 * Blender. It runs where the exporter's tools do (`EXPORT_TOOLS=1`: CI's Test job installs the pinned bubblewrap), and
 * fails there without one. What the exporter's own tools get is `export-sandbox.test.ts`'s, which nothing here changes.
 */
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { bwrapArgs, sandboxedCommand, type SandboxSpec } from '@/lib/export/sandbox';
import { takeMachineLock, type MachineLock } from '@/lib/tools/host/machine-lock';
import { launchTool, type LaunchPlace, type LaunchProfile } from '@/lib/tools/launch';

const never = new AbortController().signal;
let top: string;
let place: LaunchPlace;
let lock: MachineLock;
const at = (...p: string[]) => path.join(top, ...p);
beforeEach(async () => {
    top = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ink-shut-in-')));
    for (const n of ['Project', 'job', 'job.home', 'app data', 'ours']) await mkdir(at(n));
    await writeFile(at('Project', 'story.txt'), 'theirs');
    await writeFile(at('ours', 'program.txt'), 'ours');
    place = { executable: process.execPath, projectRoot: at('Project'), jobFolder: at('job'), privateFolder: at('job.home') };
    lock = await takeMachineLock(at('app data'));
});
afterEach(async () => {
    lock.release();
    await rm(top, { recursive: true, force: true });
});

const MIB = 1_024 ** 2;
const profile = (code: string, over: Partial<LaunchProfile> = {}): LaunchProfile => ({
    id: 'shut-in',
    args: ['-e', code, { folder: 'JOB' }],
    memoryMaxBytes: 1_024 * MIB,
    timeMaxMs: 60_000,
    variables: { HOME: { folder: 'PRIVATE' }, TMPDIR: { folder: 'PRIVATE' }, OURS: 'constant' },
    sandbox: { readOnly: [at('ours')], fileMaxBytes: 64 * MIB, privateMaxBytes: 64 * MIB },
    ...over,
});
const run = async (code: string, over?: Partial<LaunchProfile>, o: { environment?: Record<string, string> } = {}) => {
    const tool = await launchTool(profile(code, over), place, { lock, signal: never, ...o });
    return { ...(await tool.over), text: tool.printed().text };
};

describe('the option of the sandbox', () => {
    const spec = (over: Partial<SandboxSpec> = {}): SandboxSpec => ({ dir: at('job.home'), readOnly: [], limits: { cpuSeconds: 1, memoryBytes: 512 * MIB, fileBytes: 128 * MIB, diskBytes: 128 * MIB }, ...over });

    it('without it the arguments are the ones they were, and with it one folder more can be written', () => {
        const [before, after] = [bwrapArgs(spec()), bwrapArgs(spec({ writable: at('job') }))];
        expect(before).not.toContain(at('job'));
        const i = after.indexOf(at('job'));
        expect(after.slice(i - 1, i + 2)).toEqual(['--bind', at('job'), at('job')]);
        expect([...after.slice(0, i - 1), ...after.slice(i + 2)]).toEqual(before);
    });

    it.each<[string, () => string | Promise<string>]>([
        ['a path that is not whole', () => 'job'],
        ['a file', () => at('Project', 'story.txt')],
        ['a folder that is not there', () => at('none')],
        ['a link to a folder', async () => { await symlink(at('Project'), at('link')); return at('link'); }],
        ['the private folder itself', () => at('job.home')],
        ['a folder the private one lies in', () => top],
        ['the whole disk', () => '/'],
    ])('%s is not one that can be written', async (_, folder) => {
        const writable = await folder();
        expect(() => sandboxedCommand(spec({ writable }), ['/bin/true'], 'bwrap')).toThrow(/WRITABLE_PATH_REFUSED|READ_ONLY_PATH_REFUSED/);
    });
});

(process.env.EXPORT_TOOLS === '1' && process.platform === 'linux' ? describe : describe.skip)('a program shut in (EXPORT_TOOLS=1)', () => {
    it('it writes in its job folder and nowhere else, sees no project, no network and nothing of our environment', async () => {
        const code = `
            const fs = require('node:fs'), net = require('node:net');
            const job = process.argv[1], home = process.env.HOME;
            const writes = (f) => { try { fs.writeFileSync(f + '/planted', 'x'); return true; } catch { return false; } };
            const reads = (f) => { try { fs.readFileSync(f); return true; } catch { return false; } };
            const s = net.connect({ host: '1.1.1.1', port: 80, timeout: 3000 });
            const say = (network) => { fs.writeFileSync(job + '/seen.json', JSON.stringify({ env: process.env, cwd: process.cwd(), network,
                wrote: [job, home, ${JSON.stringify(at('Project'))}, ${JSON.stringify(at('ours'))}, ${JSON.stringify(top)}, '/usr', '/etc', '/dev', '/'].map(writes),
                read: [${JSON.stringify(at('ours', 'program.txt'))}, ${JSON.stringify(at('Project', 'story.txt'))}, '/etc/shadow'].map(reads) })); process.exit(0); };
            s.on('connect', () => say(true)); s.on('error', () => say(false)); s.on('timeout', () => say(false));`;
        expect(await run(code, {}, { environment: { ...(process.env as Record<string, string>), DATABASE_URL: 'postgresql://a:b@c/d', HOME: '/home/author' } })).toMatchObject({ end: 'EXITED', exitCode: 0, gone: true });
        const seen = JSON.parse(await readFile(at('job', 'seen.json'), 'utf8')) as { env: Record<string, string>; cwd: string; network: boolean; wrote: boolean[]; read: boolean[] };
        expect(seen.env).toMatchObject({ HOME: at('job.home'), TMPDIR: at('job.home'), OURS: 'constant' });
        expect(Object.keys(seen.env).filter((n) => !['HOME', 'TMPDIR', 'OURS', 'PATH', 'LANG', 'TZ', 'PWD', 'SHLVL', '_', 'OLDPWD'].includes(n))).toEqual([]);
        expect(seen).toMatchObject({ cwd: at('job.home'), network: false, wrote: [true, true, false, false, false, false, false, false, false], read: [true, false, false] });
        expect((await readdir(at('job'))).sort()).toEqual(['planted', 'seen.json']);
        expect(await readdir(at('Project'))).toEqual(['story.txt']);
    });

    it.each<[string, string, Partial<LaunchProfile>, string]>([
        ['time', "require('child_process').spawn('/bin/sleep', ['600']); setInterval(() => {}, 1000)", { timeMaxMs: 1_500 }, 'TOO_LONG'],
        ['memory', "require('child_process').spawn('/bin/sleep', ['600']); const held = []; setInterval(() => held.push(Buffer.alloc(32 * 1024 * 1024, 1)), 5)", { memoryMaxBytes: 400 * MIB }, 'TOO_MUCH_MEMORY'],
    ])('past its %s it is ended with all it started', async (_, code, over, end) => {
        expect(await run(code, over)).toMatchObject({ end, gone: true });
        expect(lock.busy()).toBe(false);
    });

    it('a file larger than it may be is not finished, and ends nobody else', async () => {
        const code = "const fs = require('node:fs'); const f = fs.openSync(process.argv[1] + '/big', 'w'); const b = Buffer.alloc(1024 * 1024); try { for (let i = 0; i < 80; i++) fs.writeSync(f, b); } catch (e) { process.exit(9); }";
        expect(await run(code)).toMatchObject({ end: 'EXITED' });
        expect((await readFile(at('job', 'big'))).length).toBeLessThanOrEqual(64 * MIB);
    });
});

it('without bubblewrap it is not started, and says why', async () => {
    if (process.platform !== 'linux') return;
    const before = process.env.EXPORT_BWRAP_PATH;
    jest.resetModules();
    process.env.EXPORT_BWRAP_PATH = '/nowhere/bwrap';
    try {
        const fresh = await import('@/lib/tools/launch');
        await expect(fresh.launchTool(profile('1'), place, { lock, signal: never })).rejects.toMatchObject({ name: 'LaunchRefusedError', reason: 'NO_SANDBOX' });
    } finally {
        if (before === undefined) delete process.env.EXPORT_BWRAP_PATH;
        else process.env.EXPORT_BWRAP_PATH = before;
    }
});
