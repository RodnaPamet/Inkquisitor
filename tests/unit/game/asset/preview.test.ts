/**
 * What is shown of a model (Phase 14.5): written anew, small enough to draw, holding nothing the page's policy would refuse,
 * and standing where the author's file stands.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { JSONDocument } from '@gltf-transform/core';
import sharp from 'sharp';
import { encodePng } from '@/lib/png';
import { PREFILTER_BOUNDS } from '@/lib/game/asset/check-limits';
import { checkWorkerScript, showInWorker } from '@/lib/game/asset/checks/run';
import { measureFile, showFile } from '@/lib/game/asset/checks/worker';
import { capFor, fewer, PREVIEW_PARTS_MAX } from '@/lib/game/asset/preview';
import { isSimplified, PREVIEW_PICTURE_SIDE_MAX, PREVIEW_TRIANGLES_MAX, type PreviewList } from '@/lib/game/asset/preview-list';
import { MARKER_ENDS, markerModelGlb } from '@/lib/game/marker-model';
import { sha256Of } from '@/lib/tools/command';
import { crateGlb } from '../../../helpers/asset-files';
import { box, Glb, groundGlb, HOSTILE_GLBS, oneBox, packedList, packGlb } from '../../../helpers/glb';

let top: string;
beforeAll(() => {
    top = mkdtempSync(path.join(tmpdir(), 'ink-preview-'));
});
afterAll(() => rmSync(top, { recursive: true, force: true }));

const placeFor = (bytes: Uint8Array) => {
    const at = path.join(mkdtempSync(path.join(top, 'one-')), 'model.glb');
    writeFileSync(at, bytes);
    return { path: at, sha256: sha256Of(bytes), folder: mkdtempSync(path.join(top, 'out-')) };
};
type Triangle = { at: number[][]; normal: number[] | null; uv: number[][] | null };
interface Shown {
    list: PreviewList;
    json: JSONDocument['json'];
    folder: string;
    /** Every triangle of a node, by its corners, read off the files alone. */
    of: (node: string) => Triangle[];
}
async function shown(bytes: Uint8Array): Promise<Shown> {
    const file = placeFor(bytes);
    const made = await showFile({ ...file, bounds: PREFILTER_BOUNDS });
    if (!made.ok) throw new Error(made.reason);
    const { list } = made;
    // What lies there is what is listed, and each is called by its own hash.
    expect(readdirSync(file.folder).sort()).toEqual(list.files.map((f) => f.name).sort());
    for (const f of list.files) {
        const own = readFileSync(path.join(file.folder, f.name));
        expect([own.length, `${sha256Of(own)}${path.extname(f.name)}`]).toEqual([f.bytes, f.name]);
    }
    const json = JSON.parse(readFileSync(path.join(file.folder, list.open), 'utf8')) as JSONDocument['json'];
    // It names its own files, each beside it, and no extension three.js would not know.
    expect(json.buffers).toHaveLength(1);
    for (const uri of [json.buffers![0]!.uri, ...(json.images ?? []).map((i) => i.uri)]) expect(list.files.map((f) => f.name)).toContain(uri);
    expect(['EXT_texture_webp', 'KHR_texture_transform', 'KHR_materials_unlit', 'KHR_materials_emissive_strength']).toEqual(expect.arrayContaining(json.extensionsUsed ?? []));
    expect([json.skins, json.animations, json.cameras, json.nodes!.flatMap((n) => n.children ?? [])]).toEqual([undefined, undefined, undefined, []]);
    const binary = readFileSync(path.join(file.folder, json.buffers![0]!.uri!));
    const read = (index: number, width: number, whole: boolean) => (i: number): number[] => {
        const a = json.accessors![index]!;
        const view = json.bufferViews![a.bufferView!]!;
        const size = a.componentType === 5123 ? 2 : 4;
        const from = (view.byteOffset ?? 0) + (a.byteOffset ?? 0) + i * (view.byteStride ?? width * size);
        return Array.from({ length: width }, (_, k) => (whole ? (size === 2 ? binary.readUInt16LE(from + k * 2) : binary.readUInt32LE(from + k * 4)) : binary.readFloatLE(from + k * 4)));
    };
    const of = (name: string): Triangle[] =>
        json.nodes!.filter((n) => n.name === name).flatMap((n) => json.meshes![n.mesh!]!.primitives).flatMap((p) => {
            const [corner, point] = [read(p.indices!, 1, true), read(p.attributes.POSITION!, 3, false)];
            const [normal, uv] = [p.attributes.NORMAL, p.attributes.TEXCOORD_0];
            return Array.from({ length: json.accessors![p.indices!]!.count / 3 }, (_, t) => {
                const at = [0, 1, 2].map((k) => corner(t * 3 + k)[0]!);
                return { at: at.map(point), normal: normal === undefined ? null : read(normal, 3, false)(at[0]!), uv: uv === undefined ? null : at.map(read(uv, 2, false)) };
            });
        });
    return { list, json, folder: file.folder, of };
}
/** Which way a triangle faces, by the order of its corners. */
function facing({ at: [a, b, c] }: Triangle): number[] {
    const [u, v] = [[0, 1, 2].map((k) => b![k]! - a![k]!), [0, 1, 2].map((k) => c![k]! - a![k]!)];
    const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const length = Math.hypot(...n);
    return n.map((x) => Math.round((x / length) * 1000) / 1000 + 0);
}
const boundsOf = (triangles: Triangle[]) => [Math.min, Math.max].map((pick) => [0, 1, 2].map((k) => Math.round(pick(...triangles.flatMap((t) => t.at.map((p) => p[k]!))) * 1000) / 1000 + 0));

