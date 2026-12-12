/**
 * The tools' sandbox policy (6.H-b, D42), as arguments: what bubblewrap is told is what holds the tools in. The
 * behaviour itself — no file, no network, the caps — is proved against the real tools in
 * tests/integration/export-sandbox.test.ts; this suite pins the shape a careless edit would loosen.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { EPUBCHECK_LIMITS, heapFor } from '@/lib/export/epubcheck';
import { RENDER_LIMITS } from '@/lib/export/chromium-pdf';
import {
    assertBindable,
    assertDiskWithinMemory,
    assertInput,
    bwrapArgs,
    OUT_OF_SPACE_EXIT,
    OUT_OF_SPACE_MARKER,
    OUT_OF_SPACE_RESERVE_BYTES,
    privateDirUsage,
    SandboxUnavailableError,
    sandboxedCommand,
    sandboxMode,
    symlinkTargetsOutside,
    toolEnv,
    toolPaths,
    ulimitPrefix,
    type SandboxSpec,
} from '@/lib/export/sandbox';

const LIMITS = { cpuSeconds: 10, memoryBytes: 256 * 1024 * 1024, fileBytes: 4 * 1024 * 1024, diskBytes: 64 * 1024 * 1024 };

function spec(extra: Partial<SandboxSpec> = {}): SandboxSpec {
    return { dir: '/tmp/inkquisitor-run-abc', readOnly: ['/opt/tool'], limits: LIMITS, ...extra };
}

/** The pairs and triples of a bwrap argument list, as strings ("--ro-bind /usr /usr"). */
function options(args: string[]): string[] {
    const arity: Record<string, number> = { '--cap-drop': 1, '--ro-bind': 2, '--bind': 2, '--symlink': 2, '--setenv': 2, '--proc': 1, '--dev': 1, '--remount-ro': 1, '--chdir': 1, '--perms': 1, '--size': 1, '--tmpfs': 1 };
    const out: string[] = [];
    for (let i = 0; i < args.length; ) {
        const n = arity[args[i]] ?? 0;
        out.push(args.slice(i, i + 1 + n).join(' '));
        i += 1 + n;
    }
    return out;
}

