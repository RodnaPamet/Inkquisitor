/** The copy before a batch (Phase 13.3): whole and checked, or no batch. */
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { sha256Of } from '@/lib/tools/command';
import { CHECKPOINT_SPARE_BYTES, COPY_TRIES } from '@/lib/tools/checkpoint/limits';
import { otherUndoSystems } from '@/lib/tools/checkpoint/others';
import { resumeRollbacks, rollBack } from '@/lib/tools/checkpoint/rollback';
import { declaredStillHeld, finishBatch, listCheckpoints, measureCheckpoint, takeCheckpoint } from '@/lib/tools/checkpoint/store';
import { batch, makeBench, paths, PLENTY, take, valueOf, type Bench } from '../../../helpers/checkpoints';

let b: Bench;
beforeEach(async () => {
    b = await makeBench();
});
afterEach(() => b.clean());

const blocked = (why: string, more: object = {}) => ({ ok: false, error: { code: 'CHECKPOINT_REQUIRED', why, ...more } });
const states = async () => valueOf(await listCheckpoints(b.project)).map((c) => [c.state, c.why]);
const insideOf = async (id: string) => (await readdir(path.join(b.project.storeFolder, id))).sort();

it('holds each different content once, under its hash, for nobody else to read, and says so only when it was checked', async () => {
    await b.set({ 'a.txt': 'same', 'sub/b.txt': 'same', 'c.txt': 'other' });
    const picture = await b.picture();
    const info = await take(b, ['a.txt']);
    expect(info).toMatchObject({ state: 'READY', files: 3, bytes: 9, declared: ['a.txt'], why: null });
    expect(info.verifiedAt).not.toBeNull();
    const copies = path.join(b.project.storeFolder, info.id, 'copies');
    const held = (await Promise.all((await readdir(copies)).map((two) => readdir(path.join(copies, two))))).flat().sort();
    expect(held).toEqual([sha256Of('same'), sha256Of('other')].sort());
    const one = await stat(path.join(copies, sha256Of('same').slice(0, 2), sha256Of('same')));
    expect([one.mode & 0o777, one.nlink, (await stat(copies)).mode & 0o777]).toEqual([0o600, 1, 0o700]);
    expect(await b.picture()).toEqual(picture);
});

it('asks the disk itself how much room there is', async () => {
    b.project.disk = undefined;
    const { freeBytes } = valueOf(await measureCheckpoint(b.project));
    expect(Number.isSafeInteger(freeBytes) && freeBytes > 0).toBe(true);
});

it('measures without a copy, and copies nothing more than the author said yes to', async () => {
    await b.set({ 'a.txt': 'x'.repeat(1_000) });
    expect(valueOf(await measureCheckpoint(b.project))).toEqual({ files: 1, bytes: 1_000, neededBytes: 1_000 + CHECKPOINT_SPARE_BYTES, freeBytes: PLENTY, fits: true });
    expect(await takeCheckpoint(b.project, { writes: [], confirmedBytes: 999 })).toMatchObject(blocked('SIZE_NOT_CONFIRMED', { space: { neededBytes: 1_000 + CHECKPOINT_SPARE_BYTES } }));
    expect(await takeCheckpoint(b.project, { writes: [], confirmedBytes: Number.NaN })).toMatchObject(blocked('SIZE_NOT_CONFIRMED'));
    expect(await states()).toEqual([]);
});

it('asks for the copy and one gigabyte more, and names both numbers', async () => {
    await b.set({ 'a.txt': 'abc' });
    for (const [freeBytes, fits] of [[CHECKPOINT_SPARE_BYTES + 2, false], [CHECKPOINT_SPARE_BYTES + 3, true]] as const) {
        b.project.disk = { freeBytes: async () => freeBytes };
        expect(await takeCheckpoint(b.project, { writes: [], confirmedBytes: PLENTY })).toMatchObject(fits ? { ok: true } : { ok: false, error: { code: 'CHECKPOINT_NO_SPACE', space: { disk: 'STORE', freeBytes, neededBytes: CHECKPOINT_SPARE_BYTES + 3 } } });
    }
});

it('a disk that fills during the copy blocks the batch, gives its room back, and leaves the project alone', async () => {
    await b.set(Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`f${i}.txt`, `text ${i}`])));
    const picture = await b.picture();
    let copied = 0;
    b.project.disk = {
        ...b.project.disk,
        copyFile: async (from, to) => {
            if (++copied > 7) {
                await writeFile(to, 'half'); // what a full disk leaves
                throw Object.assign(new Error('full'), { code: 'ENOSPC' });
            }
            await copyFile(from, to);
        },
    };
    const id = 'checkpoint-1';
    expect(await takeCheckpoint(b.project, { writes: [], confirmedBytes: PLENTY, id })).toMatchObject({ ok: false, error: { code: 'CHECKPOINT_NO_SPACE', why: 'NO_SPACE' } });
    expect([await states(), await insideOf(id), await b.picture()]).toEqual([[['INCOMPLETE', 'NO_SPACE']], ['checkpoint.json'], picture]);
    expect(await rollBack(b.project, id, { confirmedBytes: PLENTY })).toMatchObject({ ok: false, error: { why: 'NOT_READY' } });
    expect(await finishBatch(b.project, id)).toMatchObject(blocked('NOT_READY'));
});