describe('where it stands', () => {
    it('the marker comes out as it went in: every end in its place, in its colour, facing outwards', async () => {
        const { list, json, of } = await shown(markerModelGlb());
        expect(list).toMatchObject({ levels: [{ level: 0, triangles: 36, bounds: { low: [-0.5, 0, -1.5], high: [0.5, 2, 1.5] } }], collision: null, shown: { triangles: 36, picturesSmaller: 0, picturesLeftOut: 0, materialsPlainer: 0 } });
        expect(isSimplified(list)).toBe(false);
        expect(list.materials).toHaveLength(4);
        const { primitives } = json.meshes![0]!;
        for (const [end, colour, way] of [['left', 0, [1, 0, 0]], ['top', 1, [0, 1, 0]], ['front', 2, [0, 0, 1]]] as const) {
            const p = primitives.find((x) => {
                const [r, g, b] = json.materials![x.material!]!.pbrMetallicRoughness!.baseColorFactor!;
                return Math.max(r!, g!, b!) === [r, g, b][colour] && r !== g;
            })!;
            const { min, max } = json.accessors![p.attributes.POSITION!]!;
            const middle = MARKER_ENDS[end];
            [middle.x, middle.y, middle.z].forEach((n, k) => expect((min![k]! + max![k]!) / 2).toBeCloseTo(n, 5));
            expect(of('level_0').filter((t) => facing(t).join() === way.join()).length).toBeGreaterThan(0);
        }
        for (const t of of('level_0')) expect(facing(t)).toEqual(t.normal!.map((n) => Math.round(n * 1000) / 1000 + 0));
    });

    it.each([
        ['turned and moved', { translation: [2, 0, 0], rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2] }],
        ['mirrored', { scale: [-2, 1, 1] }],
        ['mirrored twice', { scale: [-1, 1, -3] }],
        ['by a matrix', { matrix: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 5, 0, 1] }],
    ])('%s, it still faces outwards', async (_what, node) => {
        const [low, high] = [[-0.5, 0, -0.5], [0.5, 1, 1.5]] as const;
        const g = new Glb();
        const { points } = box(low, high);
        g.node('Box', g.mesh(box(low, high), 'Box', { attributes: { NORMAL: { type: 'VEC3', of: points.flatMap((p) => { const n = [p[0], p[1] - 0.5, p[2] - 0.5]; return n.map((x) => x / Math.hypot(...n)); }) } } }), node);
        const { of } = await shown(g.bytes());
        const all = of('level_0');
        const [min, max] = boundsOf(all);
        const middle = [0, 1, 2].map((k) => (min![k]! + max![k]!) / 2);
        const outwards = (way: number[], from: number[]) => way.reduce((sum, n, k) => sum + n * (from[k]! - middle[k]!), 0);
        expect(all).toHaveLength(12);
        for (const t of all) {
            expect(outwards(facing(t), t.at[0]!)).toBeGreaterThan(0.1);
            // The direction is its first corner's own.
            expect(outwards(t.normal!, t.at[0]!)).toBeGreaterThan(0.1);
        }
    });

    it('one that wears a skeleton is shown as its bones stand, whatever its own node says', async () => {
        const g = new Glb();
        const points = box().points.length;
        const bone = g.node('Bone', null, { translation: [0, 3, 0] });
        // The bone was at the ground when the mesh was put on it.
        const back = g.floats([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 'VEC4');
        Object.assign(g.accessors[back]!, { type: 'MAT4', count: 1 });
        const joints = g.accessors.push({ bufferView: g.view(Buffer.alloc(points * 4)), componentType: 5121, count: points, type: 'VEC4' }) - 1;
        const mesh = g.mesh(box(), 'Coat', { attributes: { WEIGHTS_0: { type: 'VEC4', of: Array.from({ length: points }, () => [1, 0, 0, 0]).flat() } } });
        ((g.meshes[mesh]!.primitives as Array<{ attributes: Record<string, number> }>)[0]!.attributes).JOINTS_0 = joints;
        g.node('Coat', mesh, { skin: 0, translation: [100, 0, 0] });
        const { of } = await shown(g.bytes({ skins: [{ joints: [bone], inverseBindMatrices: back }] }));
        expect(boundsOf(of('level_0'))).toEqual([[-0.5, 3, -0.5], [0.5, 4, 0.5]]);
    });

    it('one node that stands for three is drawn three times', async () => {
        const g = new Glb();
        const places = g.floats([0, 0, 0, 5, 0, 0, 10, 0, 0], 'VEC3');
        g.node('Row', g.mesh(), { extensions: { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: places } } }, translation: [0, 0, 7] });
        const { list, of } = await shown(g.bytes({ extensionsUsed: ['EXT_mesh_gpu_instancing'], extensionsRequired: ['EXT_mesh_gpu_instancing'] }));
        expect(list.levels[0]!.triangles).toBe(36);
        expect(boundsOf(of('level_0'))).toEqual([[-0.5, 0, 6.5], [10.5, 1, 7.5]]);
    });
});

