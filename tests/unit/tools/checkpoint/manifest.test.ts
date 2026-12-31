/** What a project holds, written down (Phase 13.3), and what is left out. */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { chmod, open, rename, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { sha256Of } from '@/lib/tools/command';
import type { Tool } from '@/lib/tools/contract';
import { isLeftOut, treatmentOf } from '@/lib/tools/checkpoint/caches';
import { isStoredPath, realDisk } from '@/lib/tools/checkpoint/files';
import { COPY_TRIES, JUST_CHANGED_MS } from '@/lib/tools/checkpoint/limits';
import { changedPaths, manifestLines, measureProject, parseManifest, takeManifest, type Manifest } from '@/lib/tools/checkpoint/manifest';
import { makeBench, type Bench } from '../../../helpers/checkpoints';

let b: Bench;
beforeEach(async () => {
    b = await makeBench();
});
afterEach(() => b.clean());

/** Long after every file was written, so that only the disk's own signs decide. */
const later = { ...realDisk, now: () => new Date(Date.now() + 10 * JUST_CHANGED_MS) };
const manifest = async (o: { tool?: Tool; previous?: Manifest; disk?: typeof realDisk } = {}) => {
    const m = await takeManifest({ root: b.root, tool: o.tool ?? 'BLENDER', caseRule: 'AWARE', disk: o.disk ?? later, previous: o.previous });
    if (!m.ok) throw new Error(`${m.why} ${m.files.join()}`);
    return m.value;
};
const names = async (tool: Tool) => [...(await manifest({ tool })).manifest.keys()];

it('each tool leaves out its own caches at the top of the project, and nothing else', async () => {
    await b.set({ 'Library/a': '', 'Temp/a': '', 'Logs/a': '', 'obj/a': '', 'Assets/Library/a': '', 'Intermediate/a': '', 'DerivedDataCache/a': '', 'Saved/log.txt': '', 'Saved/Config/x.ini': '', 'Saved/Autosaves/a': '', 'Plugins/P/Intermediate/a': '' });
    const files = async (tool: Tool) => (await names(tool)).filter((n) => /\/(a|x\.ini|log\.txt)$/.test(n));
    expect(await files('UNITY')).toEqual(['Assets/Library/a', 'DerivedDataCache/a', 'Intermediate/a', 'Plugins/P/Intermediate/a', 'Saved/Autosaves/a', 'Saved/Config/x.ini', 'Saved/log.txt']);
    expect(await files('UNREAL')).toEqual(['Assets/Library/a', 'Library/a', 'Logs/a', 'Plugins/P/Intermediate/a', 'Saved/Config/x.ini', 'Temp/a', 'obj/a']);
    expect(await files('BLENDER')).toHaveLength(11);
    expect((await names('UNREAL')).filter((n) => n.startsWith('Saved'))).toEqual(['Saved/Config', 'Saved/Config/x.ini']);
});

it('a file or a link with the name of a cache is the author\'s, and a cache in another case counts where the disk says so', async () => {
    await b.set({ Library: 'a file', Temp: { link: 'elsewhere' }, 'library/x': '' });
    expect(await names('UNITY')).toEqual(['Library', 'Temp', 'library', 'library/x']);
    expect([treatmentOf('UNITY', 'library', true, 'BLIND'), treatmentOf('UNITY', 'library', true, 'AWARE')]).toEqual(['SKIP', 'READ']);
    expect([isLeftOut('UNREAL', 'Saved/x.txt', 'AWARE'), isLeftOut('UNREAL', 'Saved/Config/x.ini', 'AWARE'), isLeftOut('UNREAL', 'Saved/Config/deep/x.ini', 'AWARE'), isLeftOut('UNITY', 'Assets/.git/x', 'AWARE')]).toEqual([true, false, false, true]);
});

it('version control\'s own folder is not read at any depth, nor the file a worktree has, nor our own notes; files beside them are', async () => {
    await b.set({ '.git/config': '', 'sub/.git': 'gitdir: elsewhere', 'sub/x.txt': '', '.gitignore': '', '.svn/entries': '', '.lore/objects/a': '', '.diversion/db': '', '.inkquisitor/local/p.json': '', '.inkquisitor/project.json': '' });
    const { manifest: m } = await manifest();
    const noted = ['.diversion', '.git', '.lore', '.svn', 'sub/.git']; // that they are there, for a batch that removes one; not a file in them
    expect([...m.keys()].filter((n) => !noted.includes(n))).toEqual(['.gitignore', '.inkquisitor/project.json', 'sub', 'sub/x.txt']);
    expect(noted.map((n) => m.get(n))).toEqual(noted.map((n) => ({ kind: 'OTHER', path: n })));
    expect(await measureProject({ root: b.root, tool: 'BLENDER', caseRule: 'AWARE', disk: later })).toEqual({ ok: true, value: { files: 3, bytes: 0 } });
});

it('a hash is used again only when the disk says the file was not touched: a time set back hides nothing', async () => {
    await b.set({ 'a.txt': 'aaaa', 'b.txt': 'bbbb', 'c.txt': 'cccc' });
    for (const f of ['a.txt', 'b.txt', 'c.txt']) await utimes(path.join(b.root, f), 1_700_000_000, 1_700_000_000); // whole seconds, so that a time set back is the same to the last digit
    const first = await manifest();
    expect(first.hashed).toBe(3);
    expect((await manifest({ previous: first.manifest })).hashed).toBe(0);
    const at = path.join(b.root, 'a.txt');
    const file = await open(at, 'r+');
    const { atime, mtime } = await file.stat();
    await file.write('AAAA', 0); // the same size
    await file.utimes(atime, mtime);
    await file.close();
    // another file of the same size and time under the same name
    const other = path.join(b.root, 'c2.txt');
    await writeFile(other, 'CCCC');
    const c = await stat(path.join(b.root, 'c.txt'));
    await utimes(other, c.atime, c.mtime);
    await rename(other, path.join(b.root, 'c.txt'));
    const second = await manifest({ previous: first.manifest });
    expect([second.hashed, changedPaths(first.manifest, second.manifest)]).toEqual([2, ['a.txt', 'c.txt']]);
});

it('a file that had only just changed is hashed again the next time', async () => {
    await b.set({ 'a.txt': 'a' });
    const first = await manifest({ disk: realDisk });
    expect((await manifest({ previous: first.manifest })).hashed).toBe(1);
});

it('bits alone are a change; times are not', async () => {
    await b.set({ 'a.txt': 'a', 'b.txt': 'b' });
    const first = await manifest();
    await utimes(path.join(b.root, 'b.txt'), 1, 1);
    await chmod(path.join(b.root, 'a.txt'), 0o755);
    expect(changedPaths(first.manifest, (await manifest({ previous: first.manifest })).manifest)).toEqual(['a.txt']);
});

it('is the same when it is read again, and one that was cut or altered is nothing', async () => {
    await b.set({ 'a\n"b".txt': 'x', link: { link: '../out' }, 'd/e': '' });
    const { manifest: m } = await manifest();
    const text = [...manifestLines(m)].join('');
    expect([...parseManifest(Buffer.from(text))!]).toEqual([...m]);
    expect(parseManifest(Buffer.from(text.slice(0, -1)))).toBeNull();
    expect(parseManifest(Buffer.from(text.replace('d/e', '../e')))).toBeNull();
    expect(parseManifest(Buffer.from(text + text))).toBeNull();
    expect(['a/../b', '/a', 'a//b', '', '.', 'a\0b'].filter(isStoredPath)).toEqual([]);
});

it('a name that is no text stops it and is named, and a pipe is noted and never opened', async () => {
    await b.set({ 'ok.txt': '' });
    execFileSync('mkfifo', [path.join(b.root, 'pipe')]);
    expect((await manifest()).manifest.get('pipe')).toEqual({ kind: 'OTHER', path: 'pipe' });
    if (process.platform === 'darwin') return; // its disk takes no such name
    const file = await open(Buffer.concat([Buffer.from(`${b.root}/bad-`), Buffer.from([0xff])]), 'w');
    await file.close();
    expect(await takeManifest({ root: b.root, tool: 'BLENDER', caseRule: 'AWARE', disk: later })).toMatchObject({ ok: false, why: 'NAME_NOT_TEXT', files: ['bad-\ufffd'] });
});

it('a file that moves under the reader is read again, and named when it never lies still', async () => {
    const at = path.join(b.root, 'busy.txt');
    // the clock is asked between the look and the reading
    const moving = (times: number) => {
        let n = 0;
        return { ...later, now: () => (n++ < times && writeFileSync(at, `version ${n}`), later.now()) };
    };
    await b.set({ 'busy.txt': 'version 0' });
    expect((await manifest({ disk: moving(COPY_TRIES - 1) })).manifest.get('busy.txt')).toMatchObject({ sha256: sha256Of(`version ${COPY_TRIES - 1}`) });
    expect(await takeManifest({ root: b.root, tool: 'BLENDER', caseRule: 'AWARE', disk: moving(COPY_TRIES) })).toMatchObject({ ok: false, why: 'MOVING', files: ['busy.txt'] });
});
