/** Where previews lie (Phase 14.5), on a real disk: nobody reads half of one, a damaged one is none, and only what is listed is read. */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { clearPreviewStaging, keepPreview } from '@/lib/game/asset/preview-keep';
import { PREVIEW_VERSION, previewFileParts, type MadePreview, type PreviewList } from '@/lib/game/asset/preview-list';
import { previewFolder, previewStands, readPreviewFile, readPreviewRecord } from '@/lib/game/asset/preview-store';
import { sha256Of } from '@/lib/tools/command';

const BOOK = 'cbook00000000000000000001';
const OF = 'a'.repeat(64);
const never = new AbortController().signal;
let appData: string;
beforeEach(() => {
    appData = mkdtempSync(path.join(tmpdir(), 'ink-previews-'));
});
afterEach(() => rmSync(appData, { recursive: true, force: true }));

const PARTS: Array<[string, string]> = [['gltf', '{"asset":{"version":"2.0"}}'], ['bin', 'points'], ['webp', 'a picture']];
const nameOf = ([ending, text]: [string, string]) => `${sha256Of(Buffer.from(text))}.${ending}`;
const made = async (folder: string): Promise<MadePreview> => {
    for (const p of PARTS) writeFileSync(path.join(folder, nameOf(p)), p[1]);
    const list: PreviewList = {
        state: 'READY', version: PREVIEW_VERSION, of: OF, open: nameOf(PARTS[0]!), files: PARTS.map((p) => ({ name: nameOf(p), bytes: p[1].length })),
        levels: [{ level: 0, triangles: 12, bounds: { low: [0, 0, 0], high: [1, 1, 1] } }], collision: null, materials: ['Wood'], materialsUnnamed: 0,
        shown: { triangles: 12, picturesSmaller: 0, picturesLeftOut: 0, materialsPlainer: 0, materialsGathered: 0, partsNotDrawn: 0, animations: 0, shapes: 0 },
    };
    return { ok: true, list };
};
const place = () => previewFolder(appData, BOOK, OF);
const staging = () => path.join(place(), '..', 'staging');
const kept = async () => {
    expect(await keepPreview(appData, BOOK, OF, made, never)).toBe('READY');
    return (await readPreviewRecord(appData, BOOK, OF)) as PreviewList;
};

it('it is there when it is finished, whole, for the person alone, and each file is read as one of three types', async () => {
    let seen: unknown;
    await keepPreview(appData, BOOK, OF, async (folder) => {
        const out = await made(folder);
        seen = [await readPreviewRecord(appData, BOOK, OF), existsSync(place())];
        return out;
    }, never);
    expect(seen).toEqual([null, false]);
    const list = (await readPreviewRecord(appData, BOOK, OF)) as PreviewList;
    expect(list).toMatchObject({ state: 'READY', of: OF });
    expect(await previewStands(appData, BOOK, OF)).toBe(true);
    expect(await Promise.all(PARTS.map(async (p) => { const f = await readPreviewFile(appData, BOOK, list, nameOf(p)); return [f?.contentType, f?.bytes.toString()]; }))).toEqual([['model/gltf+json', PARTS[0]![1]], ['application/octet-stream', 'points'], ['image/webp', 'a picture']]);
    if (process.platform !== 'win32') expect(statSync(place()).mode & 0o077).toBe(0);
    expect(readdirSync(staging())).toEqual([]);
});

it('no other name is read: not its own list, a path, a file beside it, or the name of a file of another preview', async () => {
    const list = await kept();
    writeFileSync(path.join(place(), `${sha256Of(Buffer.from('more'))}.bin`), 'more');
    for (const name of ['preview.json', '../preview.json', `../${OF}/${nameOf(PARTS[1]!)}`, `./${nameOf(PARTS[1]!)}`, '/etc/hostname', '', `${sha256Of(Buffer.from('more'))}.bin`, nameOf(PARTS[1]!).toUpperCase()]) expect([name, await readPreviewFile(appData, BOOK, list, name)]).toEqual([name, null]);
    for (const name of ['a.bin', `${OF}.html`, `${OF}.bin.html`, `x${OF}.bin`, `${OF}.gltf\n`]) expect([name, previewFileParts(name)]).toEqual([name, null]);
    expect(() => previewFolder(appData, BOOK, '../../etc')).toThrow();
    expect(() => previewFolder(appData, '../..', OF)).toThrow();
});