describe('its parts', () => {
    it('levels and what is bumped into are kept apart, and counted as the author’s file has them', async () => {
        const { list, of } = await shown(crateGlb({ levels: [0, 1] }));
        expect(list).toMatchObject({ levels: [{ level: 0, triangles: 12 }, { level: 1, triangles: 4 }], collision: { triangles: 12 }, materials: ['Wood'], materialsUnnamed: 0 });
        expect([of('level_0').length, of('level_1').length, of('collision').length]).toEqual([12, 4, 12]);
        // Where a picture lies on it goes with it.
        expect(of('level_0').every((t) => t.uv !== null)).toBe(true);
        expect(of('collision').every((t) => t.uv === null)).toBe(true);
    });
    it('a model of a thousand materials is drawn in a bounded number of parts, with every triangle, and says that it is plainer', async () => {
        const g = new Glb();
        const [points, corners] = [g.floats(box().points.flat(), 'VEC3', true), g.corners(box().triangles.flat())];
        g.meshes.push({ name: 'Many', primitives: Array.from({ length: 1_000 }, (_, material) => ({ attributes: { POSITION: points }, indices: corners, material })) });
        g.node('Many', 0);
        const { list, json, of } = await shown(g.bytes({ materials: Array.from({ length: 1_000 }, (_, i) => ({ name: `m${i}` })) }));
        expect(json.meshes![0]!.primitives.length).toBeLessThanOrEqual(PREVIEW_PARTS_MAX);
        expect(of('level_0')).toHaveLength(12_000);
        expect(list).toMatchObject({ materialsUnnamed: 500, shown: { triangles: 12_000 } });
        expect(list.materials).toHaveLength(500);
        // Every one of them has its name; those of the gathered parts are said to be drawn without theirs.
        expect(list.shown).toMatchObject({ materialsPlainer: 0, materialsGathered: 1_000 - (PREVIEW_PARTS_MAX - 1) });
        expect(isSimplified(list)).toBe(true);
    });
    it('a material that is on a large part and on a small one is counted when the small one is drawn without it', async () => {
        const g = new Glb();
        const points = g.floats(box().points.flat(), 'VEC3', true);
        const corners = [12, 1].map((n) => g.corners(box().triangles.slice(0, n).flat()));
        // The same two hundred materials at both levels: every one of them is still on a part of the first.
        for (const level of [0, 1]) {
            g.meshes.push({ name: `Many_LOD${level}`, primitives: Array.from({ length: 200 }, (_, material) => ({ attributes: { POSITION: points }, indices: corners[level], material })) });
            g.node(`Many_LOD${level}`, level);
        }
        const { list, json, of } = await shown(g.bytes({ materials: Array.from({ length: 200 }, (_, i) => ({ name: `m${i}` })) }));
        expect([of('level_0').length, of('level_1').length]).toEqual([2_400, 200]);
        const bare = json.meshes!.find((m) => m.name === 'level_1')!.primitives.filter((p) => p.material === undefined);
        expect(bare).toHaveLength(1);
        const without = json.accessors![bare[0]!.indices!]!.count / 3;
        expect(without).toBe(400 - (PREVIEW_PARTS_MAX - 2));
        expect(list.shown).toMatchObject({ triangles: 2_600, materialsPlainer: 0, materialsGathered: without });
        expect(isSimplified(list)).toBe(true);
    });
    it('a crowded model of three levels loses no triangle of any of them, however its smallest parts are gathered', async () => {
        const g = new Glb();
        const points = g.floats(box().points.flat(), 'VEC3', true);
        // The first level's parts are the smallest: they are gathered first, and the last level has some to gather too.
        const corners = [1, 12, 12].map((n) => g.corners(box().triangles.slice(0, n).flat()));
        for (const level of [0, 1, 2]) {
            g.meshes.push({ name: `Many_LOD${level}`, primitives: Array.from({ length: 150 }, (_, i) => ({ attributes: { POSITION: points }, indices: corners[level], material: level * 150 + i })) });
            g.node(`Many_LOD${level}`, level);
        }
        const { list, json, of } = await shown(g.bytes({ materials: Array.from({ length: 450 }, (_, i) => ({ name: `m${i}` })) }));
        expect(json.meshes!.reduce((n, m) => n + m.primitives.length, 0)).toBeLessThanOrEqual(PREVIEW_PARTS_MAX);
        expect([0, 1, 2].map((level) => of(`level_${level}`).length)).toEqual([150, 1_800, 1_800]);
        expect(list.shown.triangles).toBe(3_750);
    });
    it('an effect three.js would need more for is left out and counted; one it draws by itself is written again', async () => {
        const glass = { extensions: { KHR_materials_transmission: { transmissionFactor: 1 }, KHR_materials_emissive_strength: { emissiveStrength: 4 } } };
        const { list, json } = await shown(crateGlb({ material: glass, document: { extensionsUsed: ['KHR_materials_transmission', 'KHR_materials_emissive_strength'] } }));
        expect(list.shown.materialsPlainer).toBe(1);
        expect(json.materials![0]!.extensions).toEqual({ KHR_materials_emissive_strength: { emissiveStrength: 4 } });
    });
});

