/**
 * CHECKPOINTS OF A PROJECT IN GIT (Phase 13.3, step 5): real repositories, and what authors do to them. A clean file may
 * stay in Git under a mark of ours; the way back has to stand all the same after a commit was rewritten, after `git gc`
 * and `git lfs prune`, and once `.git` is gone. What cannot be had is named, never left out in silence.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { appendFile, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Project } from '@/lib/tools/checkpoint/store';
import { finishBatch, listCheckpoints, measureCheckpoint, takeCheckpoint } from '@/lib/tools/checkpoint/store';
import { keepingMine, leaveGit, previewRollback, resumeRollbacks, rollBack, wasCutOffHere } from '@/lib/tools/checkpoint/rollback';
import { pruneCheckpoints } from '@/lib/tools/checkpoint/retention';
import { CHECKPOINT_SPARE_BYTES } from '@/lib/tools/checkpoint/limits';
import { gitKeeper, sweepMarks } from '@/lib/tools/checkpoint/version-control';
import { PIN_REFS } from '@/lib/tools/vcs/git';
import { sha256Of } from '@/lib/tools/command';
import { makeBench, paths, PLENTY, take, valueOf, type Bench } from '../../../helpers/checkpoints';
import { gitTop, type GitTop } from '../../../helpers/git-project';

let t: GitTop;
let b: Bench;
let appData: string;
const FILES = { 'a.txt': 'a\n', 'Art/b.txt': 'b\n', 'Gone/c.txt': 'c\n', 'plan.txt': 'planned\n', 'still.txt': 'still\n', '.gitignore': 'ignored.txt\n' };

const keeper = (trusted = true) => gitKeeper({ appData, workspaceId: 'workspace1', projectLinkId: 'link-one', trusted, git: { environment: t.environment } });
const git = (...args: string[]) => t.git(b.root, ...args);
/** Another repository, where the project's folder was. */
const another = async (files: Record<string, string>) => {
    await mkdir(b.root);
    git('init', '-q');
    await b.set(files);
    git('add', '-A');
    git('commit', '-q', '-m', 'another');
};
const marks = () => git('for-each-ref', '--format=%(refname)', PIN_REFS).split('\n').filter(Boolean).map((r) => r.slice(PIN_REFS.length));
const written = () => readdirSync(path.join(appData, 'git-marks')).sort();
const picture = async () => Object.fromEntries(Object.entries(await b.picture()).filter(([at]) => at !== '.git' && !at.startsWith('.git/')));
/** Which contents lie in the store, by their text. */
const copied = async (id: string) => {
    const top = path.join(b.project.storeFolder, id, 'copies');
    const out: string[] = [];
    for (const two of await readdir(top)) for (const f of await readdir(path.join(top, two)).catch(() => [])) out.push(await readFile(path.join(top, two, f), 'utf8'));
    return out.sort();
};
const infoOf = async (id: string) => valueOf(await listCheckpoints(b.project)).find((i) => i.id === id)!;
/** Rewrites the last commit, and cleans away whatever nothing leads to any more. */
const forget = () => {
    git('add', '-A');
    git('commit', '-q', '--amend', '--allow-empty', '-m', 'rewritten');
    git('reflog', 'expire', '--expire=now', '--all');
    git('gc', '-q', '--prune=now');
};
/** Whether Git still has this very content. */
const inGit = (text: string): boolean => {
    const bytes = Buffer.from(text);
    try {
        git('cat-file', '-e', createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex'));
        return true;
    } catch {
        return false;
    }
};

beforeEach(async () => {
    t = gitTop();
    b = await makeBench();
    appData = path.join(b.top, 'app data');
    await mkdir(appData);
    b.project.versionControl = keeper();
    git('init', '-q');
    await b.set(FILES);
    git('add', '-A');
    git('commit', '-q', '-m', 'first');
});
afterEach(async () => {
    t.remove();
    await b.clean();
});

/** One change to every kind of file, of which only `plan.txt` was in the plan. */
const change = () => b.set({ 'a.txt': 'a2', 'Art/b.txt': 'b2', Gone: null, 'plan.txt': 'planned 2', 'New/d.txt': 'd' });

describe('what stays in Git', () => {
    it('a clean file nothing plans to write; every other is copied, and the repository is as it was but for the one mark', async () => {
        await b.set({ 'work.txt': 'not committed', 'ignored.txt': 'ignored' });
        git('stash', '-q', '--include-untracked');
        git('branch', 'other');
        await b.set({ 'a.txt': 'changed since', 'work.txt': 'mine', 'ignored.txt': 'ignored', 'staged.txt': 'staged' });
        git('add', 'staged.txt');
        const said = () => ({ status: git('status', '--porcelain=v2', '--branch'), stash: git('stash', 'list', '--format=%H'), refs: git('for-each-ref', `--exclude=${PIN_REFS}`), index: readFileSync(path.join(b.root, '.git/index')), head: git('rev-parse', 'HEAD') });
        const before = said();
        const info = await take(b, ['plan.txt']);
        expect(await copied(info.id)).toEqual(['changed since', 'ignored', 'mine', 'planned\n', 'staged']);
        expect(info).toMatchObject({ state: 'READY', files: 5, kept: { commit: before.head.trim(), sought: false } });
        expect([marks(), written()]).toEqual([[info.id], [`${info.id}.json`]]);
        expect(git('rev-parse', `${PIN_REFS}${info.id}`)).toBe(before.head);
        expect(said()).toEqual(before);
        expect(await readdir(path.join(appData, 'scratch'))).toEqual([]);
    });

    it('nothing, without the yes: no mark, no word to Git, and all of it copied', async () => {
        b.project.versionControl = keeper(false);
        const info = await take(b);
        expect([(await copied(info.id)).length, info.kept, marks(), existsSync(path.join(appData, 'scratch'))]).toEqual([6, null, [], false]);
    });

    it.each<[string, () => void | Promise<void>]>([
        ['the settings name a hook', () => void git('config', 'hook.watch.command', 'true')],
        ['its objects may lie in another repository', async () => {
            await rename(path.join(b.root, '.git'), path.join(b.top, 'other.git'));
            t.git(b.top, 'clone', '-q', '--shared', '--no-checkout', path.join(b.top, 'other.git'), 'clone');
            await rename(path.join(b.top, 'clone', '.git'), path.join(b.root, '.git'));
            git('reset', '-q');
        }],
        ['there is no commit yet', async () => {
            await rm(path.join(b.root, '.git'), { recursive: true });
            git('init', '-q');
            git('add', '-A');
        }],
        ['the note of the mark cannot be written', () => writeFile(path.join(appData, 'git-marks'), 'in the way')],
    ])('nothing, when %s: it is copied', async (_why, but) => {
        await but();
        const info = await take(b);
        expect([(await copied(info.id)).length, info.kept, marks()]).toEqual([6, null, []]);
        expect((await readdir(path.join(appData, 'git-marks')).catch(() => [])).length).toBe(0);
    });

    it('not a file whose line endings Git turned: it is copied, and comes back with its own bytes', async () => {
        await b.set({ 'dos.txt': 'one\r\ntwo\r\n', '.gitattributes': 'dos.txt text\n' });
        git('add', '-A');
        git('commit', '-q', '-m', 'dos');
        expect(git('status', '--porcelain')).toBe('');
        const info = await take(b);
        expect(await copied(info.id)).toEqual(['one\r\ntwo\r\n']);
        await b.set({ 'dos.txt': 'changed' });
        valueOf(await finishBatch(b.project, info.id));
        valueOf(await rollBack(b.project, info.id, { confirmedBytes: PLENTY }));
        expect(await readFile(path.join(b.root, 'dos.txt'), 'utf8')).toBe('one\r\ntwo\r\n');
    });

    it('a copy that is not made leaves no mark', async () => {
        b.project.disk = { ...b.project.disk, copyFile: async () => Promise.reject(Object.assign(new Error('full'), { code: 'ENOSPC' })) };
        expect(await takeCheckpoint(b.project, { writes: paths('plan.txt'), confirmedBytes: PLENTY })).toMatchObject({ ok: false, error: { code: 'CHECKPOINT_NO_SPACE' } });
        expect([marks(), written()]).toEqual([[], []]);
    });

    it('little room is enough for what has to be copied; when the mark is refused it is not, and there is no copy', async () => {
        const big = 'x'.repeat(100_000);
        await b.set({ 'big.txt': big });
        git('add', '-A');
        git('commit', '-q', '-m', 'big');
        b.project.disk = { ...b.project.disk, freeBytes: async () => CHECKPOINT_SPARE_BYTES + 1_000 };
        const size = valueOf(await measureCheckpoint(b.project));
        expect(size).toMatchObject({ fits: true, files: 7 });
        expect(size.bytes).toBeGreaterThan(100_000);
        expect((await take(b, ['plan.txt'])).bytes).toBe('planned\n'.length);
        expect(await takeCheckpoint(b.project, { writes: paths('big.txt'), confirmedBytes: PLENTY })).toMatchObject({ ok: false, error: { why: 'NO_SPACE' } });
        git('config', 'hook.watch.command', 'true');
        expect(valueOf(await measureCheckpoint(b.project)).fits).toBe(false);
        expect(await takeCheckpoint(b.project, { writes: [], confirmedBytes: PLENTY })).toMatchObject({ ok: false, error: { why: 'NO_SPACE' } });
    });
});

describe('the way back', () => {
    it('to a copy from before any of this, whose note says nothing of Git', async () => {
        b.project.versionControl = undefined;
        const before = await picture();
        const { id } = await take(b);
        const note = path.join(b.project.storeFolder, id, 'checkpoint.json');
        const { kept, ...old } = JSON.parse(await readFile(note, 'utf8')) as Record<string, unknown>;
        expect(kept).toBeNull();
        await writeFile(note, JSON.stringify(old));
        await b.set({ 'a.txt': 'a2' });
        b.project.versionControl = keeper();
        valueOf(await finishBatch(b.project, id));
        valueOf(await rollBack(b.project, id, { confirmedBytes: PLENTY }));
        expect(await picture()).toEqual(before);
    });

    it('stands without Git once the batch is over: the old bytes were brought in, and `.git` may go', async () => {
        const before = await picture();
        const info = await take(b, ['plan.txt']);
        expect(await copied(info.id)).toEqual(['planned\n']);
        await change();
        const after = await picture();
        const end = valueOf(await finishBatch(b.project, info.id));
        expect(end).toMatchObject({ stop: 'UNDECLARED_WRITE', lost: [] });
        expect(await copied(info.id)).toEqual(['a\n', 'b\n', 'c\n', 'planned\n']);
        await rm(path.join(b.root, '.git'), { recursive: true });
        const done = valueOf(await rollBack(b.project, info.id, { confirmedBytes: PLENTY }));
        expect(await picture()).toEqual(before);
        valueOf(await rollBack(b.project, done.undoId, { confirmedBytes: PLENTY }));
        expect(await picture()).toEqual(after);
    });

    it('stands after the commit was rewritten, its log emptied and Git told to throw away what nothing leads to', async () => {
        const before = await picture();
        const info = await take(b, ['plan.txt']);
        await change();
        // The host was cut off here: nobody has looked at the project since.
        forget();
        expect(git('log', '--format=%s').trim()).toBe('rewritten');
        const preview = valueOf(await previewRollback(b.project, info.id));
        expect([preview.lost, preview.leftKnown, preview.conflicts]).toEqual([[], false, ['Art/b.txt', 'Gone/c.txt', 'New/d.txt', 'a.txt', 'plan.txt']]);
        valueOf(await rollBack(b.project, info.id, { choices: Object.fromEntries(preview.conflicts.map((c) => [c, 'PUT_BACK' as const])), confirmedBytes: PLENTY }));
        expect(await picture()).toEqual(before);
    });

    it('and it is the mark that holds them: without it the same cleaning takes them', async () => {
        await take(b);
        await change();
        expect(inGit('b\n')).toBe(true);
        git('update-ref', '-d', `${PIN_REFS}${marks()[0]}`);
        forget();
        expect(inGit('b\n')).toBe(false);
    });

    it('stands after a rebase onto other work, with the old commits thrown away before anybody looked at the batch', async () => {
        const main = git('symbolic-ref', '--short', 'HEAD').trim();
        git('checkout', '-q', '--orphan', 'base');
        git('commit', '-q', '-m', 'another root', '--', 'still.txt');
        git('checkout', '-q', '-f', main);
        const before = await picture();
        const info = await take(b);
        await b.set({ 'a.txt': 'a2' });
        git('commit', '-q', '-am', 'mine');
        git('rebase', '-q', '--root', '--onto', 'base');
        forget();
        expect([git('merge-base', 'HEAD', 'base'), marks()]).toEqual([git('rev-parse', 'base'), [info.id]]);
        const preview = valueOf(await previewRollback(b.project, info.id));
        expect([preview.lost, preview.conflicts]).toEqual([[], ['a.txt']]);
        valueOf(await rollBack(b.project, info.id, { choices: { 'a.txt': 'PUT_BACK' }, confirmedBytes: PLENTY }));
        expect(await picture()).toEqual(before);
    });

    it('a file that cannot be had is named at once; it stays as it is and the others go back; once `.git` is there again all of it does', async () => {
        const before = await picture();
        const info = await take(b, ['plan.txt']);
        await change();
        await rename(path.join(b.root, '.git'), path.join(b.top, 'away'));
        const lost = ['Art/b.txt', 'Gone/c.txt', 'a.txt'];
        expect(valueOf(await finishBatch(b.project, info.id)).lost).toEqual(lost);
        const preview = valueOf(await previewRollback(b.project, info.id));
        expect([preview.lost, preview.items.filter((i) => i.does === 'PUT_BACK').map((i) => i.path)]).toEqual([['.git', ...lost], ['Gone', 'plan.txt']]);
        expect(preview.blocked).toEqual([]);
        expect(await rollBack(b.project, info.id, { choices: keepingMine(['.git']), confirmedBytes: PLENTY })).toMatchObject({ ok: false, error: { why: 'GONE_FROM_GIT', files: lost } });
        valueOf(await rollBack(b.project, info.id, { choices: keepingMine(preview.lost), confirmedBytes: PLENTY }));
        expect(await picture()).toMatchObject({ 'plan.txt': before['plan.txt'], 'a.txt': expect.stringContaining('a2'), 'Art/b.txt': expect.stringContaining('b2') });
        expect(Object.keys(await picture())).not.toContain('New/d.txt');
        await rename(path.join(b.top, 'away'), path.join(b.root, '.git'));
        expect(valueOf(await previewRollback(b.project, info.id)).lost).toEqual([]);
        valueOf(await rollBack(b.project, info.id, { confirmedBytes: PLENTY }));
        expect(await picture()).toEqual(before);
    });

    it('a list that was damaged loses what it named, and says so', async () => {
        const info = await take(b);
        await b.set({ 'a.txt': 'a2' });
        await appendFile(path.join(b.project.storeFolder, info.id, 'kept.json'), ' ');
        expect(valueOf(await finishBatch(b.project, info.id)).lost).toEqual(['a.txt']);
    });

    it('a batch that was cut off: the next start brings in what had changed, once', async () => {
        const info = await take(b);
        await b.set({ 'a.txt': 'a2' });
        const next = jest.requireActual<typeof import('@/lib/tools/checkpoint/rollback')>('@/lib/tools/checkpoint/rollback');
        valueOf(await next.resumeRollbacks(b.project)); // this same run: its batch may still be going on
        expect(await copied(info.id)).toEqual([]);
        let later!: typeof next;
        jest.isolateModules(() => {
            later = require('@/lib/tools/checkpoint/rollback') as typeof next; // eslint-disable-line @typescript-eslint/no-require-imports
        });
        valueOf(await later.resumeRollbacks(b.project));
        expect([await copied(info.id), (await infoOf(info.id)).kept?.sought]).toEqual([['a\n'], true]);
    });

    it('a rollback cut off under a link that was let go is of the folder it was begun in, and not of a fresh copy of the project in its place', async () => {
        const { id } = await take(b);
        await b.set({ 'a.txt': 'a2', 'Art/b.txt': 'b2', 'New/d.txt': 'd' });
        valueOf(await finishBatch(b.project, id));
        const load = () => {
            let fresh!: typeof import('@/lib/tools/checkpoint/rollback');
            jest.isolateModules(() => {
                fresh = require('@/lib/tools/checkpoint/rollback') as typeof fresh; // eslint-disable-line @typescript-eslint/no-require-imports
            });
            return fresh;
        };
        let began = false;
        const step = async (name: string) => {
            began ||= name === 'taken';
            if (began) await new Promise<void>(() => undefined);
        };
        const dying: Project = { ...b.project, disk: { ...b.project.disk, step } };
        void load().rollBack(dying, id, { confirmedBytes: PLENTY });
        while (!began) await new Promise((r) => setTimeout(r, 1));
        expect(await wasCutOffHere(b.project)).toBe(true);
        await rename(b.root, `${b.root} away`);
        expect(await wasCutOffHere({ ...b.project, projectRoot: `${b.root} away` })).toBe(true);
        await another({ 'a.txt': 'a fresh copy' });
        expect(await wasCutOffHere(b.project)).toBe(false);
        // The same project on another disk, or on one that was connected again, is another folder to the system. What was half moved lies in it.
        await rename(path.join(`${b.root} away`, '.inkquisitor'), path.join(b.root, '.inkquisitor'));
        expect(await wasCutOffHere(b.project)).toBe(true);
    });

    it('a program that died, or had no room, right after it looked at a batch: the next start brings in what had changed', async () => {
        const fresh = () => {
            let later!: typeof import('@/lib/tools/checkpoint/rollback');
            jest.isolateModules(() => {
                later = require('@/lib/tools/checkpoint/rollback') as typeof later; // eslint-disable-line @typescript-eslint/no-require-imports
            });
            return later;
        };
        const before = await picture();
        const died = await take(b);
        await b.set({ 'a.txt': 'a2' });
        const dying: Project = { ...b.project, disk: { ...b.project.disk, step: async (name) => (name === 'batch looked at' ? Promise.reject(new Error('died')) : undefined) } };
        expect(await finishBatch(dying, died.id)).toMatchObject({ ok: false });
        await rename(path.join(b.root, '.git'), path.join(b.top, 'away'));
        const second = await take(b);
        await rename(path.join(b.top, 'away'), path.join(b.root, '.git'));
        expect([await copied(died.id), second.kept]).toEqual([[], null]);
        valueOf(await fresh().resumeRollbacks(b.project));
        expect([await copied(died.id), (await infoOf(died.id)).kept?.sought]).toEqual([['a\n'], true]);
        await rm(path.join(b.root, '.git'), { recursive: true });
        valueOf(await rollBack(b.project, died.id, { confirmedBytes: PLENTY }));
        expect(await picture()).toEqual(before);
    });

    it('at every step of it a death leaves the project whole, with files that had to be brought in first', async () => {
        const before = await picture();
        await b.set({ 'a.txt': 'a2', 'Art/b.txt': 'b2', Gone: null });
        const after = await picture();
        const ends = new Set<string>();
        for (let n = 1; ; n++) {
            git('checkout', '-q', '--', '.');
            const { id } = await take(b, [], { id: `checkpoint-${String(n).padStart(3, '0')}` });
            await b.set({ 'a.txt': 'a2', 'Art/b.txt': 'b2', Gone: null });
            let steps = 0;
            let ended = false;
            const dying: Project = { ...b.project, disk: { ...b.project.disk, step: async () => (++steps === n ? new Promise<void>(() => undefined) : undefined) } };
            const load = () => {
                let fresh!: typeof import('@/lib/tools/checkpoint/rollback');
                jest.isolateModules(() => {
                    fresh = require('@/lib/tools/checkpoint/rollback') as typeof fresh; // eslint-disable-line @typescript-eslint/no-require-imports
                });
                return fresh;
            };
            const choices = Object.fromEntries(['a.txt', 'Art/b.txt', 'Gone/c.txt'].map((f) => [f, 'PUT_BACK' as const]));
            void load().rollBack(dying, id, { choices, confirmedBytes: PLENTY }).then(() => (ended = true));
            while (!ended && steps < n) await new Promise((r) => setTimeout(r, 1));
            if (ended) break;
            // Meanwhile the author throws the repository away.
            await rename(path.join(b.root, '.git'), path.join(b.top, 'away'));
            const resumed = valueOf(await load().resumeRollbacks(b.project));
            await rename(path.join(b.top, 'away'), path.join(b.root, '.git'));
            const end: string = resumed[0]?.end ?? 'NOT_BEGUN';
            ends.add(end);
            const now = await picture();
            expect([n, end, now]).toEqual([n, end, end === 'ROLLED_BACK' || (end === 'NOT_BEGUN' && now['a.txt'] === before['a.txt']) ? before : after]);
        }
        expect([...ends].sort()).toEqual(['AS_BEFORE', 'NOT_BEGUN', 'ROLLED_BACK']);
    }, 240_000);
});

describe('Git LFS', () => {
    const HERO = `hero \0 ${'h'.repeat(5_000)}`;
    const objectOf = (text: string) => path.join(b.root, '.git/lfs/objects', sha256Of(text).slice(0, 2), sha256Of(text).slice(2, 4), sha256Of(text));
    beforeEach(async () => {
        git('lfs', 'install', '--local', '--skip-repo');
        await b.set({ '.gitattributes': '*.fbx filter=lfs diff=lfs merge=lfs -text\n', 'hero.fbx': HERO, 'planned.fbx': `${HERO} planned` });
        git('add', '-A');
        git('commit', '-q', '-m', 'art');
        expect(existsSync(objectOf(HERO))).toBe(true);
    });

    it('an object is held by a name of our own, so `git lfs prune` does not take it, and the file comes back; a planned one is copied', async () => {
        const before = await picture();
        const info = await take(b, ['planned.fbx']);
        const ours = (text: string) => path.join(b.project.storeFolder, info.id, 'copies', sha256Of(text).slice(0, 2), sha256Of(text));
        expect([statSync(ours(HERO)).ino === statSync(objectOf(HERO)).ino, statSync(ours(`${HERO} planned`)).nlink]).toEqual([true, 1]);
        await b.set({ 'hero.fbx': 'another hero', 'planned.fbx': 'another plan' });
        // Before the host has looked: the very order the prune is dangerous in.
        forget();
        git('update-ref', '-d', `${PIN_REFS}${info.id}`);
        git('reflog', 'expire', '--expire=now', '--all');
        git('lfs', 'prune', '--force');
        expect(existsSync(objectOf(HERO))).toBe(false);
        expect(valueOf(await finishBatch(b.project, info.id)).lost).toEqual([]);
        valueOf(await rollBack(b.project, info.id, { confirmedBytes: PLENTY }));
        expect(await picture()).toEqual(before);
    });

    it('needs no mark, so it is held where the mark is refused', async () => {
        git('config', 'hook.watch.command', 'true');
        const info = await take(b);
        expect([marks(), info.kept]).toEqual([[], null]);
        expect(statSync(path.join(b.project.storeFolder, info.id, 'copies', sha256Of(HERO).slice(0, 2), sha256Of(HERO))).ino).toBe(statSync(objectOf(HERO)).ino);
    });

    it('an object somebody wrote into is not put back as if it were the old file: its file is named', async () => {
        const info = await take(b);
        await writeFile(objectOf(HERO), 'x', { flag: 'r+' });
        await b.set({ 'hero.fbx': 'another hero' });
        expect(valueOf(await finishBatch(b.project, info.id)).lost).toEqual(['hero.fbx']);
        expect(valueOf(await previewRollback(b.project, info.id)).lost).toEqual(['hero.fbx']);
    });

    it('an object that is one file with the project’s own is copied: a program that writes into that file would write into ours', async () => {
        await rm(path.join(b.root, 'hero.fbx'));
        await jest.requireActual<typeof import('node:fs/promises')>('node:fs/promises').link(objectOf(HERO), path.join(b.root, 'hero.fbx'));
        const info = await take(b);
        await writeFile(path.join(b.root, 'hero.fbx'), 'written in place', { flag: 'r+' });
        expect(valueOf(await finishBatch(b.project, info.id)).lost).toEqual([]);
        valueOf(await rollBack(b.project, info.id, { confirmedBytes: PLENTY }));
        expect(await readFile(path.join(b.root, 'hero.fbx'), 'utf8')).toBe(HERO);
    });
});

describe('how long the mark stays', () => {
    const sweep = (held: string[], roots: string[] = []) => sweepMarks({ appData, held: async () => new Set(held), roots: async () => roots, git: { environment: t.environment } });
    /** Six batches long ago: the oldest one is due. */
    const sixOld = async () => {
        const ids: string[] = [];
        for (let n = 0; n < 6; n++) {
            b.project.disk = { ...b.project.disk, now: () => new Date(Date.UTC(2027, 0, 1 + n)) };
            const { id } = await take(b);
            await b.set({ 'a.txt': `batch ${n}` });
            valueOf(await finishBatch(b.project, id));
            ids.push(id);
        }
        b.project.disk = { ...b.project.disk, now: () => new Date(Date.UTC(2027, 5, 1)) };
        return ids;
    };

    it('until its checkpoint is pruned, and no other goes with it', async () => {
        const ids = await sixOld();
        expect(marks()).toEqual([...ids].sort());
        expect(valueOf(await pruneCheckpoints(b.project)).pruned).toEqual([ids[0]]);
        expect([marks(), written()]).toEqual([ids.slice(1).sort(), ids.slice(1).map((i) => `${i}.json`).sort()]);
    });

    it('a program that died between the two: the next pruning takes it, and so does the sweep; one that is needed stays', async () => {
        const ids = await sixOld();
        const died: Project = { ...b.project, disk: { ...b.project.disk, step: async (name) => (name === 'pruned' ? Promise.reject(new Error('died')) : undefined) } };
        expect(await pruneCheckpoints(died)).toMatchObject({ ok: false });
        expect(marks()).toContain(ids[0]);
        expect(await sweep(ids)).toEqual({ taken: 0, left: 0 });
        expect(marks()).toHaveLength(6);
        expect(await sweep(ids.slice(1))).toEqual({ taken: 1, left: 0 });
        expect([marks(), written().length]).toEqual([ids.slice(1).sort(), 5]);
    });

    it('a game that was purged takes the store with it, and the mark is found all the same; also in a folder that was renamed', async () => {
        const { id } = await take(b);
        await rm(b.project.storeFolder, { recursive: true });
        const renamed = `${b.root} renamed`;
        await rename(b.root, renamed);
        expect(await sweep([])).toEqual({ taken: 0, left: 1 }); // not there now: asked for again
        expect(written()).toEqual([`${id}.json`]);
        // Another folder took its old name.
        await another({ 'x.txt': 'x' });
        expect(await sweep([])).toEqual({ taken: 0, left: 1 });
        expect(await sweep([], [b.root, renamed])).toEqual({ taken: 1, left: 0 });
        expect([t.git(renamed, 'for-each-ref', PIN_REFS), written()]).toEqual(['', []]);
        await rm(renamed, { recursive: true });
    });

    it('a mark that cannot be taken away now is not forgotten', async () => {
        const { id } = await take(b);
        git('config', 'hook.watch.command', 'true');
        expect(await sweep([])).toEqual({ taken: 0, left: 1 });
        expect(marks()).toEqual([id]);
        git('config', '--unset', 'hook.watch.command');
        expect(await sweep([])).toEqual({ taken: 1, left: 0 });
        expect(marks()).toEqual([]);
    });

    it('one project that cannot be asked about does not keep the marks of the others', async () => {
        const { id } = await take(b);
        const other = JSON.parse(await readFile(path.join(appData, 'git-marks', `${id}.json`), 'utf8')) as Record<string, unknown>;
        await writeFile(path.join(appData, 'git-marks', '00000000-purged.json'), JSON.stringify({ ...other, checkpointId: '00000000-purged', workspaceId: 'purged', root: path.join(b.top, 'not there') }));
        const roots = async (workspaceId: string) => (workspaceId === 'purged' ? Promise.reject(new Error('no such workspace')) : []);
        expect(await sweepMarks({ appData, held: async () => new Set(), roots, git: { environment: t.environment } })).toEqual({ taken: 1, left: 1 });
        expect([marks(), written()]).toEqual([[], ['00000000-purged.json']]);
    });

    it.each<[string, () => Promise<unknown>]>([
        ['the next no', () => leaveGit(b.project)],
        ['the next pruning', () => pruneCheckpoints(b.project)],
    ])('a mark that could not be taken away after a no goes with %s, though its checkpoint stands', async (_which, again) => {
        const { id } = await take(b);
        b.project.versionControl = keeper(false);
        git('config', 'hook.watch.command', 'true');
        expect(valueOf(await leaveGit(b.project))).toEqual({ stillThere: 1 });
        expect([marks(), (await infoOf(id)).kept, (await copied(id)).length]).toEqual([[id], null, 6]);
        git('config', '--unset', 'hook.watch.command');
        await again();
        expect([marks(), written(), (await infoOf(id)).state]).toEqual([[], [], 'READY']);
    });

    it('once the author no longer trusts the files, all a way back may need is brought in, and then the marks go', async () => {
        const before = await picture();
        const over = await take(b);
        await b.set({ 'a.txt': 'a2' });
        valueOf(await finishBatch(b.project, over.id));
        const cutOff = await take(b);
        b.project.versionControl = keeper(false);
        const { freeBytes } = b.project.disk!;
        b.project.disk = { ...b.project.disk, freeBytes: async () => CHECKPOINT_SPARE_BYTES };
        expect(valueOf(await leaveGit(b.project))).toEqual({ stillThere: 1 });
        expect(marks()).toEqual([cutOff.id]);
        b.project.disk = { ...b.project.disk, freeBytes };
        expect(valueOf(await leaveGit(b.project))).toEqual({ stillThere: 0 });
        expect([marks(), written(), (await infoOf(over.id)).kept, (await infoOf(cutOff.id)).kept]).toEqual([[], [], null, null]);
        expect(await copied(cutOff.id)).toHaveLength(6);
        expect(existsSync(path.join(b.project.storeFolder, cutOff.id, 'kept.json'))).toBe(false);
        await rm(path.join(b.root, '.git'), { recursive: true });
        valueOf(await rollBack(b.project, over.id, { confirmedBytes: PLENTY }));
        expect(await picture()).toEqual(before);
    });

    it('a way back that was made under a yes still works after a no, before anything was brought in', async () => {
        const before = await picture();
        const info = await take(b);
        await change();
        b.project.versionControl = keeper(false);
        valueOf(await finishBatch(b.project, info.id));
        const done = valueOf(await rollBack(b.project, info.id, { confirmedBytes: PLENTY }));
        expect(await picture()).toEqual(before);
        expect((await infoOf(done.undoId)).kept).toBeNull();
    });

    it('a rollback that was called off takes the mark of its own copy away', async () => {
        const info = await take(b);
        await b.set({ 'a.txt': 'a2' });
        valueOf(await finishBatch(b.project, info.id));
        const held: Project = { ...b.project, disk: { ...b.project.disk, step: async (name) => (name === 'before take' ? Promise.reject(Object.assign(new Error('held'), { code: 'EBUSY' })) : undefined) } };
        expect(await rollBack(held, info.id, { confirmedBytes: PLENTY })).toMatchObject({ ok: false, error: { why: 'FILE_HELD' } });
        valueOf(await resumeRollbacks(b.project));
        expect(marks()).toEqual([info.id]);
    });
});
