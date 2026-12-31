/**
 * THE DISK FILLS AS A FILE IS TAKEN IN (Phase 14.H, item 6, H7). At each write of the way into the game's own folder, the
 * disk is full: as the copy is written into `blobs/staging/`, as it is made safe on the disk, as the folder of its hash is
 * made, and at the rename that gives it its hash. Each time the answer is NO_ROOM in words, nothing is left in `staging`,
 * no file stands under any hash, and the author's own file is as it was; once there is room again the same file is taken
 * in whole. The disk is filled in code (`node:fs/promises` throws ENOSPC at the chosen write), so the suite needs no
 * filesystem of its own; the note says what a real full disk showed on a small tmpfs.
 */
const full = { at: null as null | 'WRITE' | 'SYNC' | 'MKDIR_HASH' | 'RENAME', after: 0 };
const enospc = () => Object.assign(new Error('no space left on device'), { code: 'ENOSPC' });
jest.mock('node:fs/promises', () => {
    const real = jest.requireActual<typeof import('node:fs/promises')>('node:fs/promises');
    const { sep } = jest.requireActual<typeof import('node:path')>('node:path');
    return {
        ...real,
        open: async (...args: Parameters<typeof real.open>) => {
            const handle = await real.open(...args);
            if (!String(args[0]).includes(`${sep}staging${sep}`) || args[1] !== 'wx') return handle;
            let written = 0;
            return Object.assign(Object.create(handle), {
                writeFile: async (data: Uint8Array) => {
                    written += data.length;
                    if (full.at === 'WRITE' && written > full.after) throw enospc();
                    return handle.writeFile(data);
                },
                sync: async () => {
                    if (full.at === 'SYNC') throw enospc();
                    return handle.sync();
                },
                close: () => handle.close(),
            });
        },
        mkdir: async (...args: Parameters<typeof real.mkdir>) => {
            if (full.at === 'MKDIR_HASH' && !String(args[0]).endsWith('staging')) throw enospc();
            return real.mkdir(...args);
        },
        rename: async (...args: Parameters<typeof real.rename>) => {
            if (full.at === 'RENAME') throw enospc();
            return real.rename(...args);
        },
    };
});

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { blobPath, takeIn } from '@/lib/game/asset/blobs';
import { groundGlb } from '../../../helpers/glb';

const BOOK = 'cbook00000001';
const never = new AbortController().signal;

describe('a full disk on the way in', () => {
    let appData: string;
    let file: string;
    let bytes: Buffer;
    const filesUnder = (at: string): string[] => {
        try {
            return readdirSync(at, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(at, path.join(e.parentPath, e.name)));
        } catch {
            return [];
        }
    };
    beforeAll(() => {
        appData = mkdtempSync(path.join(os.tmpdir(), 'blobs-full-'));
        file = path.join(appData, 'author', 'Hills.glb');
        mkdirSync(path.dirname(file));
        // more than one piece of a copy, so that the disk can fill in its middle
        bytes = groundGlb(400);
        expect(bytes.length).toBeGreaterThan(2 * 1024 * 1024);
        writeFileSync(file, bytes);
    });
    afterAll(() => rmSync(appData, { recursive: true, force: true }));
    afterEach(() => Object.assign(full, { at: null, after: 0 }));

    it.each([
        ['as the first piece is written', 'WRITE', 0],
        ['in the middle of the copy', 'WRITE', 1024 * 1024],
        ['as the copy is made safe on the disk', 'SYNC', 0],
        ['as the folder of its hash is made', 'MKDIR_HASH', 0],
        ['at the rename that gives it its hash', 'RENAME', 0],
    ] as const)('%s: NO_ROOM, nothing left in staging, no file under a hash, the author’s file as it was', async (_what, at, after) => {
        Object.assign(full, { at, after });
        expect(await takeIn(appData, BOOK, file, never)).toEqual({ ok: false, reason: 'NO_ROOM' });
        expect(filesUnder(path.join(appData, 'projects', BOOK, 'blobs'))).toEqual([]);
        expect(readFileSync(file).equals(bytes)).toBe(true);
    });

    it('with room again, the same file is taken in whole, under its hash', async () => {
        const kept = await takeIn(appData, BOOK, file, never);
        if (!kept.ok) throw new Error(kept.reason);
        expect(readFileSync(blobPath(appData, BOOK, kept.sha256)).equals(bytes)).toBe(true);
        expect(filesUnder(path.join(appData, 'projects', BOOK, 'blobs', 'staging'))).toEqual([]);
    });
});