describe('what is in the file and not in the picture', () => {
    it('parts made of lines or points are not drawn, and are counted as often as they stand', async () => {
        const wires = (g: Glb) => {
            const mesh = g.mesh(box([3, 0, 0], [4, 9, 1]), 'Wires', { primitive: { mode: 1 } });
            g.meshes.push({ name: 'Dust', primitives: [{ attributes: { POSITION: (g.meshes[mesh]!.primitives as Array<{ attributes: { POSITION: number } }>)[0]!.attributes.POSITION }, mode: 0 }] });
            g.node('Wires', mesh);
            g.node('Dust', g.meshes.length - 1, { extensions: { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: g.floats([0, 0, 0, 5, 0, 0, 9, 0, 0], 'VEC3') } } } });
        };
        const { list, of } = await shown(crateGlb({ also: wires, document: { extensionsUsed: ['EXT_mesh_gpu_instancing'] } }));
        // The crate alone is measured and drawn: the wires reach nine metres up, and are in no figure.
        expect(list.levels).toMatchObject([{ triangles: 12, bounds: { low: [-0.5, 0, -0.5], high: [0.5, 1, 0.5] } }]);
        expect(of('level_0')).toHaveLength(12);
        expect(list.shown).toMatchObject({ triangles: 24, partsNotDrawn: 4 });
        expect(isSimplified(list)).toBe(true);
        expect((await shown(crateGlb())).list.shown).toMatchObject({ materialsGathered: 0, partsNotDrawn: 0, animations: 0, shapes: 0 });
    });
    it('animations and the shapes a mesh can change into are counted: it is shown at rest', async () => {
        const animations: unknown[] = [];
        const moving = (g: Glb, crate: number) => {
            const part = (g.meshes[0]!.primitives as Array<Record<string, unknown> & { attributes: { POSITION: number } }>)[0]!;
            const points = g.accessors[part.attributes.POSITION]!.count as number;
            part.targets = [{ POSITION: g.floats(Array.from({ length: points * 3 }, (_, i) => (i % 3 === 1 ? 5 : 0)), 'VEC3', true) }];
            g.meshes[0]!.weights = [1];
            for (const height of [1, 2]) animations.push({ samplers: [{ input: g.floats([0, 1], 'SCALAR', true), output: g.floats([0, 0, 0, 0, height, 0], 'VEC3') }], channels: [{ sampler: 0, target: { node: crate, path: 'translation' } }] });
        };
        const { list, json } = await shown(crateGlb({ also: moving, document: { animations } }));
        expect(list.shown).toMatchObject({ triangles: 24, animations: 2, shapes: 1 });
        expect(isSimplified(list)).toBe(true);
        // As it stands with nothing playing and nothing changed.
        expect(list.levels).toMatchObject([{ bounds: { low: [-0.5, 0, -0.5], high: [0.5, 1, 0.5] } }]);
        expect([json.animations, json.meshes!.flatMap((m) => m.primitives.flatMap((p) => p.targets ?? []))]).toEqual([undefined, []]);
    });
});

