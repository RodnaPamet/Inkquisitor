/**
 * THE TRIAL (13.6): a repository whose own settings, attributes and hooks name programs, each of which leaves a marker,
 * and every question we ask of Git put to it. It is the first test of the version-control reader, and runs on whatever
 * Git the machine has, so a new version of Git that runs one of them says so here.
 *
 * The traps are proven to be live first: the ordinary commands do run them. `diff-files` is among those, which is why it
 * is not on our list.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import path from 'node:path';
import { askLfsVersion, ASKS, openGit, PIN_REFS, type Git } from '@/lib/tools/vcs/git';
import { readVersionControl } from '@/lib/tools/vcs/read';
import { ageIndex, gitTop, indexState, put, toRead, type GitTop } from '../../../helpers/git-project';

let t: GitTop;
let repo: string;
const CHECKPOINT = 'checkpoint0001';

/** Everything a repository can name a program with that an ordinary command runs. */
function plantAll(at: string): void {
    const set = (key: string, name: string): void => void t.git(at, 'config', key, t.planted(name));
    set('filter.cl.clean', 'clean');
    set('filter.cl.smudge', 'smudge');
    set('filter.pr.process', 'process');
    set('filter.a=b.clean', 'clean-a=b');
    set('filter.lfs.process', 'process-lfs');
    set('filter.lfs.clean', 'clean-lfs');
    set('core.fsmonitor', 'fsmonitor');
    set('diff.cl.textconv', 'textconv');
    set('diff.cl.command', 'diff-command');
    set('diff.external', 'diff-external');
    set('core.sshCommand', 'ssh');
    set('core.pager', 'pager');
    set('credential.helper', 'credential');
    set('alias.lfs', '!alias-lfs');
    set('core.alternateRefsCommand', 'alternate-refs');
    set('core.askPass', 'ask-pass');
    set('core.editor', 'editor');
    set('core.gitProxy', 'git-proxy');
    set('gpg.program', 'gpg');
    set('merge.cl.driver', 'merge-driver');
    set('uploadpack.packObjectsHook', 'pack-objects');
}
const ATTRIBUTES = '*.cl filter=cl diff=cl\n*.pr filter=pr\n*.eq filter=a=b\n*.big filter=lfs diff=lfs merge=lfs -text\n';
const FILES = { 'one.cl': 'one\n', 'two.pr': 'two\n', 'three.eq': 'three\n', 'four.big': 'four\n', 'plain.txt': 'plain\n' };

beforeAll(() => {
    t = gitTop();
    const inner = t.repository('inner', { 'inner.cl': 'inner\n' });
    repo = t.repository('Project with a space', FILES);
    t.git(repo, 'submodule', '--quiet', 'add', inner, 'sub');
    t.git(repo, 'commit', '-q', '-m', 'a repository inside');
    plantAll(repo);
    plantAll(path.join(repo, 'sub'));
    for (const at of [repo, path.join(repo, 'sub')]) writeFileSync(path.join(at, '.gitattributes'), ATTRIBUTES);
    for (const hook of ['reference-transaction', 'post-index-change', 'post-checkout', 'pre-commit', 'fsmonitor-watchman']) t.plantHook(repo, hook);
    put(repo, { 'one.cl': 'ONE\n', 'new.cl': 'new\n' });
    put(repo, { 'sub/inner.cl': 'INNER\n' });
});
afterAll(() => t.remove());
beforeEach(() => {
    ageIndex(path.join(repo, '.git'));
    t.clearMarks();
});

describe('the traps are live', () => {
    it.each<[string, string[], string]>([
        ['status', ['status', '--porcelain'], 'fsmonitor'],
        ['a plain hash of a file', ['hash-object', 'one.cl'], 'clean'],
        ['a filter with `=` in its name', ['hash-object', 'three.eq'], 'clean-a=b'],
        ['ls-files -m, with the watcher off', ['-c', 'core.fsmonitor=false', 'ls-files', '-m'], 'clean'],
        // Why it is not on our list: with watcher and hooks off, a file whose time says nothing goes through its filter.
        ['diff-files, with the watcher off', ['-c', 'core.fsmonitor=false', 'diff-files', '-z'], 'clean'],
        ['ls-files, with the watcher on', ['ls-files', '-s'], 'fsmonitor'],
        ['a ref, with the hooks on', ['update-ref', 'refs/planted/one', 'HEAD'], 'hook-reference-transaction'],
    ])('%s runs one', (_what, args, mark) => {
        try {
            t.git(repo, ...args);
        } catch {
            // A planted filter may break the command. It ran.
        }
        expect(t.marks()).toContain(mark);
    });
});

