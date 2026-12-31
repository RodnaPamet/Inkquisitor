/**
 * THE DISK FILLS AS A JOB FOLDER IS WRITTEN (Phase 14.H, item 6, H7). Before 14.H a full disk while the inputs or `job.json`
 * were written came out of `runBlenderJob` as a bare error, which the channel took for a LOST answer: a look that was never
 * sent read as unknown, and a change as UNKNOWN, holding the project up until a read-back, though nothing had started. Now
 * it is a refusal, TOOL_ERROR NO_ROOM, and the program is never started; any other write that fails before the start (a
 * folder it may not write in, no file handle left) is TOOL_ERROR JOB_NOT_WRITTEN, for the same reason. A folder that is
 * there already is still JOB_FOLDER_USED.
 */
const full = { file: null as null | string, code: 'ENOSPC' };
jest.mock('node:fs/promises', () => {
    const real = jest.requireActual<typeof import('node:fs/promises')>('node:fs/promises');
    const { basename } = jest.requireActual<typeof import('node:path')>('node:path');
    const fill = () => Object.assign(new Error('the write failed'), { code: full.code });
    return {
        ...real,
        mkdir: async (...args: Parameters<typeof real.mkdir>) => {
            if (full.file !== null && basename(String(args[0])) === full.file) throw fill();
            return real.mkdir(...args);
        },
        open: async (...args: Parameters<typeof real.open>) => {
            const handle = await real.open(...args);
            if (full.file === null || basename(String(args[0])) !== full.file) return handle;
            return Object.assign(Object.create(handle), { writeFile: async () => Promise.reject(fill()), close: () => handle.close() });
        },
    };
});

import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { boxGlb } from '@/lib/tools/adapters/blender/check-box';
import { runBlenderJob, type JobAsked } from '@/lib/tools/adapters/blender/run-job';
import { ToolRefusal } from '@/lib/tools/channel';

describe('a full disk as the job folder is written', () => {
    let top: string;
    beforeEach(() => (top = mkdtempSync(path.join(os.tmpdir(), 'job-full-'))));
    afterEach(() => {
        full.file = null;
        full.code = 'ENOSPC';
        rmSync(top, { recursive: true, force: true });
    });
    const asked = (folder: string): JobAsked => ({ folder, executable: '/not/started', inputs: [{ file: 'in/model.glb', bytes: boxGlb([1, 1, 1]) }], commands: [{ id: 'c1', name: 'asset.import', version: 2, params: { file: 'in/model.glb' } }] as never, seconds: 60, signal: new AbortController().signal });

    it.each([['the job folder', 'job'], ['its `in/`', 'in'], ['an input', 'model.glb'], ['job.json', 'job.json']])('at %s: refused NO_ROOM, and nothing is started', async (_what, file) => {
        full.file = file;
        const start = jest.fn();
        const err = await runBlenderJob(start, asked(path.join(top, 'job'))).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(ToolRefusal);
        expect((err as ToolRefusal).error).toMatchObject({ code: 'TOOL_ERROR', detail: 'NO_ROOM' });
        expect(start).not.toHaveBeenCalled();
    });

    it.each([['EACCES', 'job.json'], ['EMFILE', 'model.glb'], ['EROFS', 'in']])('any other failed write before the start (%s at %s) is a refusal too, and nothing is started', async (code, file) => {
        Object.assign(full, { file, code });
        const start = jest.fn();
        const err = await runBlenderJob(start, asked(path.join(top, 'job'))).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(ToolRefusal);
        expect((err as ToolRefusal).error).toMatchObject({ code: 'TOOL_ERROR', detail: 'JOB_NOT_WRITTEN' });
        expect(start).not.toHaveBeenCalled();
    });

    it('a job folder that cannot be made for another reason is not called one used before (14.H, second review)', async () => {
        Object.assign(full, { file: 'job', code: 'EACCES' });
        const start = jest.fn();
        const err = await runBlenderJob(start, asked(path.join(top, 'job'))).catch((e: unknown) => e);
        expect((err as ToolRefusal).error).toMatchObject({ code: 'TOOL_ERROR', detail: 'JOB_NOT_WRITTEN' });
        expect(start).not.toHaveBeenCalled();
    });

    it('a folder that is there already is still one used before', async () => {
        const start = jest.fn();
        const folder = path.join(top, 'job');
        await runBlenderJob(start, asked(folder)).catch(() => undefined);
        const err = await runBlenderJob(start, asked(folder)).catch((e: unknown) => e);
        expect((err as ToolRefusal).error).toMatchObject({ code: 'TOOL_ERROR', detail: 'JOB_FOLDER_USED' });
    });
});