describe('fewer triangles', () => {
    it('two million triangles become at most two hundred thousand, over the same ground', async () => {
        const { list, of } = await shown(groundGlb(1_000));
        expect(list.levels).toMatchObject([{ triangles: 2_000_000 }]);
        expect(list.shown.triangles).toBeLessThanOrEqual(PREVIEW_TRIANGLES_MAX);
        expect(list.shown.triangles).toBeGreaterThan(PREVIEW_TRIANGLES_MAX / 20);
        expect(isSimplified(list)).toBe(true);
        const [low, high] = [list.levels[0]!.bounds.low, list.levels[0]!.bounds.high];
        expect([low[0], low[2], high[0], high[2]].map((n) => Math.round(n * 10) / 10)).toEqual([-5, -5, 5, 5]);
        expect(of('level_0')).toHaveLength(list.shown.triangles);
    }, 120_000);
    it('the size said is the author’s file’s own, whatever thin mast the smaller copy lost', async () => {
        const g = new Glb();
        // A million single leaves, and one of them hair-thin and twenty metres up.
        const [rows, side] = [1_000, 0.004];
        const points = new Float32Array(rows * rows * 9);
        for (let i = 0; i < rows * rows; i++) {
            const [x, y, z] = [(i % rows) / 100 - 5, (i % 7) / 10, Math.floor(i / rows) / 100 - 5];
            points.set(i === 4 ? [0, 0, 0, 0.001, 0, 0, 0, 20, 0] : [x, y, z, x + side, y, z, x, y + side, z], i * 9);
        }
        g.accessors.push({ bufferView: g.view(Buffer.from(points.buffer)), componentType: 5126, count: points.length / 3, type: 'VEC3', min: [-5, 0, -5], max: [4.994, 20, 4.99] });
        g.meshes.push({ name: 'Tree', primitives: [{ attributes: { POSITION: 0 } }] });
        g.node('Tree', 0);
        const { list } = await shown(g.bytes());
        expect(isSimplified(list)).toBe(true);
        expect(list.levels[0]!.bounds.high.map((n) => Math.round(n * 1000) / 1000)).toEqual([4.994, 20, 4.99]);
    }, 120_000);
    it('what stands very often beside a lot of large things is shown standing fewer times, and never not at all', async () => {
        const g = new Glb();
        const side = 60;
        const ground = { points: Array.from({ length: (side + 1) ** 2 }, (_, i) => [(i % (side + 1)) / 6, Math.sin(i) / 4, Math.floor(i / (side + 1)) / 6] as [number, number, number]), triangles: Array.from({ length: side * side }, (_, i) => i + Math.floor(i / side)).flatMap((a) => [[a, a + side + 1, a + 1], [a + 1, a + side + 1, a + side + 2]] as const) };
        const [points, corners] = [g.floats(ground.points.flat(), 'VEC3', true), g.corners(ground.triangles.flat())];
        for (let i = 0; i < 200; i++) {
            g.meshes.push({ name: `Rock ${i}`, primitives: [{ attributes: { POSITION: points }, indices: corners }] });
            g.node(`Rock ${i}`, i, { translation: [i * 10, 0, 0] });
        }
        const blade = g.mesh({ points: [[0, 0, 0], [0.1, 0, 0], [0, 1, 0]], triangles: [[0, 1, 2]] });
        g.meshes[blade]!.name = 'Blade';
        const places = g.floats(Array.from({ length: 3_000 }, (_, i) => [0, 0, -100 - i]).flat(), 'VEC3');
        g.node('Grass', blade, { extensions: { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: places } } } });
        const { list, of } = await shown(g.bytes({ extensionsUsed: ['EXT_mesh_gpu_instancing'] }));
        const far = of('level_0').filter((t) => t.at[0]![2]! < -50).map((t) => t.at[0]![2]!);
        expect(far.length).toBeGreaterThan(100);
        // From all over it, and not the first of them.
        expect([Math.max(...far) > -200, Math.min(...far) < -3_000]).toEqual([true, true]);
        expect(list.levels[0]!.bounds.low[2]).toBeCloseTo(-3_099, 1);
        expect(list.shown.triangles).toBeLessThanOrEqual(PREVIEW_TRIANGLES_MAX);
    }, 120_000);
    it('a small part keeps all of its own, and the large ones share what is left', () => {
        expect(capFor([10, 20, 30], 100)).toBe(Infinity);
        expect(capFor([10, 500, 700], 210)).toBe(100);
        expect(capFor([5, 5], 4)).toBe(2);
        for (const [sizes, max] of [[[10, 500, 700], 210], [[1, 1, 1], 2], [[7, 7, 7, 1_000], 50]] as Array<[number[], number]>) {
            const cap = capFor(sizes, max);
            expect(sizes.reduce((sum, n) => sum + Math.min(n, cap), 0)).toBeLessThanOrEqual(max);
        }
    });
    it('single triangles with nothing between them are thinned out and never more than asked for', async () => {
        const loose = 5_000;
        const points = new Float32Array(loose * 9).map((_, i) => ((i * 7919) % 1000) / 10);
        const corners = Uint32Array.from({ length: loose * 3 }, (_, i) => i);
        await (await import('meshoptimizer/simplifier')).MeshoptSimplifier.ready;
        for (const most of [0, 1, 99, 4_999, 5_000]) {
            const kept = fewer(corners, points, most);
            expect([kept.length % 3, kept.length <= most * 3, kept.every((c) => c < loose * 3)]).toEqual([0, true, true]);
            if (most > 0) expect(kept.length).toBeGreaterThan(0);
        }
    });
    it('many small things past the bound are fewer too', async () => {
        const g = new Glb();
        const tuft = Array.from({ length: 11 * 11 }, (_, i) => [(i % 11) / 10, Math.sin(i) / 5, Math.floor(i / 11) / 10] as const);
        const mesh = g.mesh({ points: tuft, triangles: Array.from({ length: 100 }, (_, i) => i + Math.floor(i / 10)).flatMap((a) => [[a, a + 11, a + 1], [a + 1, a + 11, a + 12]] as const) });
        const places = g.floats(Array.from({ length: 4_000 }, (_, i) => [i % 200, 0, Math.floor(i / 200)]).flat(), 'VEC3');
        g.node('Grass', mesh, { extensions: { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: places } } } });
        const { list } = await shown(g.bytes({ extensionsUsed: ['EXT_mesh_gpu_instancing'] }));
        expect(list.levels[0]!.triangles).toBe(800_000);
        expect(list.shown.triangles).toBeLessThanOrEqual(PREVIEW_TRIANGLES_MAX);
        expect(list.shown.triangles).toBeGreaterThan(0);
    }, 60_000);
});