describe('what we ask', () => {
    let git: Git;
    beforeAll(async () => {
        const opened = await openGit({ root: repo, scratch: t.scratch, signal: new AbortController().signal, environment: t.environment });
        if (!opened.ok) throw new Error(opened.why);
        git = opened.value;
    });
    afterAll(() => git.close());

    const commit = (): string => t.git(repo, '-c', 'core.fsmonitor=false', 'rev-parse', 'HEAD').trim();
    const blob = (): string => t.git(repo, '-c', 'core.fsmonitor=false', 'rev-parse', 'HEAD:one.cl').trim();

    it.each<[keyof typeof ASKS | 'pointer', (g: Git) => Promise<{ ok: boolean }>]>([
        ['settings', (g) => g.settings()],
        ['place', (g) => g.place()],
        ['commit', (g) => g.commit()],
        ['branch', (g) => g.branch()],
        ['index', (g) => g.index()],
        ['others', (g) => g.others()],
        ['tree', (g) => g.tree(commit())],
        ['blob', (g) => g.blob(blob())],
        ['pointer', (g) => g.pointer(blob())],
        ['pin', (g) => g.pin(CHECKPOINT, commit())],
        ['pinned', (g) => g.pinned(CHECKPOINT)],
        ['unpin', (g) => g.unpin(CHECKPOINT)],
    ])('%s runs nothing', async (_what, asked) => {
        expect((await asked(git)).ok).toBe(true);
        expect(t.marks()).toEqual([]);
    });

    it('is the whole list: a question that is added has to be put to the trial', () => {
        expect(Object.keys(ASKS).sort()).toEqual(['blob', 'branch', 'commit', 'index', 'others', 'pin', 'pinned', 'place', 'settings', 'tree', 'unpin']);
    });

    it('the LFS version runs nothing, and an alias of the author is not taken for it', async () => {
        const home = path.join(t.top, 'home', '.gitconfig');
        const before = readFileSync(home);
        appendFileSync(home, `[alias]\n\tlfs = "!${t.planted('alias-home').split('"').join('\\"')}"\n`);
        try {
            const said = await askLfsVersion({ root: repo, scratch: t.scratch, signal: new AbortController().signal, environment: t.environment });
            expect(said === null || said.startsWith('git-lfs/')).toBe(true);
            expect(t.marks()).toEqual([]);
        } finally {
            writeFileSync(home, before);
        }
    });
});

it('a full read leaves no marker, and the index as it was', async () => {
    const before = [readFileSync(path.join(repo, '.git', 'index')), indexState(path.join(repo, '.git'))];
    const o = await toRead(t, repo);
    const read = await readVersionControl(o);
    expect(read.git).toMatchObject({ state: 'READ', branch: 'main', otherFilters: true });
    expect(t.marks()).toEqual([]);
    expect([readFileSync(path.join(repo, '.git', 'index')), indexState(path.join(repo, '.git'))]).toEqual(before);
});

it('a hook that the settings name gets no chance: such a repository gets no pin', async () => {
    const at = t.repository('hooks in settings', { 'a.txt': 'a\n' });
    t.git(at, 'config', 'hook.watch.command', t.planted('hook-in-settings'));
    t.git(at, 'config', 'hook.watch.event', 'reference-transaction');
    const opened = await openGit({ root: at, scratch: t.scratch, signal: new AbortController().signal, environment: t.environment });
    if (!opened.ok) throw new Error(opened.why);
    const commit = await opened.value.commit();
    expect(await opened.value.pin(CHECKPOINT, commit.ok ? commit.value! : '')).toEqual({ ok: false, why: 'HOOKS_IN_SETTINGS' });
    expect(await opened.value.pinned(CHECKPOINT)).toEqual({ ok: true, value: null });
    await opened.value.close();
    expect(t.marks()).toEqual([]);
    expect(t.git(at, 'for-each-ref', PIN_REFS)).toBe('');
});

describe('a partial clone', () => {
    it('starts no program and opens no connection', async () => {
        const source = t.repository('source', { 'a.txt': 'a\n', 'art/b.txt': 'b\n' });
        put(source, { 'a.txt': 'A\n' });
        t.git(source, 'commit', '-q', '-a', '-m', 'second');
        let connections = 0;
        const server = createServer((s) => {
            connections++;
            s.destroy();
        });
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        try {
            for (const filter of ['blob:none', 'tree:0']) {
                const at = path.join(t.top, `partial ${filter.replace(':', ' ')}`);
                t.git(t.top, 'clone', '-q', '--no-checkout', `--filter=${filter}`, `file://${source.split('\\').join('/')}`, at);
                t.git(at, 'config', 'remote.origin.uploadpack', t.planted('uploadpack'));
                t.git(at, 'config', 'remote.origin.url', `git://127.0.0.1:${(server.address() as AddressInfo).port}/source`);
                const o = await toRead(t, at);
                const read = await readVersionControl(o);
                expect(read.git).toMatchObject(filter === 'blob:none' ? { state: 'READ', partial: true } : { state: 'FAILED', why: 'NOT_ON_THIS_COMPUTER' });
                const opened = await openGit(o);
                if (!opened.ok) throw new Error(opened.why);
                const id = t.git(source, 'rev-parse', 'HEAD:a.txt').trim();
                expect(await opened.value.blob(id)).toEqual({ ok: false, why: 'NOT_ON_THIS_COMPUTER' });
                await opened.value.close();
                expect([connections, t.marks()]).toEqual([0, []]);
                // The trap is live: the ordinary command asks the server.
                await expect(t.gitLater(at, 'cat-file', 'blob', id)).rejects.toThrow();
                expect(connections).toBeGreaterThan(0);
                connections = 0;
            }
        } finally {
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
    });
});
