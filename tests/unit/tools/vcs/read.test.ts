/**
 * WHAT THE READER SAYS OF A PROJECT (13.6), on real repositories, against lists made by hand.
 */
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { detectVersionControl } from '@/lib/tools/vcs/detect';
import { askLfsVersion, findGit, gitPlaces, openGit } from '@/lib/tools/vcs/git';
import { lfsNeedsUpdate, parseLfsVersion } from '@/lib/tools/vcs/lfs';
import { blobId, parsePointer, pointerText } from '@/lib/tools/vcs/objects';
import { readVersionControl, versionControlPresent, type GitState, type VersionControl } from '@/lib/tools/vcs/read';
import { gitTop, manifestOf, put, toRead, type GitTop } from '../../../helpers/git-project';

let t: GitTop;
beforeEach(() => {
    t = gitTop();
});
afterEach(() => t.remove());

const sha256 = (b: string | Buffer): string => createHash('sha256').update(b).digest('hex');
const state = (v: VersionControl): GitState => {
    if (v.git?.state !== 'READ') throw new Error(JSON.stringify(v));
    return v.git;
};
const read = async (root: string, over = {}): Promise<GitState> => state(await readVersionControl(await toRead(t, root, over)));
const states = (g: GitState): Record<string, string> => Object.fromEntries([...g.files].map(([p, s]) => [p, s.state]));
const BINARY = Buffer.from([0x89, 0x50, 0, 1, 2, 3]);
/** Commits the pointer of `content` in the place of `file`, as Git LFS would, and lays the file itself there. */
function commitLfs(root: string, file: string, content: Buffer, o: { object?: boolean } = {}): void {
    put(root, { [file]: pointerText(sha256(content), content.length) });
    t.git(root, 'add', '--', file);
    t.git(root, 'commit', '-q', '-m', 'lfs');
    put(root, { [file]: content });
    if (o.object === false) return;
    const oid = sha256(content);
    put(path.join(root, '.git', 'lfs', 'objects'), { [`${oid.slice(0, 2)}/${oid.slice(2, 4)}/${oid}`]: content });
}

it('names every file as it stands', async () => {
    const root = t.repository('Project', {
        '.gitignore': '*.log\nbuild/\n',
        'same.txt': 'same\n',
        'art/été.txt': 'accent\n',
        'changed.txt': 'before\n',
        'same size.txt': 'AAAA\n',
        'gone.txt': 'gone\n',
        'skipped.txt': 'skipped\n',
        'sparse.txt': 'sparse\n',
        'assumed.txt': 'assumed\n',
        'endings.txt': 'one\ntwo\n',
        'untold.txt': 'untold\n',
        'model.bin': BINARY,
    });
    commitLfs(root, 'hero.fbx', Buffer.concat([BINARY, Buffer.from('hero')]));
    commitLfs(root, 'tree.fbx', Buffer.concat([BINARY, Buffer.from('tree')]), { object: false });
    commitLfs(root, 'rock.fbx', Buffer.concat([BINARY, Buffer.from('rock')]));
    commitLfs(root, 'unfetched.fbx', BINARY, { object: false });
    put(root, {
        'changed.txt': 'after\n',
        'same size.txt': 'BBBB\n',
        'added.txt': 'added\n',
        'new.txt': 'new\n',
        'new folder/new.txt': 'new\n',
        'notes.log': 'ignored\n',
        'build/out.txt': 'ignored\n',
        'endings.txt': 'one\r\ntwo\r\n',
        'rock.fbx': Buffer.concat([BINARY, Buffer.from('ROCK')]),
        'unfetched.fbx': pointerText(sha256(BINARY), BINARY.length),
        'skipped.txt': 'changed all the same\n',
        'assumed.txt': 'changed too\n',
    });
    t.git(root, 'add', 'added.txt');
    t.git(root, 'rm', '-q', '--cached', 'untold.txt');
    t.git(root, 'update-index', '--skip-worktree', 'skipped.txt', 'sparse.txt');
    t.git(root, 'update-index', '--assume-unchanged', 'assumed.txt');
    rmSync(path.join(root, 'gone.txt'));
    rmSync(path.join(root, 'sparse.txt'));
    t.repository('Project/plugin', { 'plugin.txt': 'its own\n' });

    const g = await read(root);
    expect(states(g)).toEqual({
        '.gitignore': 'CLEAN',
        'added.txt': 'ADDED',
        'art/été.txt': 'CLEAN',
        'assumed.txt': 'CHANGED',
        'build/out.txt': 'IGNORED',
        'changed.txt': 'CHANGED',
        'endings.txt': 'LINE_ENDINGS',
        'gone.txt': 'DELETED',
        'hero.fbx': 'CLEAN',
        'model.bin': 'CLEAN',
        'new folder/new.txt': 'UNTRACKED',
        'new.txt': 'UNTRACKED',
        'notes.log': 'IGNORED',
        'plugin/plugin.txt': 'NESTED',
        'rock.fbx': 'CHANGED',
        'same size.txt': 'CHANGED',
        'same.txt': 'CLEAN',
        'skipped.txt': 'CHANGED',
        'sparse.txt': 'NOT_HERE',
        'tree.fbx': 'CLEAN',
        'unfetched.fbx': 'CLEAN',
        'untold.txt': 'CHANGED',
    });
    const commit = t.git(root, 'rev-parse', 'HEAD').trim();
    expect(g).toMatchObject({ branch: 'main', commit, unfinished: [], nested: ['plugin'], passedOver: ['assumed.txt', 'skipped.txt', 'sparse.txt'], partial: false, otherFilters: false, hooksInSettings: false });
    expect(g.lfs).toMatchObject({ used: true, binariesOutside: ['model.bin'], pointersOnly: ['unfetched.fbx'], notAsked: 0 });

    // Where the same bytes are kept: the blob, the object, and nothing where nothing can be promised.
    const kept = (p: string) => g.files.get(p)!.kept;
    expect(kept('same.txt')).toEqual({ in: 'GIT', blob: t.git(root, 'rev-parse', 'HEAD:same.txt').trim(), commit });
    expect(kept('hero.fbx')).toMatchObject({ in: 'LFS', size: 10, object: expect.stringContaining(sha256(Buffer.concat([BINARY, Buffer.from('hero')]))) });
    expect(existsSync((kept('hero.fbx') as { object: string }).object)).toBe(true);
    for (const p of ['tree.fbx', 'endings.txt', 'changed.txt', 'skipped.txt', 'untold.txt', 'new.txt', 'notes.log', 'plugin/plugin.txt', 'added.txt']) expect([p, kept(p)]).toEqual([p, null]);
    expect(readdirSync(t.scratch)).toEqual([]);
});

