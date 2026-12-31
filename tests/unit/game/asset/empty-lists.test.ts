/**
 * AN EMPTY LIST REFUSES EVERYTHING (Phase 14.H, item 1, H4). Three lists say what may happen: which addresses the free
 * library may be asked (and whether this workspace turned it on), which licences a file may carry, and which commands a
 * tool's side may be sent. Each is held here at its empty end: nothing listed, nothing allowed, and never "allowed
 * because nothing said no".
 */
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LIBRARY_HOSTS, libraryIsOn, searchLibrary, LibraryOffError, type LibraryDoor } from '@/lib/game/asset/library';
import { listedAddress } from '@/lib/game/asset/library/polyhaven';
import { licenceTable, LICENCES } from '@/lib/game/asset/licences';
import { COMMANDS, type CommandId } from '@/lib/tools/catalogue';
import { checkCommand } from '@/lib/tools/command';
import type { Command } from '@/lib/tools/contract';

describe('the free library', () => {
    let appData: string;
    beforeEach(() => (appData = mkdtempSync(path.join(os.tmpdir(), 'library-off-'))));
    afterEach(() => rmSync(appData, { recursive: true, force: true }));

    it('is asked of three hosts alone, a list nobody can add to at run time', () => {
        expect(LIBRARY_HOSTS).toEqual(['api.polyhaven.com', 'dl.polyhaven.org', 'cdn.polyhaven.com']);
        expect(Object.isFrozen(LIBRARY_HOSTS)).toBe(true);
        for (const address of ['https://polyhaven.com/a', 'https://api.polyhaven.com.evil.example/a', 'http://api.polyhaven.com/a', 'https://api.polyhaven.com:444/a', 'https://u@dl.polyhaven.org/a', 'file:///etc/passwd', 'https://127.0.0.1/a', '']) {
            expect(() => listedAddress(address)).toThrow('ADDRESS_NOT_LISTED');
        }
    });

    it('is off for a workspace that never turned it on, and nothing is asked of any server then', async () => {
        const fetched = jest.fn();
        const door = { appData, workspaceId: 'cworkspace0001', fetch: fetched } as unknown as LibraryDoor;
        expect(await libraryIsOn(appData, 'cworkspace0001')).toBe(false);
        await expect(searchLibrary('models' as never, 'chair', door)).rejects.toBeInstanceOf(LibraryOffError);
        expect(fetched).not.toHaveBeenCalled();
    });
});

describe('the licence file', () => {
    it('with no row is no file at all: nothing loads it', () => {
        expect(() => licenceTable({ $comment: 'none', version: 1, licences: [] })).toThrow();
    });
    it('a code it does not hold is UNKNOWN, never allowed', () => {
        const one = licenceTable({ $comment: 'one', version: 1, licences: [LICENCES.rows.find((r) => r.code === 'cc-by-nc-4.0')] });
        for (const code of ['own-work', 'cc0-1.0', 'cc-by-4.0', '', 'CC0-1.0', '__proto__']) expect(one.standing(code).standing).toBe('UNKNOWN');
        expect(one.standing(null).standing).toBe('UNKNOWN');
        expect(one.choices.every((c) => !c.allowed)).toBe(true);
    });
});

describe('the list of commands a tool’s side is sent', () => {
    const anyCommand = (id: CommandId): Command => ({ id, version: COMMANDS[id].version, args: {}, plan: null }) as unknown as Command;
    it('empty, refuses every command of the catalogue before anything is sent', () => {
        for (const id of Object.keys(COMMANDS) as CommandId[]) expect(checkCommand({}, 'BLENDER', anyCommand(id))).toMatchObject({ ok: false, error: { code: 'UNSUPPORTED_COMMAND' } });
    });
    it('a key every object has is no command', () => {
        for (const id of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) expect(checkCommand(COMMANDS, 'BLENDER', anyCommand(id as CommandId))).toMatchObject({ ok: false, error: { code: 'UNSUPPORTED_COMMAND' } });
    });
});