describe('its pictures', () => {
    const pictureOf = ({ folder, json }: Shown) => sharp(readFileSync(path.join(folder, json.images![0]!.uri!))).metadata();
    it('are small WebP files of their own, in proportion', async () => {
        const wide = await shown(crateGlb({ picture: encodePng(3_000, 1_500, 3, () => [200, 30, 30]) }));
        expect(await pictureOf(wide)).toMatchObject({ format: 'webp', width: PREVIEW_PICTURE_SIDE_MAX, height: PREVIEW_PICTURE_SIDE_MAX / 2 });
        expect(wide.list.shown).toMatchObject({ picturesSmaller: 1, picturesLeftOut: 0 });
        expect(isSimplified(wide.list)).toBe(true);
        const small = await shown(crateGlb({ picture: encodePng(64, 64, 3, () => [200, 30, 30]) }));
        expect(await pictureOf(small)).toMatchObject({ width: 64, height: 64 });
        expect(isSimplified(small.list)).toBe(false);
    });
    it('one that holds figures and not a colour is kept to the figure', async () => {
        const bumps = encodePng(32, 32, 3, (x, y) => [128 + x, 128 + y, 255 - x - y]);
        const { folder, json } = await shown(crateGlb({ picture: bumps, material: { pbrMetallicRoughness: {}, normalTexture: { index: 0 } } }));
        const raw = (of: Buffer) => sharp(of).removeAlpha().raw().toBuffer();
        expect(await raw(readFileSync(path.join(folder, json.images![0]!.uri!)))).toEqual(await raw(bumps));
    });
    it('one that does not open is left out, and said', async () => {
        const broken = Buffer.from(encodePng(64, 64, 3, () => [1, 2, 3]));
        broken.fill(0, broken.length - 60, broken.length - 20);
        const { list, json } = await shown(crateGlb({ picture: broken }));
        expect(list.shown.picturesLeftOut).toBe(1);
        expect(json.images).toBeUndefined();
    });
    it('two of the author’s that come to the same bytes are one file, and both materials have it', async () => {
        const picture = encodePng(64, 64, 3, () => [200, 30, 30]);
        const g = new Glb();
        const uv = { TEXCOORD_0: { type: 'VEC2' as const, of: Array.from({ length: 16 }, () => 0) } };
        g.node('Crate', g.mesh(box(), 'Crate', { attributes: uv, primitive: { material: 0 } }));
        g.node('Lid', g.mesh(box([-0.5, 1, -0.5], [0.5, 1.1, 0.5]), 'Lid', { attributes: uv, primitive: { material: 1 } }));
        const images = ['One', 'Two'].map((name) => ({ name, bufferView: g.view(picture), mimeType: 'image/png' }));
        const material = (name: string, index: number) => ({ name, pbrMetallicRoughness: { baseColorTexture: { index } } });
        const { list, json } = await shown(g.bytes({ materials: [material('Wood', 0), material('Lid', 1)], textures: [{ source: 0 }, { source: 1 }], images }));
        expect(list.files.filter((f) => f.name.endsWith('.webp'))).toHaveLength(1);
        expect(json.images).toHaveLength(1);
        expect(json.materials!.map((m) => m.pbrMetallicRoughness!.baseColorTexture !== undefined)).toEqual([true, true]);
        expect(list.shown).toMatchObject({ picturesLeftOut: 0, materialsPlainer: 0 });
    });
    it('a picture laid by a list of UVs that is not read is left off, and its material is said to be plainer', async () => {
        const fifth = (g: Glb) => {
            const part = (g.meshes[0]!.primitives as Array<{ attributes: Record<string, number> }>)[0]!;
            part.attributes.TEXCOORD_4 = g.floats(Array.from({ length: (g.accessors[part.attributes.POSITION!]!.count as number) * 2 }, () => 0), 'VEC2');
        };
        const { list, json } = await shown(crateGlb({ also: fifth, material: { pbrMetallicRoughness: { baseColorTexture: { index: 0, texCoord: 4 } } } }));
        expect(json.materials![0]!.pbrMetallicRoughness?.baseColorTexture).toBeUndefined();
        expect(list.shown.materialsPlainer).toBe(1);
        expect(isSimplified(list)).toBe(true);
    });
    it('how a picture is moved over a surface goes with it', async () => {
        const moved = { offset: [0.25, 0], scale: [2, 2] };
        const { json } = await shown(crateGlb({ material: { pbrMetallicRoughness: { baseColorTexture: { index: 0, extensions: { KHR_texture_transform: moved } } } }, document: { extensionsUsed: ['KHR_texture_transform'] } }));
        expect(json.materials![0]!.pbrMetallicRoughness!.baseColorTexture!.extensions).toEqual({ KHR_texture_transform: moved });
    });
});