it('gives back the committed bytes, and only when they are the ones that were asked for', async () => {
    const root = t.repository('Project', { 'a.txt': 'committed\n' });
    const o = await toRead(t, root);
    const opened = await openGit(o);
    if (!opened.ok) throw new Error(opened.why);
    const id = t.git(root, 'rev-parse', 'HEAD:a.txt').trim();
    expect(await opened.value.blob(id)).toEqual({ ok: true, value: Buffer.from('committed\n') });
    // Git can be told to give another object for one of ours. It is not told so here.
    const other = t.git(root, 'rev-parse', 'HEAD:').trim();
    put(root, { 'b.txt': 'something else\n' });
    const planted = t.git(root, 'hash-object', '-w', 'b.txt').trim();
    t.git(root, 'replace', id, planted);
    expect(t.git(root, 'cat-file', 'blob', id)).toBe('something else\n');
    expect(await opened.value.blob(id)).toEqual({ ok: true, value: Buffer.from('committed\n') });
    expect(await opened.value.blob(other)).toMatchObject({ ok: false });
    expect(await opened.value.blob('0'.repeat(40))).toEqual({ ok: false, why: 'NOT_ON_THIS_COMPUTER' });
    await expect(opened.value.blob('HEAD:a.txt')).rejects.toThrow('not an object id');
    await expect(opened.value.pin('../heads/main', '0'.repeat(40))).rejects.toThrow('not a checkpoint id');
    await opened.value.close();
});

it('a pin holds a commit and lets it go, and moves nothing else', async () => {
    const root = t.repository('Project', { 'a.txt': 'a\n' });
    const refs = () => t.git(root, 'for-each-ref', '--format=%(refname) %(objectname)');
    const before = refs();
    const opened = await openGit(await toRead(t, root));
    if (!opened.ok) throw new Error(opened.why);
    const git = opened.value;
    const commit = t.git(root, 'rev-parse', 'HEAD').trim();
    expect(await git.pin('checkpoint0001', commit)).toEqual({ ok: true, value: null });
    expect(refs()).toBe(`${before}refs/inkquisitor/pin/checkpoint0001 ${commit}\n`);
    expect(await git.pin('checkpoint0002', 'a'.repeat(40))).toEqual({ ok: false, why: 'NOT_ON_THIS_COMPUTER' });
    expect(await git.unpin('checkpoint0001')).toEqual({ ok: true, value: null });
    expect(await git.unpin('checkpoint0001')).toEqual({ ok: true, value: null });
    expect(refs()).toBe(before);
    await git.close();
});

