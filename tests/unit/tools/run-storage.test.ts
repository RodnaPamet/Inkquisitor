/** What a run stores (13.2): a path as a path, a tool's words as they came, the author's goal as prose, and the app data. */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { appDataRoot, checkpointFolder, projectDataFolder, removeChosenCheckpoints, removeProjectData } from '@/lib/tools/app-data';
import { chosenCheckpointsIn, CHOSEN_CHECKPOINTS, cleanRootPath, rootKeyText } from '@/lib/tools/root-path';
import { ROOT_PATH_MAX_CHARS, RUN_GOAL_MAX, TOOL_JSON_MAX_CHARS } from '@/lib/tools/run-vocabulary';
import { documentBodyForStorage, enginePathForStorage, goalTooLong, projectRootKey, sanitiseGoalForStorage, toolJsonForStorage, ToolJsonTooLargeError, toolPathForStorage } from '@/lib/tools/storage';

describe('a folder as the author typed it', () => {
    it.each([
        ['/Users/ada/Games/Tower', '/Users/ada/Games/Tower'],
        ['  /Users//ada/Games/Tower/ ', '/Users/ada/Games/Tower'],
        ['/games/R&D <old> tower', '/games/R&D <old> tower'],
        ['/games/башня/塔', '/games/башня/塔'],
        ['c:/Games//Tower\\', 'C:\\Games\\Tower'],
        ['D:\\Games\\..hidden', 'D:\\Games\\..hidden'],
        ['/games/a\\b', '/games/a\\b'],
    ])('%j is kept as %j', (typed, kept) => {
        expect(cleanRootPath(typed)).toEqual({ ok: true, path: kept });
        expect(toolPathForStorage(typed)).toBe(kept);
        // Tidied once is tidied: what is stored is what is stored again.
        expect(cleanRootPath(kept)).toEqual({ ok: true, path: kept });
    });

    it.each([
        ['', 'EMPTY'],
        ['   ', 'EMPTY'],
        ['Games/Tower', 'NOT_ABSOLUTE'],
        ['~/Games/Tower', 'NOT_ABSOLUTE'],
        ['C:Games', 'NOT_ABSOLUTE'],
        ['https://example.test/tower', 'NOT_ABSOLUTE'],
        ['\\\\server\\share\\tower', 'NETWORK_PATH'],
        ['//server/share', 'NETWORK_PATH'],
        ['\\\\?\\C:\\Games', 'NETWORK_PATH'],
        ['/', 'WHOLE_DISK'],
        ['C:\\', 'WHOLE_DISK'],
        ['/games/../etc', 'DOT_SEGMENT'],
        ['C:\\Games\\.\\Tower', 'DOT_SEGMENT'],
        ['/games/to\nwer', 'CONTROL_CHARACTER'],
        ['/games/\u0000', 'CONTROL_CHARACTER'],
        ['/games/to\u2028wer', 'CONTROL_CHARACTER'],
        [`/${'a'.repeat(ROOT_PATH_MAX_CHARS)}`, 'TOO_LONG'],
    ])('%j is refused %s', (typed, problem) => {
        expect(cleanRootPath(typed)).toEqual({ ok: false, problem });
        expect(() => toolPathForStorage(typed)).toThrow(problem);
        // The refusal never says the path.
        if (typed.trim() !== '' && typed !== '/') expect(() => toolPathForStorage(typed)).not.toThrow(typed);
    });

    it('is keyed the same however it is spelled, by a hash that is another in each workspace and holds no path', () => {
        const key = projectRootKey('ws_one', '/games/caf\u00e9');
        expect(key).toMatch(/^[0-9a-f]{64}$/);
        expect(projectRootKey('ws_one', '/games/cafe\u0301')).toBe(key);
        expect(projectRootKey('ws_two', '/games/caf\u00e9')).not.toBe(key);
        expect(projectRootKey('ws_one', '/games/Caf\u00e9')).not.toBe(key);
        expect(rootKeyText('C:\\Games\\Tower')).toBe(rootKeyText('C:/games/TOWER'));
    });
});

describe('a tool’s JSON', () => {
    it('is stored in one order whatever order it came in, its words untouched', () => {
        const text = toolJsonForStorage({ b: '<b>Gate</b> & \u202e', a: 1 });
        expect(text).toBe(toolJsonForStorage({ a: 1, b: '<b>Gate</b> & \u202e' }));
        expect(JSON.parse(text)).toEqual({ a: 1, b: '<b>Gate</b> & \u202e' });
    });

    it('past the bound it is not stored at all, never cut', () => {
        expect(() => toolJsonForStorage('x'.repeat(TOOL_JSON_MAX_CHARS))).toThrow(ToolJsonTooLargeError);
        expect(() => documentBodyForStorage(`"${'x'.repeat(TOOL_JSON_MAX_CHARS)}"`)).toThrow(ToolJsonTooLargeError);
    });

    it('a document is kept byte for byte, and is JSON', () => {
        const body = '{ "b": 1,\n  "a": 2 }';
        expect(documentBodyForStorage(body)).toBe(body);
        // The refusal does not quote it: it is the author's text.
        expect(() => documentBodyForStorage('Maren drowned')).toThrow(/^a document to store is not JSON$/);
    });
});

