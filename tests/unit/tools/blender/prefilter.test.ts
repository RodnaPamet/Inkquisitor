/** What a GLB claims, judged before Blender is started for it: the files that used up a machine's memory, and those that pass. */
import { boxGlb } from '@/lib/tools/adapters/blender/check-box';
import { prefilterGlb, type Prefiltered } from '@/lib/game/asset/prefilter';
import { claiming, counted, Glb, HOSTILE_GLBS, nested, oneBox, placed, pngClaiming } from '../../../helpers/glb';

const BOUNDS = { bytes: 512 * 1024 * 1024, triangles: 5_000_000, pictureSide: 16_384 };
const read = (bytes: Uint8Array): Prefiltered => prefilterGlb(counted(bytes), BOUNDS);

it.each(HOSTILE_GLBS)('%s is refused', (_, make, reason) => expect(read(make())).toMatchObject({ ok: false, reason }));

it('it reads the header, the JSON and the first bytes of a picture, and never the mesh', () => {
    for (const bytes of [claiming(2_000_000_000), claiming(100_000_000), nested(50_000), placed(100_000)]) {
        const file = counted(bytes);
        expect(prefilterGlb(file, BOUNDS).ok).toBe(false);
        expect(file.bytesRead()).toBeLessThanOrEqual(bytes.length);
    }
    const g = new Glb();
    g.node('Grid', g.mesh({ points: Array.from({ length: 30_000 }, (_, i) => [i, 0, 0] as const), triangles: [[0, 1, 2]] }));
    const file = counted(g.bytes());
    expect(prefilterGlb(file, BOUNDS).ok).toBe(true);
    expect(file.bytesRead()).toBeLessThan(2_000);
    const large = counted(oneBox(), BOUNDS.bytes + 1);
    expect(prefilterGlb(large, BOUNDS)).toMatchObject({ ok: false, reason: 'FILE_TOO_LARGE' });
    expect(large.bytesRead()).toBe(0);
});

it('it names the part that is to blame', () => {
    const g = new Glb();
    g.node('Box', g.mesh());
    expect(read(g.bytes({ images: [{ name: 'Bark', bufferView: g.view(pngClaiming(20_000, 4)) }] }))).toEqual({ ok: false, reason: 'PICTURE_TOO_LARGE', found: 20_000, about: 'Bark' });
});

it('a file within every bound is let in, a mesh counted as often as it stands', () => {
    expect(read(boxGlb([1, 2, 3]))).toEqual({ ok: true, facts: { triangles: 12, objects: 1, pictures: [], skinned: false, moves: false } });
    expect(read(placed(30))).toMatchObject({ ok: true, facts: { triangles: 360 } });
});