it('reads a project that lies below the repository, in its own paths', async () => {
    const top = t.repository('studio', { 'readme.md': 'studio\n', 'game/a.txt': 'a\n', 'game/art/b.txt': 'b\n', 'other/c.txt': 'c\n' });
    put(top, { 'game/a.txt': 'A\n', 'game/new.txt': 'n\n', 'other/c.txt': 'C\n' });
    expect(states(await read(path.join(top, 'game')))).toEqual({ 'a.txt': 'CHANGED', 'art/b.txt': 'CLEAN', 'new.txt': 'UNTRACKED' });
});

it('nothing is kept in a partial clone: its objects may be on a server only', async () => {
    const root = t.repository('Project', { 'a.txt': 'a\n' });
    expect((await read(root)).files.get('a.txt')!.kept).toMatchObject({ in: 'GIT' });
    t.git(root, 'config', 'remote.origin.promisor', 'true');
    const g = await read(root);
    expect([g.partial, g.files.get('a.txt')]).toEqual([true, { state: 'CLEAN', kept: null }]);
});

it('a repository with no commit, with no branch, and in the middle of a merge', async () => {
    const empty = path.join(t.top, 'empty');
    mkdirSync(empty);
    t.git(empty, 'init', '-q');
    put(empty, { 'a.txt': 'a\n' });
    expect(await read(empty)).toMatchObject({ branch: 'main', commit: null });
    expect(states(await read(empty))).toEqual({ 'a.txt': 'UNTRACKED' });

    const root = t.repository('Project', { 'a.txt': 'a\n' });
    t.git(root, 'checkout', '-q', '-b', 'side/long name'.replace(' ', '-'));
    put(root, { 'a.txt': 'side\n' });
    t.git(root, 'commit', '-q', '-a', '-m', 'side');
    expect((await read(root)).branch).toBe('side/long-name');
    t.git(root, 'checkout', '-q', '--detach', 'main');
    expect((await read(root)).branch).toBeNull();
    put(root, { 'a.txt': 'here\n' });
    t.git(root, 'commit', '-q', '-a', '-m', 'here');
    expect(() => t.git(root, 'merge', '-q', 'side/long-name')).toThrow();
    const g = await read(root);
    expect([g.unfinished, states(g)]).toEqual([['MERGE'], { 'a.txt': 'CHANGED' }]);
    t.git(root, 'merge', '--abort');
    expect(() => t.git(root, 'rebase', '-q', 'side/long-name')).toThrow();
    expect((await read(root)).unfinished).toEqual(['REBASE']);
});

it('reads a second working folder and a repository with SHA-256 names', async () => {
    const root = t.repository('Project', { 'a.txt': 'a\n' });
    const second = path.join(t.top, 'second');
    t.git(root, 'worktree', 'add', '-q', '-b', 'second', second);
    commitLfs(root, 'x.fbx', BINARY);
    t.git(second, 'merge', '-q', 'main');
    put(second, { 'x.fbx': BINARY });
    const g = await read(second);
    expect([g.branch, states(g)]).toEqual(['second', { 'a.txt': 'CLEAN', 'x.fbx': 'CLEAN' }]);
    // The objects are the first folder's.
    expect(g.files.get('x.fbx')!.kept).toMatchObject({ in: 'LFS' });

    const long = t.repository('long names', { 'a.txt': 'a\n', 'b.txt': 'b\n' }, '--object-format=sha256');
    put(long, { 'b.txt': 'B\n' });
    const l = await read(long);
    expect([l.commit!.length, states(l)]).toEqual([64, { 'a.txt': 'CLEAN', 'b.txt': 'CHANGED' }]);
});

