/**
 * Bringing files in (Phase 14.6): what a file is by its name, what a picture and a sky say of themselves before anything
 * opens them, a `.gltf` packed into one GLB, the one-use handle of a file dialog, and a folder's list. Real folders, made
 * for each test; nothing here starts a tool or asks a server.
 */
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { assetAskInput, assetAskSchema, representationPaths } from '@/lib/game/asset/ask';
import { PREFILTER_BOUNDS } from '@/lib/game/asset/check-limits';
import { errandAskSchema, errandResultSchema, fileUnder, FOLDER_FILES_MAX, FOLDER_NAME_MAX } from '@/lib/game/asset/intake/errand-words';
import { readErrand, settleErrand, sweepErrands, writeErrand, ERRAND_LIFETIME_MS } from '@/lib/game/asset/intake/errands';
import { HANDLE_LIFETIME_MS, HANDLE_PATTERN, issueFileHandle, redeemFileHandle, sweepFileHandles } from '@/lib/game/asset/intake/file-handle';
import { keptAsItIs, keyLike, listFolder } from '@/lib/game/asset/intake/folder-list';
import { packGltf, sideFileReader, sidePathOf } from '@/lib/game/asset/intake/gltf-pack';
import { intakeKindOf } from '@/lib/game/asset/intake/kinds';
import { preReadLoose } from '@/lib/game/asset/intake/pre-read';
import { prefilterGlb } from '@/lib/game/asset/prefilter';
import { FILE_FORMATS } from '@/lib/game/asset/vocabulary';
import { exrBytes, hdrBytes } from '../../../../helpers/asset-intake';
import { oneBox, pngClaiming } from '../../../../helpers/glb';

const source = (bytes: Uint8Array) => ({ size: bytes.length, read: (at: number, n: number) => bytes.subarray(at, at + n) });
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const never = new AbortController().signal;

let root: string;
beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'intake-'));
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe('what a file is, by its name', () => {
    it('takes a model, a picture and a sky, each as what it is kept as', () => {
        expect(intakeKindOf('a/Crate.GLB')).toMatchObject({ ok: true, kind: { is: 'MODEL', format: 'glb', packed: false } });
        expect(intakeKindOf('crate.gltf')).toMatchObject({ ok: true, kind: { is: 'MODEL', format: 'glb', packed: true } });
        expect(intakeKindOf('wood.png')).toMatchObject({ ok: true, kind: { is: 'TEXTURE', format: 'png' } });
        expect(intakeKindOf('wood.jpeg')).toMatchObject({ ok: true, kind: { is: 'TEXTURE', format: 'jpg' } });
        expect(intakeKindOf('dusk.hdr')).toMatchObject({ ok: true, kind: { is: 'SKY', format: 'hdr' } });
        expect(intakeKindOf('dusk.exr')).toMatchObject({ ok: true, kind: { is: 'SKY', format: 'exr' } });
    });

    it.each(['mill.fbx', 'mill.blend', 'mill.obj', 'mill.usd', 'mill.USDZ'])('names %s and says to open it in Blender', (name) => {
        expect(intakeKindOf(name)).toEqual({ ok: false, reason: 'OPEN_IN_BLENDER' });
    });

    it.each(['mill.zip', 'mill', 'mill.glb.exe', '.glb/x'])('refuses %s as a kind it does not take', (name) => {
        expect(intakeKindOf(name)).toEqual({ ok: false, reason: 'FORMAT_NOT_TAKEN' });
    });

    it('every format a file is kept as is one a version may hold', () => {
        for (const name of ['a.glb', 'a.gltf', 'a.png', 'a.jpg', 'a.hdr', 'a.exr']) {
            const kind = intakeKindOf(name);
            expect(kind.ok && (FILE_FORMATS as readonly string[]).includes(kind.kind.format)).toBe(true);
        }
    });
});