it('nothing a file says of itself is said aloud by whoever reads or writes it: an extension nobody knows, by its name', async () => {
    const said: string[] = [];
    const heard = (['log', 'info', 'warn', 'error', 'debug'] as const).map((way) => jest.spyOn(console, way).mockImplementation((...words: unknown[]) => void said.push(words.map(String).join(' '))));
    try {
        const name = 'THE_AUTHORS_own_word\u001b[31m';
        const picture = encodePng(64, 64, 3, () => [200, 30, 30]);
        const g = new Glb();
        const uv = { TEXCOORD_0: { type: 'VEC2' as const, of: Array.from({ length: 16 }, () => 0) } };
        for (const material of [0, 1]) g.node(`Box${material}`, g.mesh(box([material * 2, 0, 0], [material * 2 + 1, 1, 1]), `Box${material}`, { attributes: uv, primitive: { material } }));
        // Two pictures of the same bytes too: the writer has a word for that.
        const images = [0, 1].map(() => ({ bufferView: g.view(picture), mimeType: 'image/png' }));
        const bytes = g.bytes({ extensionsUsed: [name], materials: [0, 1].map((index) => ({ name: `m${index}`, extensions: { [name]: {} }, pbrMetallicRoughness: { baseColorTexture: { index } } })), textures: [{ source: 0 }, { source: 1 }], images });
        const file = placeFor(bytes);
        expect(await showFile({ ...file, bounds: PREFILTER_BOUNDS })).toMatchObject({ ok: true });
        expect(await measureFile({ path: file.path, sha256: file.sha256, bounds: PREFILTER_BOUNDS })).toMatchObject({ ok: true });
        expect(said).toEqual([]);
    } finally {
        heard.forEach((h) => h.mockRestore());
    }
});