(process.platform === 'win32' ? it.skip : it)('a file that may be run, and a link', async () => {
    const root = t.repository('Project', { 'run.sh': 'run\n', 'still.sh': 'run\n' });
    symlinkSync('run.sh', path.join(root, 'link'));
    symlinkSync('run.sh', path.join(root, 'moved'));
    t.git(root, 'add', '-A');
    t.git(root, 'commit', '-q', '-m', 'links');
    chmodSync(path.join(root, 'run.sh'), 0o755);
    rmSync(path.join(root, 'moved'));
    symlinkSync('still.sh', path.join(root, 'moved'));
    expect(states(await read(root))).toEqual({ link: 'CLEAN', moved: 'CHANGED', 'run.sh': 'CHANGED', 'still.sh': 'CLEAN' });
    // Where Git was told that there are no links, it lays a file with the link's text there. `git status` says the same.
    t.git(root, 'config', 'core.symlinks', 'false');
    for (const l of ['link', 'moved']) rmSync(path.join(root, l));
    put(root, { link: 'run.sh', moved: 'still.sh' });
    expect(states(await read(root))).toMatchObject({ link: 'CLEAN', moved: 'CHANGED' });
    expect(t.git(root, 'status', '--porcelain')).toBe(' M moved\n M run.sh\n');
});

it('a disk that takes two spellings for one name does the same here', async () => {
    const root = t.repository('Project', { 'Art/Hero.txt': 'hero\n' });
    renameSync(path.join(root, 'Art', 'Hero.txt'), path.join(root, 'Art', 'hero.txt'));
    expect(states(await read(root, { caseRule: 'BLIND' }))).toMatchObject({ 'Art/Hero.txt': 'CLEAN' });
});

it('what a tool makes again by itself has no standing, committed or not', async () => {
    const root = t.repository('Project', { 'Assets/a.txt': 'a\n', 'Library/cache.txt': 'c\n' });
    expect(states(await read(root, { tool: 'UNITY', manifest: new Map([...(await manifestOf(root))].filter(([p]) => !p.startsWith('Library'))) }))).toEqual({ 'Assets/a.txt': 'CLEAN' });
});

it('says why it could not read', async () => {
    const root = t.repository('Project', { 'a.txt': 'a\n' });
    const o = await toRead(t, root);
    const why = async (over: object) => (await readVersionControl({ ...o, ...over })).git;
    expect(await why({ program: path.join(t.top, 'no such git') })).toEqual({ state: 'FAILED', why: 'NO_GIT' });
    expect(await why({ signal: AbortSignal.abort() })).toEqual({ state: 'FAILED', why: 'STOPPED' });
    // A program the project brought is never started.
    put(root, { git: '#!/bin/sh\n' });
    chmodSync(path.join(root, 'git'), 0o755);
    expect(await why({ program: path.join(root, 'git') })).toEqual({ state: 'FAILED', why: 'NO_GIT' });
    // A repository about another folder, and one that is broken.
    const elsewhere = path.join(t.top, 'elsewhere');
    mkdirSync(elsewhere);
    t.git(root, 'config', 'core.worktree', elsewhere);
    expect(await why({})).toMatchObject({ state: 'FAILED', why: expect.stringMatching(/ELSEWHERE|UNREADABLE/) });
    writeFileSync(path.join(root, '.git', 'HEAD'), 'nothing\n');
    expect(await why({})).toEqual({ state: 'FAILED', why: 'UNREADABLE' });
});

(process.platform === 'linux' ? it : it.skip)('a folder another user owns is refused by Git, and we add no exception', async () => {
    const root = t.repository('Project', { 'a.txt': 'a\n' });
    // Git's own switch for its own tests of this rule.
    const other = path.join(t.top, 'other-owner');
    writeFileSync(other, `#!/bin/sh\nGIT_TEST_ASSUME_DIFFERENT_OWNER=1 exec '${findGit()}' "$@"\n`);
    chmodSync(other, 0o755);
    const settings = lstatSync(path.join(t.top, 'home', '.gitconfig')).mtimeMs;
    expect((await readVersionControl(await toRead(t, root, { program: other }))).git).toEqual({ state: 'FAILED', why: 'OTHER_OWNER' });
    expect(lstatSync(path.join(t.top, 'home', '.gitconfig')).mtimeMs).toBe(settings);
});

it('before the author says yes, Git is not started and only its presence is said', async () => {
    const root = t.repository('Project', { 'a.txt': 'a\n' });
    expect(await versionControlPresent(root)).toEqual({ kind: 'GIT', perforce: false, git: { state: 'NOT_TRUSTED' } });
});

