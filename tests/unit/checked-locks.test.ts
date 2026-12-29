/**
 * EVERY LOCK THE PRODUCT INSTALLS FROM IS CHECKED (Phase 10.1, D68): scripts/check-lock.js judges each entry of
 * `CHECKED_LOCKS` with its own held tables. The root's lock is held by tests/unit/ci-workflow.test.ts; this file holds
 * what the second lock adds, on throwaway checkouts with a desktop/ package planted in them:
 *
 *   - a folder with neither a package.json nor a lock is skipped, one of the two alone fails;
 *   - a desktop entry fetched from Git, a desktop install script or command nobody listed, a lifecycle script, and a
 *     package its key list does not name each fail, named by their folder;
 *   - the root never installs desktop/ too: no workspace pattern and no key of the root's lock may reach it;
 *   - every package-lock.json git lists is checked, or excused with a reason.
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { REPO_ROOT, repoRelativeFiles } from '../helpers/repo-files';

interface HeldLock {
    readonly folder: string;
    readonly required: boolean;
    readonly bins: Record<string, unknown>;
    readonly aliases: Record<string, unknown>;
    readonly installScripts: Set<string>;
    readonly keysFile: string;
}
const { CHECKED_LOCKS, LOCK_KEYS_FILE, lockFoldersNotApart, repositoryInstallProblems } = require('../../scripts/check-lock.js') as {
    CHECKED_LOCKS: readonly HeldLock[];
    LOCK_KEYS_FILE: string;
    lockFoldersNotApart: (pkg: unknown, lock: unknown, folders: readonly string[]) => string[];
    repositoryInstallProblems: (root: string) => string[];
};

const DESKTOP = CHECKED_LOCKS.find((l) => l.folder === 'desktop')!;

/** The locks no check here reads, each with why. A new package-lock.json joins this list or `CHECKED_LOCKS`. */
const UNCHECKED_LOCKS: Readonly<Record<string, string>> = {
    'site/package-lock.json': 'the help site: docs-site.yml, contents: read, not a required check, and nothing of it reaches the product',
    'release/package-lock.json': 'the release tooling: release.yml on main alone, and nothing of it reaches the product',
};

const INTEGRITY = `sha512-${'A'.repeat(86)}==`;
type Entry = Record<string, unknown>;
const is = (version: string): Entry => ({ version, resolved: `https://registry.npmjs.org/is-number/-/is-number-${version}.tgz`, integrity: INTEGRITY, license: 'MIT' });
const manifest = { name: 'inkquisitor-desktop', version: '0.0.0', private: true, dependencies: { 'is-number': '7.0.0' } };
const lockOf = (entries: Record<string, Entry>, root: Entry = { name: manifest.name, version: '0.0.0', dependencies: manifest.dependencies }) => ({
    name: manifest.name,
    version: '0.0.0',
    lockfileVersion: 3,
    requires: true,
    packages: { '': root, ...entries },
});