describe('what a picture or a sky says of itself', () => {
    it('reads the size of each kind from its first bytes', () => {
        expect(preReadLoose(source(hdrBytes(2048, 1024)), 'hdr', PREFILTER_BOUNDS)).toEqual({ ok: true, picture: { type: 'HDR', width: 2048, height: 1024 } });
        expect(preReadLoose(source(exrBytes(1024, 512)), 'exr', PREFILTER_BOUNDS)).toEqual({ ok: true, picture: { type: 'EXR', width: 1024, height: 512 } });
        expect(preReadLoose(source(pngClaiming(64, 32)), 'png', PREFILTER_BOUNDS)).toEqual({ ok: true, picture: { type: 'PNG', width: 64, height: 32 } });
    });

    it('goes by the bytes, never the name', () => {
        expect(preReadLoose(source(pngClaiming(64, 64)), 'jpg', PREFILTER_BOUNDS)).toMatchObject({ ok: false, reason: 'PICTURE_UNREADABLE' });
        expect(preReadLoose(source(pngClaiming(64, 64)), 'hdr', PREFILTER_BOUNDS)).toMatchObject({ ok: false, reason: 'PICTURE_UNREADABLE' });
        expect(preReadLoose(source(hdrBytes(8, 8)), 'exr', PREFILTER_BOUNDS)).toMatchObject({ ok: false, reason: 'PICTURE_UNREADABLE' });
    });

    it('refuses a size past the bound before anything opens the file', () => {
        const side = PREFILTER_BOUNDS.pictureSide + 1;
        expect(preReadLoose(source(hdrBytes(side, 8)), 'hdr', PREFILTER_BOUNDS)).toMatchObject({ ok: false, reason: 'PICTURE_TOO_LARGE', found: side });
        expect(preReadLoose(source(exrBytes(8, side)), 'exr', PREFILTER_BOUNDS)).toMatchObject({ ok: false, reason: 'PICTURE_TOO_LARGE' });
        expect(preReadLoose(source(pngClaiming(side, 8)), 'png', PREFILTER_BOUNDS)).toMatchObject({ ok: false, reason: 'PICTURE_TOO_LARGE' });
    });

    it('refuses a sky in a form it does not read: deep data, several parts, a header that never ends', () => {
        expect(preReadLoose(source(exrBytes(8, 8, 0x800)), 'exr', PREFILTER_BOUNDS).ok).toBe(false);
        expect(preReadLoose(source(exrBytes(8, 8, 0x1000)), 'exr', PREFILTER_BOUNDS).ok).toBe(false);
        expect(preReadLoose(source(exrBytes(8, 8).subarray(0, 30)), 'exr', PREFILTER_BOUNDS).ok).toBe(false);
        expect(preReadLoose(source(Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 8 +X 8')), 'hdr', PREFILTER_BOUNDS).ok).toBe(false);
        expect(preReadLoose(source(Buffer.from('#?RADIANCE\n\n-Y 8 +X 8\n')), 'hdr', PREFILTER_BOUNDS).ok).toBe(false);
        expect(preReadLoose(source(Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 0 +X 8\n')), 'hdr', PREFILTER_BOUNDS).ok).toBe(false);
    });
});

describe('a .gltf packed into one GLB', () => {
    const gltfOf = (uri: string, image?: string) =>
        Buffer.from(
            JSON.stringify({
                asset: { version: '2.0' },
                buffers: [{ uri, byteLength: 8 }],
                bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 8 }],
                ...(image ? { images: [{ uri: image }], textures: [{ source: 0 }] } : {}),
            }),
        );

    it('holds what the side files held, and names nothing outside itself', async () => {
        await writeFile(path.join(root, 'mill.bin'), Buffer.from('12345678'));
        await mkdir(path.join(root, 'textures'));
        await writeFile(path.join(root, 'textures', 'wood.png'), pngClaiming(4, 4));
        const packed = await packGltf(gltfOf('mill.bin', 'textures/wood.png'), sideFileReader(root), 1024 * 1024);
        expect(packed).toMatchObject({ ok: true, sideFiles: 2 });
        if (!packed.ok) return;
        const claims = prefilterGlb(source(packed.glb), PREFILTER_BOUNDS);
        expect(claims.ok).toBe(true);
        expect(packed.glb.includes(Buffer.from('12345678'))).toBe(true);
        expect(packed.glb.subarray(0, 2048).toString('latin1')).not.toContain('mill.bin');
        // The same files, the same bytes.
        const again = await packGltf(gltfOf('mill.bin', 'textures/wood.png'), sideFileReader(root), 1024 * 1024);
        expect(again.ok && sha(again.glb)).toBe(sha(packed.glb));
    });

    it.each(['../secret.bin', 'a/../../secret.bin', '/etc/passwd', 'C:\\secret.bin', 'https://example.org/a.bin', 'file:///etc/passwd', '%2e%2e/secret.bin', 'a.bin?x=1', 'a.bin#x', '..%2fsecret.bin', 'a\\..\\..\\secret.bin'])('refuses a uri that leaves the folder: %s', async (uri) => {
        await writeFile(path.join(root, 'a.bin'), Buffer.from('12345678'));
        expect(sidePathOf(uri)).toBeNull();
        const read = jest.fn(sideFileReader(root));
        expect(await packGltf(gltfOf(uri), read, 1024 * 1024)).toEqual({ ok: false, reason: 'GLTF_LEAVES_FOLDER' });
        expect(read).not.toHaveBeenCalled();
    });

    it('reads a uri that names its own folder the long way, and still refuses one that climbs out of it', async () => {
        await mkdir(path.join(root, 'tex'));
        await writeFile(path.join(root, 'mill.bin'), Buffer.from('12345678'));
        await writeFile(path.join(root, 'tex', 'wood.png'), pngClaiming(4, 4));
        expect(sidePathOf('./mill.bin')).toBe('mill.bin');
        expect(sidePathOf('./tex/./wood.png')).toBe('tex/wood.png');
        const packed = await packGltf(gltfOf('./mill.bin', './tex/./wood.png'), sideFileReader(root), 1024 * 1024);
        expect(packed).toMatchObject({ ok: true, sideFiles: 2 });
        // The same GLB as the short way of saying it gives: the file is the same one.
        const plain = await packGltf(gltfOf('mill.bin', 'tex/wood.png'), sideFileReader(root), 1024 * 1024);
        expect(packed.ok && plain.ok && sha(packed.glb) === sha(plain.glb)).toBe(true);
        for (const uri of ['./../mill.bin', './', '.', 'tex/./../../mill.bin', './/mill.bin']) expect(sidePathOf(uri)).toBeNull();
    });

    it('refuses a side file that is a link out of the folder, though its name stays inside', async () => {
        const outside = await mkdtemp(path.join(os.tmpdir(), 'intake-out-'));
        try {
            await writeFile(path.join(outside, 'secret.bin'), Buffer.from('12345678'));
            await symlink(path.join(outside, 'secret.bin'), path.join(root, 'mill.bin'));
            const packed = await packGltf(gltfOf('mill.bin'), sideFileReader(root), 1024 * 1024);
            expect(packed.ok).toBe(false);
        } finally {
            await rm(outside, { recursive: true, force: true });
        }
    });

    it('says when a side file is not there, and when all of it is too large', async () => {
        expect(await packGltf(gltfOf('gone.bin'), sideFileReader(root), 1024 * 1024)).toEqual({ ok: false, reason: 'GLTF_SIDE_FILE_MISSING' });
        await writeFile(path.join(root, 'mill.bin'), Buffer.alloc(4096));
        expect(await packGltf(gltfOf('mill.bin'), sideFileReader(root), 1024)).toMatchObject({ ok: false, reason: 'FILE_TOO_LARGE' });
        expect(await packGltf(Buffer.from('{"asset":'), sideFileReader(root), 1024)).toMatchObject({ ok: false });
    });
});

describe("a file dialog's handle", () => {
    const chosen = { is: 'FILE' as const, path: '/home/a/mill.glb', bytes: 12, sha256: 'a'.repeat(64) };

    it('is good once', async () => {
        const handle = await issueFileHandle(root, chosen, 1_000);
        expect(handle).toMatch(HANDLE_PATTERN);
        expect(await redeemFileHandle(root, handle, 2_000)).toEqual({ ok: true, chosen });
        expect(await redeemFileHandle(root, handle, 2_000)).toEqual({ ok: false, reason: 'HANDLE_UNKNOWN' });
    });

    it('is refused when it is old, and is then gone', async () => {
        const handle = await issueFileHandle(root, chosen, 1_000);
        expect(await redeemFileHandle(root, handle, 1_000 + HANDLE_LIFETIME_MS + 1)).toEqual({ ok: false, reason: 'HANDLE_OLD' });
        expect(await redeemFileHandle(root, handle, 2_000)).toEqual({ ok: false, reason: 'HANDLE_UNKNOWN' });
    });

    it('is refused when nobody gave it: a guess, a path, another handle', async () => {
        await issueFileHandle(root, chosen, 1_000);
        for (const guess of ['b'.repeat(64), '../file-handles/x', '/home/a/mill.glb', '', 'A'.repeat(64)]) expect(await redeemFileHandle(root, guess, 2_000)).toEqual({ ok: false, reason: 'HANDLE_UNKNOWN' });
    });

    it('two takers of one handle: one gets the file', async () => {
        const handle = await issueFileHandle(root, chosen, 1_000);
        const both = await Promise.all([redeemFileHandle(root, handle, 2_000), redeemFileHandle(root, handle, 2_000)]);
        expect(both.filter((r) => r.ok)).toHaveLength(1);
    });

    it('a host that starts clears the old ones away', async () => {
        const old = await issueFileHandle(root, chosen, 1_000);
        const fresh = await issueFileHandle(root, chosen, 1_000 + HANDLE_LIFETIME_MS);
        await sweepFileHandles(root, 2_000 + HANDLE_LIFETIME_MS);
        expect(await redeemFileHandle(root, old, 2_000 + HANDLE_LIFETIME_MS)).toEqual({ ok: false, reason: 'HANDLE_UNKNOWN' });
        expect((await redeemFileHandle(root, fresh, 2_000 + HANDLE_LIFETIME_MS)).ok).toBe(true);
    });

    it('the same pattern is what a request is read with', () => {
        const handle = 'c'.repeat(64);
        const ask = { files: [{ role: 'master', handle }], origin: 'IMPORTED', licence: null, author: null, sourceUrl: null, obtainedAt: '2026-12-30' };
        expect(assetAskInput.safeParse(ask).success).toBe(true);
        expect(assetAskInput.safeParse({ ...ask, files: [{ role: 'master', handle: 'C'.repeat(64) }] }).success).toBe(false);
        expect(HANDLE_PATTERN.test(handle)).toBe(true);
    });
});

describe('what is asked', () => {
    const from = { licence: 'cc0-1.0', author: null, sourceUrl: 'https://polyhaven.com/a/oak', obtainedAt: '2026-12-30' };

    it('a library is an origin a stored ask may have, and no request may claim', () => {
        const stored = { files: [{ role: 'master', path: '/x/staging/sky.hdr' }], origin: 'LIBRARY', ...from, fetchedSha256: 'b'.repeat(64), parentVersion: null };
        expect(assetAskSchema.safeParse(stored).success).toBe(true);
        expect(assetAskInput.safeParse(stored).success).toBe(false);
    });

    it('what a file must still be, and which master it is, are the app’s own to say', () => {
        const ask = (file: object) => ({ files: [{ role: 'master', path: '/x/a.png', ...file }], origin: 'IMPORTED', ...from });
        expect(assetAskInput.safeParse(ask({})).success).toBe(true);
        expect(assetAskInput.safeParse(ask({ expect: { sha256: 'a'.repeat(64), bytes: 4 } })).success).toBe(false);
        expect(assetAskInput.safeParse(ask({ map: 'NORMAL' })).success).toBe(false);
        expect(assetAskSchema.safeParse(ask({ expect: { sha256: 'a'.repeat(64), bytes: 4 }, map: 'NORMAL' })).success).toBe(true);
    });

    it('names each file after what it is kept as', () => {
        expect(representationPaths('old_mill', [{ role: 'master' }, { role: 'engine-unreal' }, { role: 'master' }, { role: 'master' }], ['/a/mill.gltf', '/a/mill.glb', '/a/wood.JPG', '/a/sky.exr'])).toEqual(['master/old_mill.glb', 'engine-unreal/old_mill.glb', 'master/old_mill.jpg', 'master/old_mill.exr']);
    });

    it('names the three masters of a surface by the rules', () => {
        const paths = representationPaths('old_mill', [{ role: 'master', map: 'BASE_COLOUR' }, { role: 'master', map: 'NORMAL' }, { role: 'master', map: 'PACKED' }], ['/s/base_colour.png', '/s/normal.png', '/s/packed.png']);
        expect(paths).toEqual(['master/T_Old_Mill_BC.png', 'master/T_Old_Mill_N.png', 'master/T_Old_Mill_ORM.png']);
        expect(new Set(paths).size).toBe(3);
    });

    it('an errand is one of three, and nothing else', () => {
        expect(errandAskSchema.safeParse({ do: 'FOLDER', path: '/a', handle: null }).success).toBe(true);
        expect(errandAskSchema.safeParse({ do: 'LIBRARY_SEARCH', kind: 'SKY', word: 'dusk' }).success).toBe(true);
        expect(errandAskSchema.safeParse({ do: 'LIBRARY_SEARCH', kind: 'SKY', word: 'dusk', url: 'https://example.org' }).success).toBe(false);
        expect(errandAskSchema.safeParse({ do: 'LIBRARY_BRING', assetId: 'a'.repeat(24), kind: 'MODEL', id: '../x', size: '1k' }).success).toBe(false);
        expect(errandAskSchema.safeParse({ do: 'LIBRARY_BRING', assetId: 'a'.repeat(24), kind: 'MODEL', id: 'oak', size: '64k' }).success).toBe(false);
    });

    it('joins a listed name to its folder as that system does', () => {
        expect(fileUnder('/home/a/models', 'sub/mill.glb')).toBe('/home/a/models/sub/mill.glb');
        expect(fileUnder('C:\\Models', 'sub/mill.glb')).toBe('C:\\Models\\sub\\mill.glb');
    });
});

describe("a folder's list", () => {
    it('says what each file is, what is refused, and the hash of what would be kept; and copies nothing', async () => {
        const glb = oneBox();
        await writeFile(path.join(root, 'crate.glb'), glb);
        await writeFile(path.join(root, 'broken.glb'), Buffer.from('not a glb at all'));
        await writeFile(path.join(root, 'mill.fbx'), Buffer.from('x'));
        await writeFile(path.join(root, 'notes.txt'), Buffer.from('x'));
        await mkdir(path.join(root, 'skies'));
        await writeFile(path.join(root, 'skies', 'dusk.hdr'), hdrBytes(64, 32));
        await mkdir(path.join(root, '.git'));
        await writeFile(path.join(root, '.git', 'hidden.glb'), glb);
        const before = (await readdir(root, { recursive: true })).sort();

        const listed = await listFolder(root, never);
        expect(listed.ok).toBe(true);
        if (!listed.ok) return;
        expect(listed.cut).toBe(false);
        expect(listed.files.map((f) => [f.name, f.is, f.refused])).toEqual([
            ['broken.glb', 'MODEL', 'NOT_GLB'],
            ['crate.glb', 'MODEL', null],
            ['mill.fbx', null, 'OPEN_IN_BLENDER'],
            ['notes.txt', null, 'FORMAT_NOT_TAKEN'],
            ['skies/dusk.hdr', 'SKY', null],
        ]);
        expect(listed.files[1]).toMatchObject({ sha256: sha(glb), bytes: glb.length });
        expect(listed.files[0]!.sha256).toBeNull();
        expect((await readdir(root, { recursive: true })).sort()).toEqual(before);
    });

    it(`cuts a folder of 600 at ${FOLDER_FILES_MAX}, and says so`, async () => {
        const png = pngClaiming(4, 4);
        for (let n = 0; n < 600; n++) await writeFile(path.join(root, `p${String(n).padStart(3, '0')}.png`), png);
        const listed = await listFolder(root, never);
        expect(listed).toMatchObject({ ok: true, cut: true });
        if (!listed.ok) return;
        expect(listed.files).toHaveLength(FOLDER_FILES_MAX);
        expect(listed.files[0]!.name).toBe('p000.png');
        expect(listed.files[FOLDER_FILES_MAX - 1]!.name).toBe('p499.png');
    });

    it('gives the host a turn after every file, and stops between two when the host is to stop', async () => {
        const png = pngClaiming(4, 4);
        for (let n = 0; n < 40; n++) await writeFile(path.join(root, `p${n}.png`), png);
        // Counted, never timed: how often anything else of the process got to run while the list was made.
        let turns = 0;
        let listing = true;
        const other = (): void => {
            turns++;
            if (listing) setImmediate(other);
        };
        setImmediate(other);
        const listed = await listFolder(root, never);
        listing = false;
        expect(listed).toMatchObject({ ok: true });
        expect(turns).toBeGreaterThanOrEqual(40);

        // The host is told to stop a few turns in: the list ends there, and is no list.
        const stop = new AbortController();
        let seen = 0;
        const watch = (): void => {
            if (++seen === 3) stop.abort();
            else setImmediate(watch);
        };
        setImmediate(watch);
        await expect(listFolder(root, stop.signal)).rejects.toThrow();
    });

    it('follows no link, to a file or to a folder', async () => {
        const outside = await mkdtemp(path.join(os.tmpdir(), 'intake-out-'));
        try {
            await writeFile(path.join(outside, 'secret.glb'), oneBox());
            await symlink(path.join(outside, 'secret.glb'), path.join(root, 'linked.glb'));
            await symlink(outside, path.join(root, 'linked'));
            await writeFile(path.join(root, 'own.png'), pngClaiming(4, 4));
            const listed = await listFolder(root, never);
            expect(listed.ok && listed.files.map((f) => f.name)).toEqual(['own.png']);
        } finally {
            await rm(outside, { recursive: true, force: true });
        }
    });

    it('lists a .gltf by the GLB it would become, and refuses one that reaches out of its folder', async () => {
        await writeFile(path.join(root, 'mill.bin'), Buffer.from('12345678'));
        const gltf = (uri: string) => Buffer.from(JSON.stringify({ asset: { version: '2.0' }, buffers: [{ uri, byteLength: 8 }] }));
        await writeFile(path.join(root, 'good.gltf'), gltf('mill.bin'));
        await writeFile(path.join(root, 'bad.gltf'), gltf('../mill.bin'));
        const listed = await listFolder(root, never);
        if (!listed.ok) throw new Error('not listed');
        const [bad, good] = [listed.files.find((f) => f.name === 'bad.gltf')!, listed.files.find((f) => f.name === 'good.gltf')!];
        expect(bad).toMatchObject({ refused: 'GLTF_LEAVES_FOLDER', sha256: null });
        const packed = await packGltf(gltf('mill.bin'), sideFileReader(root), 1024 * 1024);
        expect(good).toMatchObject({ refused: null, sha256: packed.ok ? sha(packed.glb) : '' });
    });

    it('refuses a file whose path would not be kept as it is, unopened, and still lists the rest', async () => {
        // What is asked for after the list is the folder and the name, kept as a path is kept: these three would come back as
        // another path, or as none, and the confirmation would then name nothing (or stop with a fault).
        const glb = oneBox();
        const deep = Array.from({ length: 5 }, (_, n) => `${n}${'d'.repeat(230)}`);
        await mkdir(path.join(root, ...deep), { recursive: true });
        await writeFile(path.join(root, ...deep, 'far.glb'), glb);
        await writeFile(path.join(root, 'line\nbreak.glb'), glb);
        await writeFile(path.join(root, 'ends in a space.glb '), glb);
        await writeFile(path.join(root, ' begins with one.glb'), glb);
        await writeFile(path.join(root, 'plain.glb'), glb);
        const listed = await listFolder(root, never);
        if (!listed.ok) throw new Error('not listed');
        const of = (start: string) => listed.files.find((f) => f.name.startsWith(start))!;
        expect(of('line')).toMatchObject({ name: 'line\nbreak.glb', refused: 'NAME_NOT_KEPT', sha256: null, is: 'MODEL' });
        expect(of('ends')).toMatchObject({ refused: 'NAME_NOT_KEPT', sha256: null });
        expect(of('0ddd')).toMatchObject({ refused: 'NAME_NOT_KEPT', sha256: null });
        // Longer than a list holds a name: cut, so that the one file does not cost the author the whole list.
        expect(of('0ddd').name.length).toBeLessThan(deep.join('/').length);
        expect(of('0ddd').name.length).toBeLessThanOrEqual(FOLDER_NAME_MAX);
        // A space inside a path is kept, so these two are as good as any.
        expect(of(' begins')).toMatchObject({ refused: null, sha256: sha(glb) });
        expect(of('plain')).toMatchObject({ refused: null, sha256: sha(glb) });
        expect(errandResultSchema.safeParse({ of: 'FOLDER', root: listed.root, files: listed.files.map((f) => ({ ...f, heldAt: null, match: null })), cut: false, heldCut: false }).success).toBe(true);
    });

    it('takes a Windows folder whatever the case of its drive letter', () => {
        expect(keptAsItIs('c:\\Models', 'sub/mill.glb')).toBe(true);
        expect(keptAsItIs('C:\\Models', 'sub/mill.glb')).toBe(true);
        expect(keptAsItIs('C:\\Models', 'sub/mill.glb ')).toBe(false);
        expect(keptAsItIs('/home/a/models', 'sub/mill.glb')).toBe(true);
        expect(keptAsItIs('/home/a/models ', 'sub/mill.glb')).toBe(true);
        expect(keptAsItIs('/home/a/models', 'sub/mi\tll.glb')).toBe(false);
    });

    it('says why a folder cannot be listed', async () => {
        expect(await listFolder(path.join(root, 'gone'), never)).toEqual({ ok: false, reason: 'FILE_MISSING' });
        await writeFile(path.join(root, 'a.glb'), oneBox());
        expect(await listFolder(path.join(root, 'a.glb'), never)).toEqual({ ok: false, reason: 'NOT_A_FOLDER' });
    });

    it('calls a file as an asset would be called', () => {
        expect(keyLike('models/Old Mill_LOD1.glb')).toBe('old_mill');
        expect(keyLike('Crâte-02.PNG')).toBe('crate_02');
    });
});

describe('where an errand waits', () => {
    const ask = { do: 'LIBRARY_SEARCH' as const, kind: 'SKY' as const, word: 'dusk' };

    it('is written, answered and read; and is nobody’s under another name', async () => {
        const id = await writeErrand(root, 'book12345', { askedById: 'user12345', ask }, 1_000);
        const errand = await readErrand(root, 'book12345', id);
        expect(errand).toMatchObject({ state: 'WAITING', askedById: 'user12345', ask });
        await settleErrand(root, 'book12345', id, errand!, { state: 'REFUSED', reason: 'LIBRARY_OFF', result: null });
        expect(await readErrand(root, 'book12345', id)).toMatchObject({ state: 'REFUSED', reason: 'LIBRARY_OFF' });
        expect(await readErrand(root, 'book67890', id)).toBeNull();
        expect(await readErrand(root, 'book12345', '../../x')).toBeNull();
    });

    it('goes after a day', async () => {
        const old = await writeErrand(root, 'book12345', { askedById: 'user12345', ask }, 1_000);
        const fresh = await writeErrand(root, 'book12345', { askedById: 'user12345', ask }, 1_000 + ERRAND_LIFETIME_MS);
        expect(await sweepErrands(root, 2_000 + ERRAND_LIFETIME_MS)).toBe(1);
        expect(await readErrand(root, 'book12345', old)).toBeNull();
        expect(await readErrand(root, 'book12345', fresh)).not.toBeNull();
    });
});