describe('what cannot be shown', () => {
    const reasonFor = async (bytes: Uint8Array) => {
        const file = placeFor(bytes);
        const made = await showFile({ ...file, bounds: PREFILTER_BOUNDS });
        return [made.ok || made.reason, readdirSync(file.folder)];
    };
    it.each(HOSTILE_GLBS)('%s: nothing is made of it, and the reason is the checks’ own', async (_what, bytes, reason) => {
        expect(await reasonFor(bytes())).toEqual([reason, []]);
    });
    it('a file with no triangle, one that is packed, and one whose numbers are none', async () => {
        expect(await reasonFor(packGlb({ asset: { version: '2.0' } }))).toEqual(['NOTHING_IN_IT', []]);
        const g = new Glb();
        g.node('Nowhere', g.mesh({ points: [[NaN, 0, 0], [1, 0, 0], [0, 1, 0]], triangles: [[0, 1, 2]] }));
        delete g.accessors[0]!.min;
        delete g.accessors[0]!.max;
        expect(await reasonFor(g.bytes())).toEqual(['NOTHING_IN_IT', []]);
        expect((await reasonFor(packedList('EXT_meshopt_compression', { buffer: 0, byteLength: 96, byteStride: 12, count: 8, mode: 'ATTRIBUTES' })))[0]).toBe('PACKED_NOT_READ');
    });
    it('a file that is no longer the one that was registered', async () => {
        const file = placeFor(oneBox());
        expect(await showFile({ ...file, sha256: '0'.repeat(64), bounds: PREFILTER_BOUNDS })).toEqual({ ok: false, reason: 'FILE_CHANGED' });
    });
});

it('the same file gives the same preview, byte for byte, made in the checks’ worker or here', async () => {
    const file = placeFor(crateGlb({ levels: [0, 1] }));
    const made = await showInWorker(checkWorkerScript(path.resolve('scripts/tool-host.ts')), file);
    expect(made).toEqual({ ok: true, list: (await shown(crateGlb({ levels: [0, 1] }))).list });
    expect(readdirSync(file.folder)).toHaveLength(3);
}, 60_000);