it('a goal is the author’s prose: cleaned, null when empty, and bounded', () => {
    expect(sanitiseGoalForStorage('  Raise the <b>gate</b>.  ')).toBe('Raise the gate.');
    expect([null, undefined, '', '  ', '<i></i>'].map(sanitiseGoalForStorage)).toEqual([null, null, null, null, null]);
    expect([goalTooLong('g'.repeat(RUN_GOAL_MAX)), goalTooLong('g'.repeat(RUN_GOAL_MAX + 1)), goalTooLong(null)]).toEqual([false, true, false]);
});

describe('the app data', () => {
    const BOOK = 'clx0000000000000000000001';
    let root: string;
    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), 'ink-app-data-'));
    });
    afterEach(() => fs.rm(root, { recursive: true, force: true }));

    it('is where FILE_STORAGE_ROOT says, and is nowhere when it says nothing: never the system’s temporary folder', () => {
        expect(appDataRoot(root)).toBe(root);
        expect([appDataRoot(''), appDataRoot('  ')]).toEqual([null, null]);
        expect(projectDataFolder(root, BOOK)).toBe(path.join(root, 'projects', BOOK));
    });

    it('never makes a path of anything but an id', () => {
        for (const id of ['', '.', '..', '../..', 'a/b', '/etc', `${BOOK}/..`, 'CLX0000000000000000000001', `${BOOK}\n`]) expect(() => projectDataFolder(root, id)).toThrow('not a book id');
    });

    it('removes one game’s folder and no other’s, and what is not there is no fault', async () => {
        const other = 'clx0000000000000000000002';
        for (const id of [BOOK, other]) {
            await fs.mkdir(path.join(root, 'projects', id, 'checkpoints', 'one'), { recursive: true });
            await fs.writeFile(path.join(root, 'projects', id, 'checkpoints', 'one', 'a.blend'), 'x');
        }
        expect(await removeProjectData(BOOK, root)).toBe(true);
        expect(await removeProjectData(BOOK, root)).toBe(false);
        expect(await fs.readdir(path.join(root, 'projects'))).toEqual([other]);
        expect(await removeProjectData(BOOK, path.join(root, 'nothing here'))).toBe(false);
        expect(await removeProjectData(BOOK, null)).toBe(false);
    });

    it('removes a link as a link: what it leads to stays', async () => {
        const theirs = path.join(root, 'theirs');
        await fs.mkdir(theirs);
        await fs.writeFile(path.join(theirs, 'tower.blend'), 'x');
        await fs.mkdir(path.join(root, 'projects'));
        await fs.symlink(theirs, path.join(root, 'projects', BOOK), 'dir');
        expect(await removeProjectData(BOOK, root)).toBe(true);
        expect(await fs.readdir(theirs)).toEqual(['tower.blend']);
        expect(await fs.readdir(path.join(root, 'projects'))).toEqual([]);
    });
});

describe('copies in a folder the author chose (13.3)', () => {
    const link = 'link1234567890';
    let chosen: string;
    beforeEach(async () => {
        chosen = await fs.mkdtemp(path.join(os.tmpdir(), 'ink-chosen-'));
    });
    afterEach(() => fs.rm(chosen, { recursive: true, force: true }));

    it('they are in a folder of ours inside it, by the project; without one they are in the app data, by the game', () => {
        const at = { bookId: 'book1234567890', projectLinkId: link };
        expect(checkpointFolder('/data', { ...at, checkpointRoot: null })).toBe(path.join('/data', 'projects', at.bookId, 'checkpoints'));
        expect(checkpointFolder('/data', { ...at, checkpointRoot: chosen })).toBe(path.join(chosen, CHOSEN_CHECKPOINTS, link));
        expect([chosenCheckpointsIn('/media/disk'), chosenCheckpointsIn('D:\\Copies')]).toEqual([`/media/disk/${CHOSEN_CHECKPOINTS}`, `D:\\Copies\\${CHOSEN_CHECKPOINTS}`]);
    });

    it('a purge takes one project’s copies and nothing else; our folder goes with the last of them, never the author’s', async () => {
        const other = 'link0987654321';
        for (const id of [link, other]) await fs.mkdir(path.join(chosen, CHOSEN_CHECKPOINTS, id, 'copy'), { recursive: true });
        await fs.writeFile(path.join(chosen, 'my own.txt'), 'the author’s');
        expect(await removeChosenCheckpoints([{ checkpointRoot: chosen, projectLinkId: link }])).toEqual({ removed: 1, missing: 0 });
        expect(await fs.readdir(path.join(chosen, CHOSEN_CHECKPOINTS))).toEqual([other]);
        // Not there: said, so that the caller can say it too.
        expect(await removeChosenCheckpoints([{ checkpointRoot: chosen, projectLinkId: link }, { checkpointRoot: chosen, projectLinkId: other }])).toEqual({ removed: 1, missing: 1 });
        expect(await fs.readdir(chosen)).toEqual(['my own.txt']);
    });

    it.each([
        ['an id that is a path', { checkpointRoot: '/media/disk', projectLinkId: '../../home' }],
        ['a folder that is not a full path', { checkpointRoot: 'media/disk', projectLinkId: link }],
    ])('%s is never joined and removed', async (_what, at) => {
        await expect(removeChosenCheckpoints([at])).rejects.toThrow(/^not a /);
    });
});

it('a place in an engine is stored as that engine writes it, or not at all', () => {
    for (const p of ['Assets/Ink/Gate <old>.asset', '/Game/Ink/Gate.Gate', '|world|gate']) expect(enginePathForStorage(p)).toBe(p);
    for (const p of ['', 'Assets/a\nb', 'x'.repeat(1_025)]) expect(() => enginePathForStorage(p)).toThrow('not an engine path');
});