it('a copy that came out wrong is never held: it is made again, and then the batch is blocked', async () => {
    await b.set({ 'a.txt': 'right' });
    let wrong = 1;
    b.project.disk = { ...b.project.disk, copyFile: async (from, to) => (wrong-- > 0 ? writeFile(to, 'wrong') : copyFile(from, to)) };
    expect(await take(b)).toMatchObject({ state: 'READY' });
    wrong = Infinity;
    expect(await takeCheckpoint(b.project, { writes: [], confirmedBytes: PLENTY })).toMatchObject({ ok: false, error: { code: 'CHECKPOINT_REQUIRED', files: ['a.txt'] } });
});

describe('a source that changes under the copy', () => {
    const changing = (times: number) => {
        let n = 0;
        b.project.disk = {
            ...b.project.disk,
            copyFile: async (from, to) => {
                await copyFile(from, to);
                if (from.endsWith('busy.txt') && ++n <= times) await writeFile(from, `version ${n}`);
            },
        };
        return () => n;
    };

    it('is copied again, and what is held is what it was at the end', async () => {
        await b.set({ 'busy.txt': 'version 0', 'calm.txt': 'calm' });
        const copies = changing(COPY_TRIES - 1);
        const { id } = await take(b);
        expect(copies()).toBe(COPY_TRIES);
        b.project.disk = { freeBytes: async () => PLENTY };
        await b.set({ 'busy.txt': 'the batch' });
        valueOf(await finishBatch(b.project, id));
        valueOf(await rollBack(b.project, id, { confirmedBytes: PLENTY }));
        expect(await b.picture()).toEqual({ 'busy.txt': `file 644 version ${COPY_TRIES - 1}`, 'calm.txt': 'file 644 calm' });
    });

    it('blocks the batch when it does not stop, and is named', async () => {
        await b.set({ 'busy.txt': 'version 0', 'calm.txt': 'calm' });
        const copies = changing(Infinity);
        expect(await takeCheckpoint(b.project, { writes: [], confirmedBytes: PLENTY })).toMatchObject(blocked('MOVING', { files: ['busy.txt'] }));
        expect([copies(), await states()]).toEqual([COPY_TRIES, [['INCOMPLETE', 'MOVING']]]);
    });

    it('a file that comes and one that goes meanwhile are seen too', async () => {
        await b.set({ 'a.txt': 'a', 'b.txt': 'b' });
        let once = true;
        b.project.disk = {
            ...b.project.disk,
            copyFile: async (from, to) => {
                if (once) {
                    once = false;
                    await b.set({ 'c.txt': 'c', 'b.txt': null, 'a.txt': 'a2' });
                }
                await copyFile(from, to);
            },
        };
        expect(await take(b)).toMatchObject({ files: 2, bytes: 3 });
    });
});

it('a stopped copy is INCOMPLETE, and so is one whose program died, after the next start', async () => {
    await b.set({ 'a.txt': 'a' });
    const stop = new AbortController();
    b.project.disk = { ...b.project.disk, copyFile: async (from, to) => (stop.abort(), copyFile(from, to)) };
    expect(await takeCheckpoint(b.project, { writes: [], confirmedBytes: PLENTY, signal: stop.signal })).toMatchObject(blocked('ABORTED'));
    b.project.disk = { freeBytes: async () => PLENTY };
    const { id } = await take(b);
    const note = path.join(b.project.storeFolder, id, 'checkpoint.json');
    const left = JSON.parse(await readFile(note, 'utf8')) as object;
    await writeFile(note, JSON.stringify({ ...left, state: 'WRITING', takenBy: 'an-earlier-run' }));
    valueOf(await resumeRollbacks(b.project));
    expect([(await states()).sort(), await insideOf(id)]).toEqual([
        [
            ['INCOMPLETE', 'ABORTED'],
            ['INCOMPLETE', 'CUT_OFF'],
        ],
        ['checkpoint.json'],
    ]);
});

