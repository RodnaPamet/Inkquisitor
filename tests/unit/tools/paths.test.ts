/** Files inside a project (Phase 13.1): where a path may lead, and what a write keeps. */
import { chmod, link, lstat, mkdir, mkdtemp, open, readdir, readFile, realpath, rename, rm, stat, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { sha256Of } from '@/lib/tools/command';
import { PROJECT_PATH_MAX_CHARS, projectPathProblem } from '@/lib/tools/path-text';
import { caseRuleOf, liesInside, readListedFile, readProjectFile, resolveProjectPath, SOURCE_FILE_MAX_BYTES, sourceFileRule, stillInside, writeProjectFile, type CaseRule } from '@/lib/tools/paths';

let top: string;
let root: string;
let outside: string;
beforeEach(async () => {
    top = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ink-paths-')));
    [root, outside] = [path.join(top, 'Project'), path.join(top, 'outside')];
    await mkdir(path.join(root, 'Art'), { recursive: true });
    await mkdir(outside);
    await writeFile(path.join(root, 'Art/gate.txt'), 'gate');
    await writeFile(path.join(outside, 'secret.txt'), 'secret');
});
afterEach(() => rm(top, { recursive: true, force: true }));

const RULES: CaseRule[] = ['BLIND', 'AWARE'];
const refusal = (code: string, detail?: string) => ({ ok: false, error: { code, ...(detail ? { detail } : {}) } });
const rule = sourceFileRule(['.txt']);

describe.each(RULES)('on a disk whose names are compared %s', (caseRule) => {
    it.each([
        ['../outside/secret.txt', 'DOT_PART'],
        ['Art/../../outside/secret.txt', 'DOT_PART'],
        ['Art/./gate.txt', 'DOT_PART'],
        ['/etc/passwd', 'ABSOLUTE'],
        ['//server/share/x.txt', 'ABSOLUTE'],
        ['C:/Windows/x.txt', 'ABSOLUTE'],
        ['c:x.txt', 'ABSOLUTE'],
        ['\\\\server\\share\\x.txt', 'BACKSLASH'],
        ['..\\outside\\secret.txt', 'BACKSLASH'],
        ['\\\\?\\C:\\x.txt', 'BACKSLASH'],
        ['Art//gate.txt', 'EMPTY_PART'],
        ['Art/', 'EMPTY_PART'],
        ['', 'EMPTY'],
        ['Art/gate.txt:stream', 'FORBIDDEN_CHARACTER'],
        ['Art/gate?.txt', 'FORBIDDEN_CHARACTER'],
        ['nul', 'DEVICE_NAME'],
        ['Art/CON.txt', 'DEVICE_NAME'],
        ['Art/com1.tar.gz', 'DEVICE_NAME'],
        ['lpt\u00b9.txt', 'DEVICE_NAME'],
        ['aux .txt', 'DEVICE_NAME'],
        ['Art/gate.txt.', 'ENDS_IN_DOT_OR_SPACE'],
        ['Art/gate.txt ', 'ENDS_IN_DOT_OR_SPACE'],
        ['Art./gate.txt', 'ENDS_IN_DOT_OR_SPACE'],
        ['.../x.txt', 'ENDS_IN_DOT_OR_SPACE'],
        ['Art/ga\0te.txt', 'CONTROL_CHARACTER'],
        ['a/'.repeat(PROJECT_PATH_MAX_CHARS / 2) + 'x', 'TOO_LONG'],
    ])('%j is refused', async (relative, why) => {
        expect(await resolveProjectPath(root, relative, { caseRule })).toMatchObject(refusal('PATH_REFUSED', why));
        expect(await writeProjectFile(root, relative, Buffer.from('x'), { rule, expected: null, caseRule })).toMatchObject(refusal('PATH_REFUSED', why));
    });

    it('a link that leaves the project is refused, a folder or a file, near or far, and one to nothing', async () => {
        await symlink(outside, path.join(root, 'Away'), 'junction');
        await symlink(path.join(outside, 'secret.txt'), path.join(root, 'Art/secret.txt'));
        await symlink(path.join(root, 'Away'), path.join(root, 'Twice'), 'junction');
        await symlink(path.join(top, 'nowhere'), path.join(root, 'Nothing'));
        await symlink('Loop', path.join(root, 'Loop'));
        for (const p of ['Away', 'Away/secret.txt', 'Away/new.txt', 'Art/secret.txt', 'Twice/secret.txt']) expect([p, await resolveProjectPath(root, p, { caseRule })]).toMatchObject([p, refusal('PATH_REFUSED', 'LEAVES_PROJECT')]);
        for (const p of ['Nothing', 'Nothing/x.txt', 'Loop']) expect([p, await resolveProjectPath(root, p, { caseRule })]).toMatchObject([p, refusal('PATH_REFUSED', 'LINK_TO_NOTHING')]);
        expect(await readProjectFile(root, 'Art/secret.txt', { maxBytes: 100, caseRule })).toMatchObject(refusal('PATH_REFUSED'));
    });

    it('a link that stays inside may be read and not written through', async () => {
        await symlink(path.join(root, 'Art'), path.join(root, 'Same'), 'junction');
        expect(await resolveProjectPath(root, 'Same/gate.txt', { caseRule })).toMatchObject({ ok: true, value: { absolute: path.join(root, 'Art/gate.txt'), kind: 'FILE', throughLink: true } });
        expect(await readProjectFile(root, 'Same/gate.txt', { maxBytes: 100, caseRule })).toMatchObject({ ok: true, value: { sha256: sha256Of('gate') } });
        expect(await writeProjectFile(root, 'Same/gate.txt', Buffer.from('x'), { rule, expected: sha256Of('gate'), caseRule })).toMatchObject(refusal('PATH_REFUSED', 'LINK'));
        expect(await writeProjectFile(root, 'Same/new.txt', Buffer.from('x'), { rule, expected: null, caseRule })).toMatchObject(refusal('PATH_REFUSED', 'LINK'));
    });

    it('a place inside is found, there or not yet, and the project folder itself may be a link', async () => {
        await symlink(root, path.join(top, 'by-link'), 'junction');
        for (const r of [root, path.join(top, 'by-link')]) {
            expect(await resolveProjectPath(r, 'Art/gate.txt', { caseRule })).toMatchObject({ ok: true, value: { root, absolute: path.join(root, 'Art/gate.txt'), kind: 'FILE', throughLink: false } });
            expect(await resolveProjectPath(r, 'Art', { caseRule })).toMatchObject({ ok: true, value: { kind: 'FOLDER' } });
            expect(await resolveProjectPath(r, 'New/Deep/x.txt', { caseRule })).toMatchObject({ ok: true, value: { absolute: path.join(root, 'New/Deep/x.txt'), kind: 'MISSING' } });
        }
        expect(await resolveProjectPath(root, 'Art/gate.txt/x', { caseRule })).toMatchObject(refusal('PATH_REFUSED', 'NOT_A_FOLDER'));
        for (const r of [path.join(top, 'none'), path.join(root, 'Art/gate.txt'), 'relative']) expect(await resolveProjectPath(r, 'x.txt', { caseRule })).toMatchObject(refusal('PATH_REFUSED', 'ROOT'));
    });
});

it('names are compared as the disk compares them: another case of the project folder is inside it on a blind disk alone', async () => {
    expect(liesInside('/a/Project', '/a/project/x', 'BLIND', '/')).toBe(true);
    expect(liesInside('/a/Project', '/a/project/x', 'AWARE', '/')).toBe(false);
    expect(liesInside('C:\\Users\\Me\\Game', 'c:\\users\\me\\game\\x', 'BLIND', '\\')).toBe(true);
    for (const r of RULES) {
        expect(liesInside('/a/Project', '/a/Project', r, '/')).toBe(true);
        expect(liesInside('/a/Project', '/a/Project-2/x', r, '/')).toBe(false); // the start of a name is not a folder
        expect(liesInside('/', '/etc', r, '/')).toBe(true);
    }
    const rules = await caseRuleOf(root);
    const other = await lstat(path.join(top, 'pROJECT')).catch(() => null);
    expect(rules).toBe(other ? 'BLIND' : 'AWARE');
    if (other) return; // this disk cannot hold the two folders the rest needs
    await mkdir(path.join(top, 'project'));
    await writeFile(path.join(top, 'project/x.txt'), 'another project');
    await symlink(path.join(top, 'project'), path.join(root, 'Sibling'), 'junction');
    expect(await resolveProjectPath(root, 'Sibling/x.txt', { caseRule: 'AWARE' })).toMatchObject(refusal('PATH_REFUSED', 'LEAVES_PROJECT'));
    expect(await resolveProjectPath(root, 'Sibling/x.txt')).toMatchObject(refusal('PATH_REFUSED', 'LEAVES_PROJECT')); // the disk is asked
});

it('good names of other languages and shapes are fine', () => {
    for (const p of ['Art/Врата.txt', 'Art/門.txt', '.inkquisitor/project.json', 'a b/c.txt', 'console/x.txt', 'com10.txt', 'nulls.txt', 'Art/..gate.txt', 'x']) expect([p, projectPathProblem(p)]).toEqual([p, null]);
    expect(projectPathProblem(7)).toBe('NOT_TEXT');
});

it('an open file whose folder was swapped for a link is no longer inside', async () => {
    const handle = await open(path.join(root, 'Art/gate.txt'));
    try {
        expect(await stillInside(handle, root, 'Art/gate.txt')).toBeNull();
        await rename(path.join(root, 'Art'), path.join(root, 'Old'));
        await mkdir(path.join(root, 'Art'));
        await writeFile(path.join(root, 'Art/gate.txt'), 'gate');
        expect(await stillInside(handle, root, 'Art/gate.txt')).toMatchObject({ code: 'PATH_REFUSED', detail: 'SWAPPED' });
        await rm(path.join(root, 'Art'), { recursive: true });
        await symlink(outside, path.join(root, 'Art'), 'junction');
        expect(await stillInside(handle, root, 'Art/gate.txt')).toMatchObject({ code: 'PATH_REFUSED', detail: 'LEAVES_PROJECT' });
    } finally {
        await handle.close();
    }
});

it('a file that a walk listed is opened once: a link or a folder in its place since is refused, not followed', async () => {
    const top = await realpath(await mkdtemp(path.join(os.tmpdir(), 'inkq-listed-')));
    try {
        const listed = path.join(top, 'listed.txt');
        await writeFile(listed, 'ours');
        await writeFile(path.join(top, 'secret.txt'), 'not ours');
        expect(readListedFile(listed).toString('utf8')).toBe('ours');
        await rm(listed);
        await symlink(path.join(top, 'secret.txt'), listed);
        expect(() => readListedFile(listed)).toThrow(/ELOOP/);
        await rm(listed);
        await mkdir(listed);
        expect(() => readListedFile(listed)).toThrow();
    } finally {
        await rm(top, { recursive: true, force: true });
    }
});

describe('a write', () => {
    const write = (p: string, text: string | Uint8Array, expected: string | null, over: Partial<Parameters<typeof writeProjectFile>[3]> = {}) => writeProjectFile(root, p, typeof text === 'string' ? Buffer.from(text) : text, { rule, expected: expected === null ? null : sha256Of(expected), ...over });
    const leftovers = async () => (await readdir(top, { recursive: true })).filter((n) => n.includes('ink-tmp'));
    afterEach(async () => expect(await leftovers()).toEqual([]));

    it('makes a new file and its folders, replaces one it was told of, and says when nothing changed', async () => {
        expect(await write('New/Deep/a.txt', 'one', null)).toEqual({ ok: true, value: { sha256: sha256Of('one'), changed: true } });
        expect(await write('New/Deep/a.txt', 'two', 'one')).toEqual({ ok: true, value: { sha256: sha256Of('two'), changed: true } });
        const before = await stat(path.join(root, 'New/Deep/a.txt'), { bigint: true });
        expect(await write('New/Deep/a.txt', 'two', 'two')).toEqual({ ok: true, value: { sha256: sha256Of('two'), changed: false } });
        expect((await stat(path.join(root, 'New/Deep/a.txt'), { bigint: true })).ino).toBe(before.ino);
        expect(await readFile(path.join(root, 'New/Deep/a.txt'), 'utf8')).toBe('two');
    });

    it('leaves a file alone that is not what the caller saw: another, one that came, one that went', async () => {
        for (const [p, expected] of [['Art/gate.txt', 'other'], ['Art/gate.txt', null], ['Art/none.txt', 'gone']] as const) expect(await write(p, 'mine', expected)).toEqual({ ...refusal('STATE_CHANGED'), error: { code: 'STATE_CHANGED', detail: 'FILE', retry: 'AFTER_FIX' }, mayHaveChanged: false });
        expect(await readFile(path.join(root, 'Art/gate.txt'), 'utf8')).toBe('gate');
    });

    it('looks once more right before the change: the file, its name, and the folder it is in', async () => {
        expect(await write('Art/gate.txt', 'mine', 'gate', { beforeRename: () => writeFile(path.join(root, 'Art/gate.txt'), 'theirs') })).toMatchObject({ ok: false, mayHaveChanged: false, error: { code: 'STATE_CHANGED' } });
        expect(await readFile(path.join(root, 'Art/gate.txt'), 'utf8')).toBe('theirs');
        expect(await write('Art/new.txt', 'mine', null, { beforeRename: () => writeFile(path.join(root, 'Art/new.txt'), 'theirs') })).toMatchObject({ ok: false, error: { code: 'STATE_CHANGED' } });
        expect(await readFile(path.join(root, 'Art/new.txt'), 'utf8')).toBe('theirs');
        const swap = async () => {
            await rename(path.join(root, 'Art'), path.join(root, 'Old'));
            await symlink(outside, path.join(root, 'Art'), 'junction');
        };
        expect(await write('Art/late.txt', 'mine', null, { beforeRename: swap })).toMatchObject({ ok: false, mayHaveChanged: false, error: { code: 'PATH_REFUSED' } });
        expect(await readdir(outside)).toEqual(['secret.txt']);
        await rm(path.join(root, 'Art'));
        await rename(path.join(root, 'Old'), path.join(root, 'Art'));
        // another folder under the same name, no link: the file we began is not in it
        const other = async () => {
            await rename(path.join(root, 'Art'), path.join(root, 'Old'));
            await mkdir(path.join(root, 'Art'));
        };
        expect(await write('Art/late.txt', 'mine', null, { beforeRename: other })).toMatchObject({ ok: false, mayHaveChanged: false, error: { code: 'PATH_REFUSED', detail: 'SWAPPED' } });
        expect(await readdir(path.join(root, 'Art'))).toEqual([]);
        await rm(path.join(root, 'Old'), { recursive: true }); // the file we began is in the folder that was moved away, where we no longer look
    });

    it('one that is refused after it began leaves no folder it made, and keeps one that is in use', async () => {
        const stop = () => Promise.reject(new Error('stopped'));
        expect(await write('New/Deep/a.txt', 'mine', null, { beforeRename: stop })).toMatchObject({ ok: false, mayHaveChanged: false, error: { code: 'TOOL_ERROR' } });
        expect(await readdir(root)).toEqual(['Art']);
        const theirs = async () => {
            await writeFile(path.join(root, 'New/b.txt'), 'theirs');
            return stop();
        };
        expect(await write('New/Deep/a.txt', 'mine', null, { beforeRename: theirs })).toMatchObject({ ok: false, mayHaveChanged: false });
        expect((await readdir(root, { recursive: true })).sort()).toEqual(['Art', 'Art/gate.txt', 'New', 'New/b.txt'].map((p) => path.normalize(p)));
        expect(await write('Art/a.txt', 'mine', null, { beforeRename: stop })).toMatchObject({ ok: false });
        expect(await readdir(path.join(root, 'Art'))).toEqual(['gate.txt']);
    });

    it('takes only the endings of its command, a bounded size and clean text', async () => {
        expect(await write('Art/run.cs', 'x', null)).toMatchObject(refusal('PATH_REFUSED', 'ENDING'));
        expect(await write('Art/run', 'x', null)).toMatchObject(refusal('PATH_REFUSED', 'ENDING'));
        expect(await write('Art/a.txt', 'x', null, { rule: sourceFileRule([]) })).toMatchObject(refusal('PATH_REFUSED', 'ENDING'));
        expect(await write('Art/A.TXT', 'x', null)).toMatchObject({ ok: true });
        expect(SOURCE_FILE_MAX_BYTES).toBe(262_144);
        expect(await write('Art/big.txt', 'x'.repeat(SOURCE_FILE_MAX_BYTES), null)).toMatchObject({ ok: true });
        expect(await write('Art/bigger.txt', 'x'.repeat(SOURCE_FILE_MAX_BYTES + 1), null)).toMatchObject(refusal('TOO_LARGE'));
        for (const bad of [Buffer.from('a\0b'), Buffer.from('a\x1b[2J'), Buffer.from([0xff, 0xfe])]) expect(await write('Art/bad.txt', bad, null)).toMatchObject(refusal('INVALID_ARGS', 'NOT_CLEAN_TEXT'));
        expect(await write('Art/ok.txt', 'a\tb\r\nc\n', null)).toMatchObject({ ok: true });
        // a document of ours, or an asset, has its own bound and may be no text
        expect(await write('Art/x.bin', Buffer.from([0, 255]), null, { rule: { extensions: ['.bin'], maxBytes: 2, text: false } })).toMatchObject({ ok: true });
    });

    it('is refused on a folder, and leaves a file outside alone that shares its bytes', async () => {
        await mkdir(path.join(root, 'folder.txt'));
        expect(await write('folder.txt', 'x', null)).toMatchObject(refusal('PATH_REFUSED', 'NOT_A_FILE'));
        await link(path.join(outside, 'secret.txt'), path.join(root, 'Art/shared.txt'));
        expect(await write('Art/shared.txt', 'mine', 'secret')).toMatchObject({ ok: true });
        expect(await readFile(path.join(outside, 'secret.txt'), 'utf8')).toBe('secret');
    });

    it("keeps the rights of the file it replaces", async () => {
        if (process.platform === 'win32') return;
        await chmod(path.join(root, 'Art/gate.txt'), 0o600);
        expect(await write('Art/gate.txt', 'mine', 'gate')).toMatchObject({ ok: true });
        expect((await stat(path.join(root, 'Art/gate.txt'))).mode & 0o777).toBe(0o600);
    });
});

it('a read is bounded, and of a file', async () => {
    expect(await readProjectFile(root, 'Art/gate.txt', { maxBytes: 4 })).toMatchObject({ ok: true, value: { bytes: Buffer.from('gate') } });
    expect(await readProjectFile(root, 'Art/gate.txt', { maxBytes: 3 })).toMatchObject(refusal('TOO_LARGE'));
    expect(await readProjectFile(root, 'Art', { maxBytes: 3 })).toMatchObject(refusal('INVALID_ARGS', 'NO_SUCH_FILE'));
    expect(await readProjectFile(root, 'Art/none.txt', { maxBytes: 3 })).toMatchObject(refusal('INVALID_ARGS', 'NO_SUCH_FILE'));
});
