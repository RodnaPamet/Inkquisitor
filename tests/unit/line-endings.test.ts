/**
 * LINE ENDINGS ARE LF ON EVERY MACHINE (Phase 10.1). Git on Windows installs with `core.autocrlf=true`, which rewrites
 * every text file with CRLF at checkout. Prisma records each migration by the SHA-256 of its file, and a test pins
 * LICENSE and the book fonts by theirs, so a Windows checkout would refuse to migrate and fail tests that say nothing of
 * line endings. `.gitattributes` holds every text file at LF, and every binary extension as bytes.
 *
 * The Windows checkout is acted out here with git itself: git decides line endings from `core.autocrlf` and
 * `core.eol`, not from the operating system, so a repository with Windows' two settings checks out what Windows' does.
 * `.github/workflows/windows-checkout.yml` asks a Windows runner the same, with the same script.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { BINARY_EXTENSIONS } from '../helpers/binary-extensions';
import { REPO_ROOT, repoRelativeFiles } from '../helpers/repo-files';

const { compareCheckout, DEFAULT_PATHS } = require('../../scripts/compare-checkout.js') as {
    compareCheckout: (root: string, paths?: readonly string[]) => { files: string[]; differ: string[] };
    DEFAULT_PATHS: readonly string[];
};

const ATTRIBUTES = fs.readFileSync(path.join(REPO_ROOT, '.gitattributes'), 'utf8');
const rules = ATTRIBUTES.split('\n').filter((l) => l.trim() !== '' && !l.startsWith('#'));
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

it('says LF for every text file, and SQL by name', () => {
    expect(rules[0]).toBe('* text=auto eol=lf');
    expect(rules).toContain('*.sql text eol=lf');
});

it('marks exactly the extensions of BINARY_EXTENSIONS as binary, once each, after the general rule', () => {
    const binary = rules.filter((r) => /\sbinary$/.test(r)).map((r) => r.replace(/^\*(\S+)\s+binary$/, '$1'));
    expect([...binary].sort()).toEqual([...BINARY_EXTENSIONS].sort());
    expect(rules).toHaveLength(binary.length + 2);
    // what the bridges and the desktop application will bring, before the first of them lands: a text guess corrupts one
    expect(binary).toEqual(expect.arrayContaining(['.glb', '.hdr', '.exr', '.fbx', '.blend', '.usdc', '.uasset', '.umap', '.mb', '.p12', '.pfx']));
});

it('the index holds no CRLF, so a renormalised tree is clean', () => {
    const eol = git(REPO_ROOT, 'ls-files', '--eol').split('\n').filter(Boolean);
    expect(eol.length).toBeGreaterThan(1000);
    expect(eol.filter((l) => /^i\/(?:crlf|mixed)\b/.test(l))).toEqual([]);
});

it('this checkout holds the bytes git stored, and the comparison refuses to compare nothing', () => {
    const { files, differ } = compareCheckout(REPO_ROOT);
    expect(files.length).toBeGreaterThan(50);
    // a migration being written now differs from its staged copy: only line endings are this test's business
    const crlf = differ.filter((f) => fs.existsSync(path.join(REPO_ROOT, f)) && fs.readFileSync(path.join(REPO_ROOT, f)).includes('\r\n'));
    expect(crlf).toEqual([]);
    const nothing = spawnSync(process.execPath, [path.join(REPO_ROOT, 'scripts/compare-checkout.js'), 'no/such/folder'], { cwd: REPO_ROOT, encoding: 'utf8' });
    expect([nothing.status, nothing.stderr]).toEqual([1, 'compare-checkout: git lists no file there, so nothing was compared.\n']);
});

describe('a Windows checkout (core.autocrlf=true, core.eol=crlf)', () => {
    const files = [...repoRelativeFiles().filter((f) => f.startsWith('prisma/migrations/')), 'LICENSE', 'fonts/noto-sans/NotoSans-Regular.ttf'];
    const sha = (file: string) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    /** Those of `files` whose bytes differ once committed and checked out again under Windows' settings. */
    const changedBy = (attributes: string | null): string[] => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-eol-'));
        try {
            git(dir, 'init', '-q');
            for (const [key, value] of [['core.autocrlf', 'true'], ['core.eol', 'crlf'], ['core.safecrlf', 'false'], ['user.name', 'Test'], ['user.email', 'test@example.invalid'], ['commit.gpgsign', 'false']]) git(dir, 'config', key, value);
            if (attributes !== null) fs.writeFileSync(path.join(dir, '.gitattributes'), attributes);
            for (const f of files) {
                fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
                fs.copyFileSync(path.join(REPO_ROOT, f), path.join(dir, f));
            }
            git(dir, 'add', '.');
            git(dir, 'commit', '-q', '-m', 'files');
            for (const f of files) fs.rmSync(path.join(dir, f));
            git(dir, 'checkout', '--', '.');
            const differ = files.filter((f) => sha(path.join(dir, f)) !== sha(path.join(REPO_ROOT, f)));
            // the workflow's own script, asked of the same checkout, compares every one of them and finds the same
            const asked = compareCheckout(dir, [...DEFAULT_PATHS, 'fonts']);
            expect([asked.files.sort(), asked.differ.sort()]).toEqual([[...files].sort(), [...differ].sort()]);
            return differ;
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    };

    it('leaves every migration, the licence and a font byte for byte as Linux has them', () => {
        expect(files.length).toBeGreaterThan(50);
        expect(changedBy(ATTRIBUTES)).toEqual([]);
    });

    it('would rewrite every migration without the attributes: the settings above do act', () => {
        const changed = changedBy(null);
        expect(changed).toContain('LICENSE');
        expect(changed.filter((f) => f.endsWith('.sql')).length).toBe(files.filter((f) => f.endsWith('.sql') && fs.statSync(path.join(REPO_ROOT, f)).size > 0).length);
    });
});