it('a store in the project, or a project in the store, is refused before anything is made', async () => {
    await b.set({ 'a.txt': 'a' });
    const picture = await b.picture();
    await symlink(b.root, path.join(b.top, 'by-link'));
    for (const storeFolder of [path.join(b.root, 'Assets/copies'), b.root, path.join(b.top, 'by-link/copies'), b.top]) {
        expect([storeFolder, await takeCheckpoint({ ...b.project, storeFolder }, { writes: [], confirmedBytes: PLENTY })]).toMatchObject([storeFolder, blocked('STORE_IN_PROJECT')]);
    }
    expect(await b.picture()).toEqual(picture);
    expect(await takeCheckpoint({ ...b.project, projectRoot: path.join(b.top, 'none') }, { writes: [], confirmedBytes: PLENTY })).toMatchObject(blocked('PROJECT_MISSING'));
});

it('a write the store could not take back is refused: a cache, version control, our own notes, behind a link, out of the project', async () => {
    b.project.tool = 'UNITY';
    await b.set({ 'Assets/a.txt': 'a', Same: { link: 'Assets' } });
    const bad = ['Library/x.bin', '.git/config', 'Packages/inner/.git/hooks/post-commit', '.inkquisitor/local/x.json', 'Same/a.txt', 'Assets', '../outside.txt'];
    expect(await takeCheckpoint(b.project, { writes: paths(...bad, 'Assets/a.txt'), confirmedBytes: PLENTY })).toMatchObject(blocked('WRITE_REFUSED', { files: bad }));
    expect((await take(b, ['Assets/a.txt', 'Assets/b.png.meta'])).declared).toEqual(['Assets/a.txt', 'Assets/a.txt.meta', 'Assets/b.png.meta']);
});

it('an id is used once, and only names a folder of ours', async () => {
    await take(b, [], { id: 'checkpoint-1' });
    expect(await takeCheckpoint(b.project, { writes: [], confirmedBytes: PLENTY, id: 'checkpoint-1' })).toMatchObject(blocked('ID_TAKEN'));
    expect(await takeCheckpoint(b.project, { writes: [], confirmedBytes: PLENTY, id: '../../elsewhere' })).toMatchObject(blocked('ID_TAKEN'));
    await mkdir(path.join(b.project.storeFolder, 'a-strange-folder'));
    expect(await states()).toEqual([['READY', null]]);
    expect(await finishBatch({ ...b.project, projectKey: 'link-two' }, 'checkpoint-1')).toMatchObject(blocked('NO_SUCH_CHECKPOINT')); // another project's
});

it('two at once wait for each other', async () => {
    await b.set({ 'a.txt': 'a' });
    const both = await Promise.all([take(b, [], { id: 'checkpoint-1' }), take(b, [], { id: 'checkpoint-2' })]);
    expect(both.map((c) => c.state)).toEqual(['READY', 'READY']);
});

describe('after a batch', () => {
    it('an undeclared write is named and stops the run; the folders of a declared file are not one', async () => {
        await b.set({ 'a.txt': 'a', 'b.txt': 'b', 'gone.txt': 'g' });
        const { end } = await batch(b, ['New/deep/file.txt', 'a.txt'], () => b.set({ 'New/deep/file.txt': 'n', 'a.txt': 'a2' }));
        expect(end).toMatchObject({ stop: null, late: false });
        expect(end.changes.map((c) => c.path)).toEqual(['New', 'New/deep', 'New/deep/file.txt', 'a.txt']);
        const bad = await batch(b, ['a.txt'], () => b.set({ 'a.txt': 'a3', 'b.txt': 'b2', 'gone.txt': null, 'Other/x.txt': 'x' }));
        expect(bad.end).toEqual({
            stop: 'UNDECLARED_WRITE',
            late: false,
            lost: [],
            changes: [
                { path: 'Other', did: 'ADDED', declared: false },
                { path: 'Other/x.txt', did: 'ADDED', declared: false },
                { path: 'a.txt', did: 'CHANGED', declared: true },
                { path: 'b.txt', did: 'CHANGED', declared: false },
                { path: 'gone.txt', did: 'REMOVED', declared: false },
            ],
        });
        expect(await finishBatch(b.project, bad.id)).toMatchObject(blocked('BATCH_CLOSED')); // what it left is said once
        valueOf(await rollBack(b.project, bad.id, { confirmedBytes: PLENTY }));
        expect(await b.picture()).toMatchObject({ 'b.txt': 'file 644 b', 'gone.txt': 'file 644 g' });
    });

    it("Unity's own .meta files are part of a declared write, for a new folder too", async () => {
        b.project.tool = 'UNITY';
        await b.set({ 'Assets/x.txt': 'x' });
        const { end } = await batch(b, ['Assets/New/a.png'], () => b.set({ 'Assets/New/a.png': 'a', 'Assets/New/a.png.meta': 'm', 'Assets/New.meta': 'm' }));
        expect(end.stop).toBeNull();
        const other = await batch(b, ['Assets/New/a.png'], () => b.set({ 'Assets/x.txt.meta': 'm' }));
        expect(other.end.stop).toBe('UNDECLARED_WRITE');
    });
});

