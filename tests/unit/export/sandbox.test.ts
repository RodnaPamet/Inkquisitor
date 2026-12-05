/**
 * The tools' sandbox policy (6.H-b, D42), as arguments: what bubblewrap is told is what holds the tools in. The
 * behaviour itself — no file, no network, the caps — is proved against the real tools in
 * tests/integration/export-sandbox.test.ts; this suite pins the shape a careless edit would loosen.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { assertBindable, bwrapArgs, SandboxUnavailableError, sandboxedCommand, sandboxMode, symlinkTargetsOutside, toolEnv, toolPaths, ulimitPrefix, type SandboxSpec } from '@/lib/export/sandbox';

const LIMITS = { cpuSeconds: 10, memoryBytes: 256 * 1024 * 1024, fileBytes: 1024 * 1024 };

function spec(extra: Partial<SandboxSpec> = {}): SandboxSpec {
    return { dir: '/tmp/inkquisitor-run-abc', readOnly: ['/opt/tool'], limits: LIMITS, ...extra };
}

/** The pairs and triples of a bwrap argument list, as strings ("--ro-bind /usr /usr"). */
function options(args: string[]): string[] {
    const arity: Record<string, number> = { '--cap-drop': 1, '--ro-bind': 2, '--bind': 2, '--symlink': 2, '--setenv': 2, '--proc': 1, '--dev': 1, '--remount-ro': 1, '--chdir': 1 };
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

    it('binds exactly one writable directory, the run’s own, and remounts the root read-only after it', () => {
        const writable = opts.filter((o) => o.startsWith('--bind '));
        expect(writable).toEqual(['--bind /tmp/inkquisitor-run-abc /tmp/inkquisitor-run-abc']);
        expect(opts.indexOf('--remount-ro /')).toBeGreaterThan(opts.indexOf(writable[0]));
        expect(opts).toContain('--chdir /tmp/inkquisitor-run-abc');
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
        expect(ulimitPrefix(LIMITS)).toEqual(['/bin/sh', '-c', 'ulimit -c 0; ulimit -t 15; ulimit -f 2048; exec "$0" "$@"']);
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
