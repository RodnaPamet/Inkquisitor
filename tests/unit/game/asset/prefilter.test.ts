/** What a GLB claims, judged before anything opens it (14.1): the attacks that used up a machine's memory, and the files that pass. */
import { PREFILTER_BOUNDS as BOUNDS } from '@/lib/game/asset/check-limits';
import { markerModelGlb, MARKER_TRIANGLES, normalPlateGlb } from '@/lib/game/marker-model';
import { pictureSize } from '@/lib/game/asset/picture-size';
import { prefilterGlb, type PrefilterBounds, type Prefiltered } from '@/lib/game/asset/prefilter';
import { encodePng } from '@/lib/png';
import { box, claiming, counted, Glb, HOSTILE_GLBS, nested, oneBox, packGlb, placed, pngClaiming } from '../../../helpers/glb';

const read = (bytes: Uint8Array, over: Partial<PrefilterBounds> = {}): Prefiltered => prefilterGlb(counted(bytes), { ...BOUNDS, ...over });
const reason = (r: Prefiltered): string | null => (r.ok ? null : r.reason);

describe('a file that claims too much', () => {
    it('the bounds are the ones of the file of limits', () => expect(BOUNDS).toEqual({ bytes: 512 * 1024 * 1024, triangles: 5_000_000, pictureSide: 16_384 }));

    it.each(HOSTILE_GLBS)('%s is refused', (_what, make, code) => expect(reason(read(make()))).toBe(code));

    it('the two small files that used up a machine’s memory are refused, and so are 50,000 brackets, within a counted number of bytes', () => {
        for (const bytes of [claiming(2_000_000_000), claiming(100_000_000), nested(50_000), placed(100_000)]) {
            const file = counted(bytes);
            expect(prefilterGlb(file, BOUNDS).ok).toBe(false);
            expect(file.bytesRead()).toBeLessThanOrEqual(bytes.length);
        }
        expect(claiming(2_000_000_000).length).toBeLessThan(500);
        // Of a real file the mesh itself is never read: the header, the JSON, and the next chunk's first eight bytes.
        const g = new Glb();
        g.node('Grid', g.mesh({ points: Array.from({ length: 30_000 }, (_, i) => [i, 0, 0] as const), triangles: [[0, 1, 2]] }));
        const file = counted(g.bytes());
        expect(prefilterGlb(file, BOUNDS).ok).toBe(true);
        expect(file.size).toBeGreaterThan(360_000);
        expect(file.bytesRead()).toBeLessThan(2_000);
    });

    it('is not read at all past its size', () => {
        const file = counted(oneBox(), BOUNDS.bytes + 1);
        expect(prefilterGlb(file, BOUNDS)).toEqual({ ok: false, reason: 'FILE_TOO_LARGE', found: BOUNDS.bytes + 1, about: null });
        expect(file.bytesRead()).toBe(0);
    });

    it('names the part that is to blame, and an address as it stands', () => {
        const g = new Glb();
        g.node('Box', g.mesh());
        expect(read(g.bytes({ images: [{ name: 'Bark', bufferView: g.view(pngClaiming(20_000, 4)) }] }))).toEqual({ ok: false, reason: 'PICTURE_TOO_LARGE', found: 20_000, about: 'Bark' });
        expect(read(oneBox({ images: [{ uri: '../../etc/passwd' }] }))).toEqual({ ok: false, reason: 'OUTSIDE_LINK', found: null, about: '../../etc/passwd' });
    });
});

describe('a file within every bound', () => {
    it('is let in: ours, one with its picture written out, and the largest there may be', () => {
        expect(read(markerModelGlb())).toEqual({ ok: true, facts: { triangles: MARKER_TRIANGLES, objects: 1, pictures: [], skinned: false, moves: false } });
        expect(read(normalPlateGlb())).toMatchObject({ ok: true, facts: { triangles: 2, pictures: [{ type: 'PNG' }] } });
        const png = encodePng(2, 1, 3, () => [0, 0, 0]);
        expect(read(oneBox({ images: [{ uri: `data:image/png;base64,${png.toString('base64')}` }] }))).toMatchObject({ ok: true, facts: { pictures: [{ type: 'PNG', width: 2, height: 1 }] } });
        const lists = ['VEC3', 'VEC3', 'VEC4', 'VEC2'].map((type) => ({ componentType: 5126, count: 15_000_000, type, bufferView: 0 }));
        expect(reason(read(packGlb({ asset: { version: '2.0' }, bufferViews: [{ buffer: 0, byteLength: 4 }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TANGENT: 2, TEXCOORD_0: 3 } }] }], accessors: lists })))).toBeNull();
    });

    it('counts a mesh as often as it stands somewhere, once if it stands nowhere, and strips by their own rule', () => {
        const triangles = (bytes: Buffer) => {
            const r = read(bytes);
            return r.ok && r.facts.triangles;
        };
        expect([triangles(placed(1)), triangles(placed(30))]).toEqual([12, 360]);
        const g = new Glb();
        g.mesh();
        g.mesh(box(), 'Strip', { primitive: { mode: 5 } });
        g.mesh(box(), 'Lines', { primitive: { mode: 1 } });
        expect(triangles(g.bytes())).toBe(12 + 34);
    });

    it('takes an address in an author’s own notes, which no reader follows', () => expect(reason(read(oneBox({ extras: { uri: 'https://example.com/mill' } })))).toBeNull());
});

it('a picture’s size is read from its first bytes, past what a camera wrote before it', () => {
    const size = (b: Uint8Array) => pictureSize((at, n) => b.subarray(at, at + n));
    const jpeg = (before: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, (before + 2) >> 8, (before + 2) & 255]), Buffer.alloc(before), Buffer.from([0xff, 0xff, 0xc0, 0, 17, 8, 0x02, 0x58, 0x03, 0x20, 3]), Buffer.alloc(20)]);
    expect([size(jpeg(4)), size(jpeg(60_000))]).toEqual([{ type: 'JPEG', width: 800, height: 600 }, { type: 'JPEG', width: 800, height: 600 }]);
    const webp = (kind: string, tail: number[]) => Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBP'), Buffer.from(kind), Buffer.alloc(4), Buffer.from(tail), Buffer.alloc(20)]);
    expect(size(webp('VP8X', [0, 0, 0, 0, 0x1f, 0x03, 0, 0x57, 0x02, 0]))).toEqual({ type: 'WEBP', width: 800, height: 600 });
    expect(size(webp('VP8L', [0x2f, 0x1f, 0xc3, 0x95, 0]))).toEqual({ type: 'WEBP', width: 800, height: 600 });
    expect(size(webp('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, 0x20, 0x03, 0x58, 0x02]))).toEqual({ type: 'WEBP', width: 800, height: 600 });
    expect([size(Buffer.alloc(64)), size(Buffer.from([0xff, 0xd8, 0xff])), size(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]), Buffer.alloc(40)]))]).toEqual([null, null, null]);
});