describe('which system it is', () => {
    const folder = (name: string, files: Record<string, string>): string => {
        const at = path.join(t.top, name);
        mkdirSync(at);
        put(at, files);
        return at;
    };
    it.each<[string, Record<string, string>, string, boolean]>([
        ['nothing', { 'a.txt': '' }, 'NONE', false],
        ['Perforce, by its settings', { '.p4config': '' }, 'PERFORCE', true],
        ['Perforce, by its list of what is ignored', { '.p4ignore.txt': '' }, 'PERFORCE', true],
        ['Perforce, as Unity was told', { 'ProjectSettings/VersionControlSettings.asset': '%YAML 1.1\nVersionControlSettings:\n  m_Mode: Perforce\n' }, 'PERFORCE', true],
        ['Unity Version Control, by its folder', { '.plastic/plastic.wktree': '' }, 'OTHER', false],
        ['Unity Version Control, as Unity was told', { 'ProjectSettings/VersionControlSettings.asset': '  m_Mode: PlasticSCM\n' }, 'OTHER', false],
        ['Unity with files that can be seen', { 'ProjectSettings/VersionControlSettings.asset': '  m_Mode: Visible Meta Files\n' }, 'NONE', false],
        ['Lore', { '.lore/config.toml': '' }, 'OTHER', false],
        ['Diversion', { '.dvignore': '' }, 'OTHER', false],
        ['Subversion', { '.svn/entries': '' }, 'OTHER', false],
        ['Git beside Perforce', { '.git/HEAD': '', '.p4config': '' }, 'GIT', true],
    ])('%s', async (_what, files, kind, perforce) => {
        expect(await detectVersionControl(folder('Project', files))).toEqual({ kind, perforce });
    });
    it('is looked for in the folders above, and the nearest one counts', async () => {
        const top = folder('depot', { '.p4config': '', 'games/one/.git/HEAD': '', 'games/one/project/a.txt': '', 'games/two/a.txt': '' });
        expect(await detectVersionControl(path.join(top, 'games', 'two'))).toEqual({ kind: 'PERFORCE', perforce: true });
        expect((await detectVersionControl(path.join(top, 'games', 'one', 'project'))).kind).toBe('GIT');
    });
});

describe('Git LFS', () => {
    it.each([
        ['git-lfs/3.8.1 (GitHub; linux amd64; go 1.25.3)\n', '3.8.1', false],
        ['git-lfs/3.8.0 (GitHub; windows amd64)', '3.8.0', true],
        ['git-lfs/2.13.3', '2.13.3', true],
        ['git-lfs/3.10.0 (x)', '3.10.0', false],
        ['git-lfs/4.0.0\r\n', '4.0.0', false],
    ])('%j', (said, version, old) => {
        expect([parseLfsVersion(said), lfsNeedsUpdate(version)]).toEqual([version, old]);
    });
    it.each(['', 'git: lfs is not a git command', 'git version 2.43.0', 'x git-lfs/3.8.1'])('%j is no version', (said) => expect(parseLfsVersion(said)).toBeNull());

    it('is asked in an empty folder of ours, which goes again', async () => {
        const root = t.repository('Project');
        const said = await askLfsVersion(await toRead(t, root));
        expect(said === null || parseLfsVersion(said) !== null).toBe(true);
        expect(readdirSync(t.scratch)).toEqual([]);
    });
});

it('our ids are the ones Git gives, and a pointer is read back as it was made', () => {
    const root = t.repository('Project');
    for (const [name, content] of Object.entries({ empty: '', text: 'text\r\nwith both\n', bytes: BINARY, long: Buffer.alloc(300_000, 7) })) {
        put(root, { [name]: content });
        expect(blobId('sha1', Buffer.from(content))).toBe(t.git(root, 'hash-object', '--no-filters', name).trim());
    }
    const text = pointerText(sha256('x'), 1);
    expect(parsePointer(Buffer.from(text))).toEqual({ sha256: sha256('x'), size: 1 });
    expect(parsePointer(Buffer.from(text.replace('oid', 'ext-0-x sha256:0\noid')))).toEqual({ sha256: sha256('x'), size: 1 });
    for (const no of [Buffer.from(''), BINARY, Buffer.from(text.slice(8)), Buffer.from(text.replace('v1', 'v9')), Buffer.concat([Buffer.from(text), Buffer.alloc(2_000)])]) expect(parsePointer(no)).toBeNull();
});

it('the program is one of our own list of places, on each system', () => {
    expect(gitPlaces('darwin', {})).not.toContain('/usr/bin/git');
    expect(gitPlaces('win32', { ProgramFiles: 'D:\\Programs', LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' })).toEqual(['D:\\Programs\\Git\\cmd\\git.exe', 'C:\\Users\\a\\AppData\\Local\\Programs\\Git\\cmd\\git.exe']);
    expect(findGit([path.join(t.top, 'nothing'), t.top])).toBeNull();
});