describe('the bubblewrap policy', () => {
    const opts = options(bwrapArgs(spec({ env: { FONTCONFIG_FILE: '/tmp/inkquisitor-run-abc/fonts.conf' } })));

    it('unshares every namespace, dies with its parent, starts a new session and drops every capability', () => {
        // Without --cap-drop, bubblewrap run by root keeps every capability inside, and the tool can remount its
        // read-only binds writable (the integration suite proves it cannot).
        expect(opts.slice(0, 4)).toEqual(['--unshare-all', '--die-with-parent', '--new-session', '--cap-drop ALL']);
        expect(opts).not.toContain('--share-net');
        expect(opts.filter((o) => o.startsWith('--cap-add'))).toEqual([]);
    });

    it('makes /dev read-only after creating it (bubblewrap’s /dev is a writable tmpfs otherwise)', () => {
        expect(opts.indexOf('--remount-ro /dev')).toBeGreaterThan(opts.indexOf('--dev /dev'));
    });

    it('refuses to bind the root, the app’s directory or a directory holding it; a directory inside the app is a tool’s own', () => {
        const app = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-sandbox-app-'));
        try {
            fs.mkdirSync(path.join(app, 'fonts'));
            for (const p of ['/', app, path.dirname(app), 'relative/dir']) expect(() => assertBindable(p, app)).toThrow(SandboxUnavailableError);
            expect(() => assertBindable(path.join(app, 'fonts'), app)).not.toThrow();
            expect(() => assertBindable('/opt/tool', app)).not.toThrow();
            // Through the policy too: a misplaced EPUBCheck at the app's top level is refused, never bound.
            expect(() => bwrapArgs(spec({ readOnly: [process.cwd()] }))).toThrow(SandboxUnavailableError);
        } finally {
            fs.rmSync(app, { recursive: true, force: true });
        }
    });

    it('makes exactly one writable directory, the run’s own: a 0700 tmpfs of the disk cap’s size, never a bind of the host’s (issue #96)', () => {
        expect(opts.filter((o) => o.startsWith('--bind '))).toEqual([]);
        expect(opts.filter((o) => o.startsWith('--tmpfs '))).toEqual(['--tmpfs /tmp/inkquisitor-run-abc']);
        const at = opts.indexOf('--tmpfs /tmp/inkquisitor-run-abc');
        // --perms and --size apply to the NEXT mount: they sit directly before it.
        expect(opts.slice(at - 2, at)).toEqual(['--perms 0700', `--size ${LIMITS.diskBytes}`]);
        expect(opts.filter((o) => o.startsWith('--size '))).toEqual([`--size ${LIMITS.diskBytes}`]);
        expect(opts.indexOf('--remount-ro /')).toBeGreaterThan(at);
        expect(opts).toContain('--chdir /tmp/inkquisitor-run-abc');
    });

    it('binds each input read-only into the tmpfs at its own path, after the tmpfs and before the root is made read-only', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inkquisitor-run-'));
        try {
            const input = path.join(dir, 'book.epub');
            fs.writeFileSync(input, 'x');
            const o = options(bwrapArgs(spec({ dir, inputs: [input] })));
            const tmpfs = o.indexOf(`--tmpfs ${dir}`);
            const bind = o.indexOf(`--ro-bind ${input} ${input}`);
            expect(bind).toBeGreaterThan(tmpfs);
            expect(o.indexOf('--remount-ro /')).toBeGreaterThan(bind);
            // An input is a file directly in the run's directory, and nothing else: never a way to bind more.
            fs.mkdirSync(path.join(dir, 'sub'));
            fs.writeFileSync(path.join(dir, '.hidden'), 'x');
            for (const bad of ['/etc/passwd', path.join(dir, 'sub'), path.join(dir, 'missing'), path.join(dir, '.hidden'), 'book.epub', path.join(os.tmpdir(), 'book.epub')]) {
                expect(() => assertInput(bad, dir)).toThrow(SandboxUnavailableError);
            }
            expect(() => bwrapArgs(spec({ dir, inputs: ['/etc/passwd'] }))).toThrow(SandboxUnavailableError);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('refuses a directory that would not fit in the memory cap it is counted in, and the shipped caps fit', () => {
        for (const diskBytes of [0, -1, 1.5, OUT_OF_SPACE_RESERVE_BYTES, LIMITS.memoryBytes, LIMITS.memoryBytes + 1]) {
            expect(() => assertDiskWithinMemory({ ...LIMITS, diskBytes })).toThrow(SandboxUnavailableError);
            expect(() => bwrapArgs(spec({ limits: { ...LIMITS, diskBytes } }))).toThrow(SandboxUnavailableError);
        }
        // The largest file must take the shell's probe, or every failed run would read as a full directory.
        expect(() => assertDiskWithinMemory({ ...LIMITS, fileBytes: OUT_OF_SPACE_RESERVE_BYTES })).toThrow(SandboxUnavailableError);
        // The sizes fitted to the exporter container (issue #96 review): 128 MiB for EPUBCheck, 256 MiB for Chromium.
        expect(EPUBCHECK_LIMITS.diskBytes).toBe(128 * 1024 * 1024);
        expect(RENDER_LIMITS.diskBytes).toBe(256 * 1024 * 1024);
        expect(() => assertDiskWithinMemory(EPUBCHECK_LIMITS)).not.toThrow();
        expect(() => assertDiskWithinMemory(RENDER_LIMITS)).not.toThrow();
        // The JVM's heap is half of what the directory leaves of the cap, so a full directory and a full heap fit.
        expect(heapFor(EPUBCHECK_LIMITS) * 1024 * 1024 + EPUBCHECK_LIMITS.diskBytes).toBeLessThan(EPUBCHECK_LIMITS.memoryBytes);
        expect(heapFor(EPUBCHECK_LIMITS)).toBe(320);
    });

    it('binds read-only only system directories, the loader’s files and the tool’s own paths — never /etc, /home, /root, /var, /run, the app or /tmp', () => {
        const ro = opts.filter((o) => o.startsWith('--ro-bind ')).map((o) => o.split(' ')[1]);
        for (const p of ro) expect([p, /^(\/usr|\/bin|\/sbin|\/lib\w*|\/etc\/ld[.-][\w.-]+|\/opt\/tool)$/.test(p)]).toEqual([p, true]);
        expect(ro).toContain('/opt/tool');
        for (const p of ['/etc', '/home', '/root', '/var', '/run', '/tmp', process.cwd()]) expect(ro).not.toContain(p);
        expect(opts).toContain('--proc /proc');
        expect(opts).toContain('--dev /dev');
    });

    it('clears the environment and sets only PATH, HOME, TMPDIR, LANG, TZ and what the caller adds', () => {
        expect(opts).toContain('--clearenv');
        const set = opts.filter((o) => o.startsWith('--setenv ')).map((o) => o.split(' ')[1]);
        expect(set.sort()).toEqual(['FONTCONFIG_FILE', 'HOME', 'LANG', 'PATH', 'TMPDIR', 'TZ']);
        expect(toolEnv(spec())).toEqual({ PATH: '/usr/bin:/bin', HOME: '/tmp/inkquisitor-run-abc', TMPDIR: '/tmp/inkquisitor-run-abc', LANG: 'C.UTF-8', TZ: 'UTC' });
    });

    it('sets no core files, a CPU backstop above the cap and the file-size cap before the tool starts', () => {
        const [sh, c, script] = ulimitPrefix(LIMITS);
        expect([sh, c]).toEqual(['/bin/sh', '-c']);
        expect(script.startsWith('ulimit -c 0; ulimit -t 15; ulimit -f 8192; "$0" "$@"; s=$?; ')).toBe(true);
    });

    describe('the shell around the tool', () => {
        const run = (tmpdir: string, tool: string) =>
            spawnSync(ulimitPrefix(LIMITS)[0], [...ulimitPrefix(LIMITS).slice(1), '/bin/sh', '-c', tool, 'arg-one'], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', TMPDIR: tmpdir } as unknown as NodeJS.ProcessEnv });
        let dir: string;
        beforeEach(() => {
            dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-sandbox-shell-'));
        });
        afterEach(() => {
            fs.chmodSync(dir, 0o700);
            fs.rmSync(dir, { recursive: true, force: true });
        });

        it('passes the tool its arguments and its exit code, and names nothing when the directory has room', () => {
            expect(run(dir, 'echo "$0"; exit 0')).toMatchObject({ status: 0, stdout: 'arg-one\n', stderr: '' });
            expect(run(dir, 'exit 3')).toMatchObject({ status: 3, stderr: '' });
        });

        it('names a full directory when the tool failed and one byte cannot be written there', () => {
            // A directory nobody may write stands in for a full tmpfs (both refuse the shell's one-byte probe). Root
            // writes past a mode, so the probe is pointed at a path that cannot be created instead.
            const full = process.getuid?.() === 0 ? path.join(dir, 'not-a-dir', 'x') : dir;
            if (full === dir) fs.chmodSync(dir, 0o500);
            const r = run(full, 'exit 3');
            expect(r.status).toBe(OUT_OF_SPACE_EXIT);
            expect(r.stderr).toContain(OUT_OF_SPACE_MARKER);
            // A tool that SUCCEEDED is never reported as out of space, whatever the directory holds.
            expect(run(full, 'exit 0')).toMatchObject({ status: 0, stderr: '' });
        });
    });

    it('wraps the tool in bubblewrap by default, and in the limits alone only when the sandbox is off', () => {
        const prev = { bwrap: process.env.EXPORT_BWRAP_PATH, mode: process.env.EXPORT_SANDBOX };
        try {
            process.env.EXPORT_BWRAP_PATH = '/opt/bwrap';
            delete process.env.EXPORT_SANDBOX;
            expect(sandboxMode()).toBe('bwrap');
            const on = sandboxedCommand(spec(), ['/opt/tool/bin/run', '--flag']);
            expect(on.file).toBe('/opt/bwrap');
            expect(on.args.slice(on.args.indexOf('--'))).toEqual(['--', ...ulimitPrefix(LIMITS), '/opt/tool/bin/run', '--flag']);
            process.env.EXPORT_SANDBOX = 'off';
            expect(sandboxMode()).toBe('off');
            const off = sandboxedCommand(spec(), ['/opt/tool/bin/run', '--flag']);
            expect([off.file, ...off.args]).toEqual([...ulimitPrefix(LIMITS), '/opt/tool/bin/run', '--flag']);
            process.env.EXPORT_SANDBOX = 'something else';
            expect(sandboxMode()).toBe('bwrap');
        } finally {
            if (prev.bwrap === undefined) delete process.env.EXPORT_BWRAP_PATH;
            else process.env.EXPORT_BWRAP_PATH = prev.bwrap;
            if (prev.mode === undefined) delete process.env.EXPORT_SANDBOX;
            else process.env.EXPORT_SANDBOX = prev.mode;
        }
    });
});

describe('the private directory’s usage', () => {
    it('is read only from a tmpfs of exactly the asked size: the host’s directory (or a missing process) is never taken for it', () => {
        // This process's own root holds no tmpfs of 3 MiB + 1 byte at os.tmpdir(): nothing is read.
        expect(privateDirUsage(process.pid, os.tmpdir(), 3 * 1024 * 1024 + 1)).toBeNull();
        expect(privateDirUsage(2 ** 30, os.tmpdir(), 1024 * 1024)).toBeNull();
    });

    // The issue #96 review: production's exporter /tmp is a tmpfs of 256 MiB, EPUBCheck's directory size EXACTLY, and
    // bubblewrap's first process (outside the sandbox) is listed first in the tree. /dev/shm stands in for that /tmp:
    // a tmpfs in this process's mount namespace, asked for at exactly its own size.
    (fs.existsSync('/dev/shm') && fs.statfsSync('/dev/shm').type === 0x01021994 ? it : it.skip)('never reads a tmpfs of exactly the asked size in THIS mount namespace (the host’s /tmp in production)', () => {
        const st = fs.statfsSync('/dev/shm');
        const exact = Number(st.blocks) * Number(st.bsize);
        // Every check but the namespace and the device would accept it…
        expect(st.type).toBe(0x01021994);
        // …and it is refused: this process is in this mount namespace, and the directory is the host's own device.
        expect(privateDirUsage(process.pid, '/dev/shm', exact)).toBeNull();
        // A host view naming another namespace still refuses it: the device is the host directory's own.
        expect(privateDirUsage(process.pid, '/dev/shm', exact, { mountNamespace: 'mnt:[0]', dev: fs.statSync('/dev/shm').dev })).toBeNull();
        // Only a different namespace AND a different device is read (the sandbox's view); with both, it is.
        expect(privateDirUsage(process.pid, '/dev/shm', exact, { mountNamespace: 'mnt:[0]', dev: -1 })).toEqual({ usedBytes: expect.any(Number), freeBytes: expect.any(Number) });
    });
});

describe('a tool’s own paths', () => {
    it('are its real install directory and the targets its links point to outside it, nested ones folded', () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-sandbox-unit-'));
        try {
            const home = path.join(root, 'jdk');
            const conf = path.join(root, 'etc-java');
            fs.mkdirSync(path.join(home, 'bin'), { recursive: true });
            fs.mkdirSync(path.join(conf, 'security'), { recursive: true });
            fs.writeFileSync(path.join(home, 'bin', 'java'), '');
            fs.symlinkSync(conf, path.join(home, 'conf'));
            fs.symlinkSync(path.join(conf, 'security'), path.join(home, 'security'));
            fs.symlinkSync(path.join(root, 'gone'), path.join(home, 'dangling'));
            fs.symlinkSync(path.join(home, 'bin', 'java'), path.join(root, 'java'));
            expect(symlinkTargetsOutside(home)).toEqual([conf, path.join(conf, 'security')]);
            expect(toolPaths(path.join(root, 'java'), (real) => path.dirname(path.dirname(real)))).toEqual([conf, home].sort());
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });
});
