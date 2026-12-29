/** Our own corner of the author's project (Phase 13.2, D77), on a real disk: what is written, what is left alone, and where a write never goes. */
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { BIBLE_FOLDER, findProjectFolder, keepProjectFolder, PROJECT_FILE, PROJECT_FOLDER, writeBible, type FolderFound } from '@/lib/tools/project-folder';
import { pathsOverlap } from '@/lib/tools/root-path';

const BOOK = 'book-0001';
let top: string;
let root: string;
beforeEach(async () => {
    top = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ink-folder-')));
    root = path.join(top, 'Tower');
    await mkdir(root);
});
afterEach(() => rm(top, { recursive: true, force: true }));

const link = (over: object = {}) => ({ rootPath: root, projectFileId: null, bookId: BOOK, keepApart: [], ...over });
async function found(over: object = {}): Promise<Extract<FolderFound, { state: 'LINKED' }>> {
    const f = await findProjectFolder(link(over));
    if (f.state !== 'LINKED') throw new Error(f.state);
    return f;
}
const text = (file: string) => readFile(path.join(root, file), 'utf8');
const files = (o: Record<string, string>) => new Map(Object.entries(o));

describe('whose folder it is', () => {
    it.each([
        ['another member', { formatVersion: 1, projectFileId: 'p'.repeat(32), bookId: BOOK, note: 'mine' }],
        ['a later version', { formatVersion: 2, projectFileId: 'p'.repeat(32), bookId: BOOK }],
        ['a path for an id', { formatVersion: 1, projectFileId: '../../etc/passwd', bookId: BOOK }],
        ['no JSON', '{{'],
    ])('a project.json with %s is not taken at its word', async (_what, content) => {
        await mkdir(path.join(root, PROJECT_FOLDER));
        await writeFile(path.join(root, PROJECT_FILE), typeof content === 'string' ? content : JSON.stringify(content));
        expect((await found()).projectFileId).toMatch(/^[0-9a-f]{32}$/);
        expect(await findProjectFolder(link({ projectFileId: 'p'.repeat(32) }))).toEqual({ state: 'MOVED' });
    });

    it('a folder this game knew before keeps its id; a whole disk and one that holds a folder to be left alone are nobody’s', async () => {
        const first = await found();
        await keepProjectFolder(first, { bookId: BOOK, filesAllowed: false });
        expect((await found()).projectFileId).toBe(first.projectFileId);
        expect((await found({ bookId: 'book-0002' })).projectFileId).not.toBe(first.projectFileId);
        expect(await findProjectFolder(link({ rootPath: '/' }))).toEqual({ state: 'MOVED' });
        expect(await findProjectFolder(link({ keepApart: [top] }))).toEqual({ state: 'MOVED' });
        await symlink(root, path.join(top, 'alias'));
        expect(await findProjectFolder(link({ rootPath: path.join(top, 'alias'), keepApart: [root] }))).toEqual({ state: 'MOVED' });
        expect(await findProjectFolder(link({ keepApart: [path.join(top, 'gone')] }))).toMatchObject({ state: 'LINKED' });
    });
});

it('a .gitignore the author wrote stays as it is', async () => {
    await mkdir(path.join(root, PROJECT_FOLDER));
    await writeFile(path.join(root, PROJECT_FOLDER, '.gitignore'), '*\n');
    expect(await keepProjectFolder(await found(), { bookId: BOOK, filesAllowed: true })).toEqual({ ok: true, value: null });
    expect(await text(`${PROJECT_FOLDER}/.gitignore`)).toBe('*\n');
});

it('nothing is written through a link that stands where our folder, or one inside it, should be', async () => {
    const elsewhere = path.join(top, 'elsewhere');
    await mkdir(elsewhere);
    await symlink(elsewhere, path.join(root, PROJECT_FOLDER));
    expect((await keepProjectFolder(await found(), { bookId: BOOK, filesAllowed: true })).ok).toBe(false);
    await rm(path.join(root, PROJECT_FOLDER));
    const f = await found();
    await keepProjectFolder(f, { bookId: BOOK, filesAllowed: false });
    await symlink(elsewhere, path.join(root, BIBLE_FOLDER));
    expect((await writeBible(f, files({ 'book.md': 'x' }))).ok).toBe(false);
    expect(await readdir(elsewhere)).toEqual([]);
});

describe('the bible', () => {
    it('the same again writes nothing, and only what is ours and unchanged is taken away', async () => {
        const f = await found();
        expect(await writeBible(f, files({ 'book.md': 'one', 'character/mira.md': 'M', 'character/ost.md': 'O' }))).toEqual({ ok: true, value: { written: 3, unchanged: 0, removed: 0 } });
        expect(await writeBible(f, files({ 'book.md': 'one', 'character/mira.md': 'M', 'character/ost.md': 'O' }))).toEqual({ ok: true, value: { written: 0, unchanged: 3, removed: 0 } });
        await writeFile(path.join(root, BIBLE_FOLDER, 'character/mine.md'), 'never ours');
        // One gone by the author's own hand is no failure.
        await rm(path.join(root, BIBLE_FOLDER, 'character/ost.md'));
        expect((await writeBible(f, files({ 'book.md': 'two' }))).ok).toBe(true);
        expect((await readdir(path.join(root, BIBLE_FOLDER), { recursive: true })).sort()).toEqual(['book.md', 'character', 'character/mine.md']);
    });

    it('a list somebody wrote names nothing outside the bible', async () => {
        const f = await found();
        await writeBible(f, files({ 'book.md': 'one' }));
        await writeFile(path.join(root, 'scene.txt'), 'the game');
        const hash = (await import('node:crypto')).createHash('sha256').update('the game').digest('hex');
        await writeFile(path.join(root, PROJECT_FOLDER, 'local/bible.json'), JSON.stringify({ formatVersion: 1, files: { 'scene.txt': hash, [`${BIBLE_FOLDER}/../../scene.txt`]: hash } }));
        await writeBible(f, files({ 'book.md': 'one' }));
        expect(await text('scene.txt')).toBe('the game');
    });

    it('called off in the middle, what was written is still known the next time', async () => {
        const f = await found();
        const off = new AbortController();
        const some = files({ 'a.md': '1', 'b.md': '2' });
        const slow = { size: 2, *[Symbol.iterator]() { let n = 0; for (const e of some) { if (off.signal.aborted === false && n++ === 1 && listed) off.abort(); yield e; } listed = true; } } as unknown as Map<string, string>;
        let listed = false;
        await expect(writeBible(f, slow, off.signal)).rejects.toThrow();
        expect(await readdir(path.join(root, BIBLE_FOLDER))).toEqual(['a.md']);
        expect(await writeBible(f, files({ 'c.md': '3' }))).toEqual({ ok: true, value: { written: 1, unchanged: 0, removed: expect.any(Number) } });
        expect(await readdir(path.join(root, BIBLE_FOLDER))).toEqual(['c.md']);
    });
});

it.each([
    ['/a/b', '/a/b', true], ['/a/b', '/a/b/c', true], ['/a/b/c', '/a/b', true], ['/a/b', '/a/bc', false], ['/a/B', '/a/b', false],
    ['C:\\Games\\Tower', 'c:\\games', true], ['C:\\Games', 'D:\\Games', false], ['/caf\u00e9', '/cafe\u0301/x', true],
])('%s and %s overlap: %s', (a, b, expected) => {
    expect(pathsOverlap(a, b)).toBe(expected);
});