it('a file that was changed, cut short, taken away or put behind a link is not handed on, and the preview is none until it is made again', async () => {
    const at = () => path.join(place(), nameOf(PARTS[1]!));
    const harm: Array<() => void> = [
        () => writeFileSync(at(), 'poinTs'),
        () => writeFileSync(at(), 'poi'),
        () => writeFileSync(at(), 'points and more'),
        () => rmSync(at()),
        () => {
            writeFileSync(path.join(appData, 'elsewhere'), 'points');
            rmSync(at());
            symlinkSync(path.join(appData, 'elsewhere'), at());
        },
        () => {
            rmSync(at());
            mkdirSync(at());
        },
    ];
    for (const [i, doIt] of harm.entries()) {
        const list = await kept();
        doIt();
        expect([i, await readPreviewFile(appData, BOOK, list, nameOf(PARTS[1]!)), await previewStands(appData, BOOK, OF)]).toEqual([i, null, false]);
    }
    await kept();
    expect(await previewStands(appData, BOOK, OF)).toBe(true);
});

it('a list that is broken, of another version, or about another file is none', async () => {
    const list = await kept();
    for (const text of ['', '{', '{}', JSON.stringify({ ...list, version: PREVIEW_VERSION + 1 }), JSON.stringify({ ...list, of: 'b'.repeat(64) }), JSON.stringify({ ...list, more: 1 }), JSON.stringify({ ...list, open: '../x.gltf' })]) {
        writeFileSync(path.join(place(), 'preview.json'), text);
        expect([text.slice(0, 20), await readPreviewRecord(appData, BOOK, OF)]).toEqual([text.slice(0, 20), null]);
    }
});

it('one that could not be made leaves its reason and none of its files; the next try takes its place', async () => {
    const half = async (folder: string): Promise<MadePreview> => {
        await made(folder);
        return { ok: false, reason: 'TOO_MUCH_MEMORY' };
    };
    expect(await keepPreview(appData, BOOK, OF, half, never)).toBe('TOO_MUCH_MEMORY');
    expect(await readPreviewRecord(appData, BOOK, OF)).toMatchObject({ state: 'FAILED', reason: 'TOO_MUCH_MEMORY' });
    expect(readdirSync(place())).toEqual(['preview.json']);
    const full = async (): Promise<MadePreview> => Promise.reject(Object.assign(new Error('full'), { code: 'ENOSPC' }));
    expect(await keepPreview(appData, BOOK, OF, full, never)).toBe('NO_ROOM');
    expect(await keepPreview(appData, BOOK, OF, async () => Promise.reject(new Error('odd')), never)).toBe('NOT_KEPT');
    expect(await kept()).toMatchObject({ state: 'READY' });
});

it('one that was called off leaves nothing, and what was there stays; what a dead host was making goes at the next start', async () => {
    await kept();
    const off = new AbortController();
    await expect(keepPreview(appData, BOOK, OF, async (folder) => { off.abort(); return made(folder); }, off.signal)).rejects.toThrow();
    expect(await previewStands(appData, BOOK, OF)).toBe(true);
    expect(readdirSync(staging())).toEqual([]);
    mkdirSync(path.join(staging(), 'left'), { recursive: true });
    await clearPreviewStaging(appData);
    expect(existsSync(staging())).toBe(false);
    expect(await previewStands(appData, BOOK, OF)).toBe(true);
    await clearPreviewStaging(path.join(appData, 'nothing here'));
});