it('a file saved between the copy and the batch is found by the last question', async () => {
    await b.set({ 'a.txt': 'a', 'b.txt': 'b' });
    const { id } = await take(b, ['a.txt', 'new.txt']);
    expect(valueOf(await declaredStillHeld(b.project, id))).toEqual({ moved: [] });
    await b.set({ 'b.txt': 'not in the plan', 'a.txt': 'saved since', 'new.txt': 'there now' });
    expect(valueOf(await declaredStillHeld(b.project, id))).toEqual({ moved: ['a.txt', 'new.txt'] });
});

it("another program's own undo copies are named and left alone", async () => {
    await b.set({ 'Packages/manifest.json': JSON.stringify({ dependencies: { 'com.unity.ai.assistant': '2.11.0' } }), 'Intermediate/Sandboxes/mine/Manifest.json': '{}' });
    const picture = await b.picture();
    expect([await otherUndoSystems(b.root, 'UNITY'), await otherUndoSystems(b.root, 'UNREAL'), await otherUndoSystems(b.root, 'BLENDER')]).toEqual([['UNITY_ASSISTANT'], ['UNREAL_FILE_SANDBOX'], []]);
    await rm(path.join(b.root, 'Packages'), { recursive: true });
    await rm(path.join(b.root, 'Intermediate'), { recursive: true });
    expect([await otherUndoSystems(b.root, 'UNITY'), await otherUndoSystems(b.root, 'UNREAL')]).toEqual([[], []]);
    expect(Object.keys(picture)).toContain('Packages/manifest.json');
});

describe('in a real Git repository', () => {
    const git = (...args: string[]) =>
        execFileSync('git', ['-c', 'user.name=a', '-c', 'user.email=a@example.com', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], { cwd: b.root, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    const said = () => [git('status', '--porcelain=v2', '--branch', '--untracked-files=all', '--ignored'), git('stash', 'list'), git('for-each-ref'), git('diff'), git('diff', '--cached')];

    it('branch, index, stash, refs and status are the same before and after; converted line endings and ignored files come back with their own bytes', async () => {
        await b.set({ '.gitattributes': '*.cs text eol=crlf\n', '.gitignore': 'secret.cfg\nbuild/\n', 'Player.cs': 'one\r\ntwo\r\n', 'readme.txt': 'r', 'staged.txt': 's', 'work.txt': 'w' });
        git('init');
        git('add', '-A');
        git('commit', '-m', 'first');
        await b.set({ 'work.txt': 'stashed' });
        git('stash');
        await b.set({ 'staged.txt': 'staged now', 'secret.cfg': 'ignored, and the only copy', 'untracked.txt': 'u' });
        git('add', 'staged.txt');
        await b.set({ 'staged.txt': 'staged, and changed since', 'Player.cs': 'one\ntwo\r\n' }); // its blob would come back with other line endings
        await b.set({ 'nested/file.txt': 'n' });
        execFileSync('git', ['init', '-q', path.join(b.root, 'nested')]);
        const [before, picture] = [said(), await b.picture()];
        const index = await readFile(path.join(b.root, '.git/index'));

        const { id } = await batch(b, [], () => b.set({ 'Player.cs': 'by the batch', 'secret.cfg': 'overwritten', 'untracked.txt': null, 'nested/file.txt': 'n2', 'readme.txt': 'r2', 'made.txt': 'm' }));
        // whatever a clean-up does in there, no copy of ours lies in it
        await rm(path.join(b.root, '.git/objects'), { recursive: true });
        valueOf(await rollBack(b.project, id, { confirmedBytes: PLENTY }));
        const then = await b.picture();
        const files = (p: Record<string, string>) => Object.fromEntries(Object.entries(p).filter(([at]) => !/^(nested\/)?\.git(\/|$)/.test(at)));
        expect(files(then)).toEqual(files(picture));
        expect((await readFile(path.join(b.root, '.git/index'))).equals(index)).toBe(true);

        // the same again with the repository whole: git itself says so
        await rm(b.root, { recursive: true });
        await mkdir(b.root);
        await b.set({ 'a.txt': 'a', '.gitignore': 'ignored.txt\n' });
        git('init');
        git('add', '-A');
        git('commit', '-m', 'first');
        await b.set({ 'a.txt': 'edited', 'ignored.txt': 'i', 'new.txt': 'n' });
        git('stash', 'push', '-u');
        await b.set({ 'a.txt': 'edited again' });
        git('add', 'a.txt');
        const whole = said();
        const second = await batch(b, [], () => b.set({ 'a.txt': 'batch', 'ignored.txt': null, 'x/y.txt': 'y' }));
        valueOf(await rollBack(b.project, second.id, { confirmedBytes: PLENTY }));
        expect(said()).toEqual(whole);
        expect(before).toHaveLength(5);
    });
});