let dir = '';
const write = (rel: string, value: unknown) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`);
};
/** The desktop package, its lock and the list of the lock's keys, as a change that brings them would commit them. */
const plantDesktop = (lock: ReturnType<typeof lockOf>, pkg: unknown = manifest, keys: string[] = Object.keys(lock.packages).sort()) => {
    write('desktop/package.json', pkg);
    write('desktop/package-lock.json', lock);
    write(DESKTOP.keysFile, keys);
};

beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-locks-'));
    for (const f of ['package.json', 'package-lock.json', LOCK_KEYS_FILE, 'packages/ui/package.json']) {
        fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
        fs.copyFileSync(path.join(REPO_ROOT, f), path.join(dir, f));
    }
    execFileSync('git', ['init', '-q'], { cwd: dir });
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

it('checks the root’s lock always and desktop/’s once it has one, each with its own tables', () => {
    expect(CHECKED_LOCKS.map((l) => [l.folder, l.required])).toEqual([['', true], ['desktop', false]]);
    expect(new Set(CHECKED_LOCKS.map((l) => l.keysFile)).size).toBe(CHECKED_LOCKS.length);
    expect(new Set(CHECKED_LOCKS.map((l) => l.bins)).size).toBe(CHECKED_LOCKS.length);
});

it('every package-lock.json git lists is checked, or excused with a reason, and no excuse is stale', () => {
    const locks = repoRelativeFiles().filter((f) => path.posix.basename(f) === 'package-lock.json');
    const checked = new Set(CHECKED_LOCKS.map((l) => path.posix.join(l.folder, 'package-lock.json')));
    expect(locks).toContain('package-lock.json');
    expect(locks.filter((f) => !checked.has(f) && !(f in UNCHECKED_LOCKS))).toEqual([]);
    expect(Object.keys(UNCHECKED_LOCKS).filter((f) => !locks.includes(f) || checked.has(f))).toEqual([]);
});

it('skips desktop/ while it holds neither file, and fails on either one alone', () => {
    expect(repositoryInstallProblems(dir)).toEqual([]);
    write('desktop/notes.md', 'no package yet');
    expect(repositoryInstallProblems(dir)).toEqual([]);
    write('desktop/package.json', manifest);
    expect(repositoryInstallProblems(dir)).toEqual(['desktop/package-lock.json: not found', `${DESKTOP.keysFile}: not found`]);
    fs.rmSync(path.join(dir, 'desktop/package.json'));
    write('desktop/package-lock.json', lockOf({ 'node_modules/is-number': is('7.0.0') }));
    write(DESKTOP.keysFile, []);
    expect(repositoryInstallProblems(dir)).toEqual(['desktop/package.json: not found']);
});

it('takes a desktop lock whose every package comes from the registry and is in its key list', () => {
    plantDesktop(lockOf({ 'node_modules/is-number': is('7.0.0') }));
    expect(repositoryInstallProblems(dir)).toEqual([]);
});

it('fails on each desktop entry that would run or fetch what nobody listed, named by its folder', () => {
    const good = is('7.0.0');
    const git = 'git+ssh://git@github.com/jonschlinkert/is-number.git#98e8ff1da1a89f93d1397a24d7413ed15421c139';
    const cases: ReadonlyArray<readonly [string, () => void, string]> = [
        ['fetched from Git', () => plantDesktop(lockOf({ 'node_modules/is-number': { ...good, resolved: git } })), `desktop/ node_modules/is-number: resolved ${JSON.stringify(git)}`],
        ['an install script', () => plantDesktop(lockOf({ 'node_modules/is-number': { ...good, hasInstallScript: true } })), 'desktop/ node_modules/is-number: hasInstallScript true (held: false)'],
        ['a command', () => plantDesktop(lockOf({ 'node_modules/is-number': { ...good, bin: { node: 'index.js' } } })), 'desktop/ node_modules/is-number: '],
        ['a package its key list does not name', () => plantDesktop(lockOf({ 'node_modules/is-number': good }), manifest, ['']), `desktop/ node_modules/is-number: a lock entry ${DESKTOP.keysFile} does not hold`],
        ['a lifecycle script of its own', () => plantDesktop(lockOf({ 'node_modules/is-number': good }), { ...manifest, scripts: { postinstall: 'node fetch.js' } }), 'desktop/ postinstall: "node fetch.js"'],
        ['a workspace outside the folder', () => plantDesktop(lockOf({ 'node_modules/is-number': good, 'node_modules/ui': { resolved: '../packages/ui', link: true } })), 'desktop/ node_modules/ui: resolved "../packages/ui"'],
    ];
    for (const [what, plant, line] of cases) {
        plant();
        const problems = repositoryInstallProblems(dir);
        expect([what, problems.filter((p) => p.startsWith(line)).length]).toEqual([what, 1]);
        // the root's own lock is judged by the root's tables alone
        expect([what, problems.filter((p) => !p.startsWith('desktop/'))]).toEqual([what, []]);
    }
});

it('the root never installs desktop/ too: no workspace pattern names it, no key of the root’s lock is under it', () => {
    const read = (f: string) => JSON.parse(fs.readFileSync(path.join(REPO_ROOT, f), 'utf8')) as { workspaces?: unknown; packages?: Record<string, unknown> };
    expect(lockFoldersNotApart(read('package.json'), read('package-lock.json'), ['desktop'])).toEqual([]);
    expect(lockFoldersNotApart({ workspaces: ['packages/*', 'desktop'] }, { packages: { '': {} } }, ['desktop'])).toEqual(['package.json: a workspace pattern names desktop/, which has a lock of its own']);
    expect(lockFoldersNotApart({ workspaces: ['*'] }, { packages: {} }, ['desktop'])).toHaveLength(1);
    expect(lockFoldersNotApart({ workspaces: ['packages/*'] }, { packages: { desktop: {}, 'desktop/node_modules/x': {} } }, ['desktop'])).toEqual([
        'package-lock.json: desktop: under desktop/, which has a lock of its own',
        'package-lock.json: desktop/node_modules/x: under desktop/, which has a lock of its own',
    ]);
    // …and the checkout's own check asks it
    const pkg = read('package.json');
    write('package.json', { ...pkg, workspaces: ['packages/*', 'desktop'] });
    expect(repositoryInstallProblems(dir)).toContain('package.json: a workspace pattern names desktop/, which has a lock of its own');
});
