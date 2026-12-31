/**
 * The checks of an asset's files (14.1): what is measured, by which limit it is judged, and what is said when nobody could
 * tell. Each fault is planted in a crate that passes everything, so a test fails when its own check stops looking.
 */
import raw from '@/lib/game/asset/check-limits.json';
import { CHECK_IDS } from '@/lib/game/asset/check-ids';
import { CHECK_LIMITS, checkLimits } from '@/lib/game/asset/check-limits';
import type { JudgeInput } from '@/lib/game/asset/checks/judge';
import { notMeasured } from '@/lib/game/asset/checks/facts';
import { measureGlb } from '@/lib/game/asset/checks/measure';
import { assetContentSchema, checkResultSchema } from '@/lib/game/asset/schema';
import { checkOutcome, engineVerdicts } from '@/lib/game/asset/states';
import { LICENCES } from '@/lib/game/asset/licences';
import { markerModelGlb } from '@/lib/game/marker-model';
import { encodePng } from '@/lib/png';
import { crateGlb, hardBox, judged, NO_BRIEF, OWN_WORK, type CrateOver } from '../../../helpers/asset-files';
import { box, Glb, oneBox, packedList, type Shape } from '../../../helpers/glb';

const picture = (width: number, height = width): Buffer => encodePng(width, height, 3, () => [120, 80, 40]);
const of = async (bytes: Buffer, over: Partial<JudgeInput> = {}) => {
    const { results, content } = judged(await measureGlb(bytes), over);
    results.forEach((r) => checkResultSchema.parse(r));
    assetContentSchema.parse(content);
    const one = (check: string) => results.find((r) => r.check === check);
    return { results, content, one, failed: results.filter((r) => r.verdict === 'FAIL').map((r) => r.check) };
};
const crate = (over: CrateOver = {}, judge: Partial<JudgeInput> = {}) => of(crateGlb(over), judge);
const verdictOf = (results: Awaited<ReturnType<typeof of>>['results'], profile: 'unreal-desktop-nanite' | 'unity-desktop-urp' = 'unreal-desktop-nanite') =>
    engineVerdicts({ targetProfiles: [profile], budgetClass: null, solid: false }, { solid: false, representations: [{ role: profile === 'unity-desktop-urp' ? 'engine-unity' : 'engine-unreal', format: 'glb', path: 'engine/crate.glb', bytes: 1, sha256: '0'.repeat(64) }], results, budgetClass: null })[0];

describe('a sound model', () => {
    it('passes what holds of any file, is ready for its engine, and is described as it was measured', async () => {
        const { results, content, failed } = await crate({ picture: picture(2_048) });
        expect(failed).toEqual([]);
        expect(checkOutcome(results)).toBe('CHECKED');
        expect(verdictOf(results)).toMatchObject({ ready: true, reason: null });
        expect(content).toMatchObject({
            meshes: [{ file: 'engine/crate.glb', name: 'Crate_LOD0', triangles: 12, vertices: 24, placed: 1, size: { x: 1, y: 1, z: 1 } }],
            lods: [{ level: 0, triangles: 12, meshes: ['Crate_LOD0'] }],
            collision: [{ name: 'UCX_Crate_01', vertices: 8, closed: true, convex: true }],
            materials: [{ name: 'Wood', textures: ['Crate_colour'] }],
            textures: [{ name: 'Crate_colour', use: 'BASE_COLOUR', colourSpace: 'SRGB', width: 2_048, height: 2_048 }],
        });
    });

    it('our own marker model opens clean, and says what it lacks to be a building piece', async () => {
        const { results, failed } = await of(markerModelGlb(), { assetType: 'building_piece' });
        expect(checkOutcome(results)).toBe('CHECKED');
        expect(failed).toEqual(expect.arrayContaining(['collision_parts']));
        expect(verdictOf(results)).toMatchObject({ ready: false, reason: 'CHECK_FAILED' });
    });
});

describe('what must hold of any file', () => {
    it('a model with no triangle is not assessed, and that holds it back', async () => {
        const g = new Glb();
        g.node('Nothing', null);
        for (const bytes of [g.bytes(), (() => { const h = new Glb(); h.mesh(); h.node('Elsewhere', null); return h.bytes(); })()]) {
            const { one, results } = await of(bytes);
            expect(one('has_triangles')).toMatchObject({ verdict: 'NOT_ASSESSED', reason: 'NOTHING_IN_IT', found: 0, blocks: true });
            expect(checkOutcome(results)).toBe('CHECK_FAILED');
            expect(verdictOf(results)?.reason).toBe('NOT_CHECKED');
        }
    });

    it('a number that is none is found, and named by the mesh it is in', async () => {
        const { one, results } = await crate({ also: (g) => {
            const shape = box();
            g.node('Bad', g.mesh({ ...shape, points: shape.points.map((p, i) => (i === 3 ? [NaN, 0, 0] : p)) }, 'Broken'));
            Object.assign(g.accessors.at(-2)!, { min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] });
        } });
        expect(one('finite_numbers')).toMatchObject({ verdict: 'FAIL', found: 1, about: 'Broken' });
        expect(one('validator_errors')).toMatchObject({ verdict: 'FAIL', about: 'ACCESSOR_INVALID_FLOAT' });
        expect(checkOutcome(results)).toBe('CHECK_FAILED');
    });

    it('a sound mesh that is placed where no engine has a number for it is found too, and written down', async () => {
        const { one, results, content } = await crate({ also: (g) => void g.node('Vast', g.mesh(box(), 'Vast'), { scale: [1e308, 1e308, 1e308] }) });
        expect(one('finite_numbers')).toMatchObject({ verdict: 'FAIL', found: 1, about: 'Vast' });
        expect(content.meshes.find((m) => m.name === 'Vast')).toMatchObject({ triangles: 12, size: { x: 0, y: 0, z: 0 } });
        expect(checkOutcome(results)).toBe('CHECK_FAILED');
    });

    it('two parts whose names differ only by case are refused by name, and a mesh may be called what its node is', async () => {
        const { one, results } = await crate({ also: (g) => void g.node('crate_lod0', null) });
        expect(one('names_unique')).toMatchObject({ verdict: 'FAIL', found: 1, about: 'crate_lod0', blocks: true });
        expect(checkOutcome(results)).toBe('CHECK_FAILED');
        expect((await crate()).one('names_unique')).toMatchObject({ verdict: 'PASS' });
    });

    it('a picture whose first bytes are whole and whose rest is cut off is found by opening it', async () => {
        const whole = encodePng(64, 64, 3, (x, y) => [(x * 7) % 256, (y * 13) % 256, 9]);
        const { one, results } = await crate({ picture: whole.subarray(0, whole.length >> 1) });
        expect(one('pictures_open')).toMatchObject({ verdict: 'FAIL', found: 1, about: 'Crate_colour' });
        expect(checkOutcome(results)).toBe('CHECK_FAILED');
    });

    it('triangles with no area warn above one in a thousand, and hold nothing back', async () => {
        const shape = hardBox().shape;
        const { one, results } = await crate({ also: (g) => void g.node('Slivers', g.mesh({ ...shape, triangles: [...shape.triangles, [0, 1, 1]] }, 'Slivers')) });
        expect(one('zero_size_triangles')).toMatchObject({ verdict: 'FAIL', found: 4, allowed: 0.1, unit: 'percent', blocks: false });
        expect(checkOutcome(results)).toBe('CHECKED');
    });

    it('more parts than the asset file can list is said, whether they are in one file or in two together', async () => {
        const of = async (...counts: number[]) => {
            const files = await Promise.all(counts.map(async (many, i) => ({ file: { path: `engine/part${i}.glb`, role: 'engine-unreal' as const, format: 'glb' as const }, measured: await measureGlb(crateGlb({ also: (g) => { for (let n = 0; n < many; n++) g.node(`Part${n}`, g.mesh(box(), `Part${n}`)); } })) })));
            const { results, content } = judged(files[0]!.measured, { files });
            return [content.meshes.length, results.filter((r) => r.check === 'parts_listed').map((r) => [r.file, r.verdict, r.found, r.blocks])];
        };
        expect(await of(300)).toEqual([301, []]);
        expect(await of(501)).toEqual([500, [['engine/part0.glb', 'FAIL', 502, false]]]);
        expect(await of(300, 300)).toEqual([500, [[null, 'FAIL', 602, false]]]);
    });

    it('one packed in a way nothing here opens is not read, and one that is cut open is no model', async () => {
        const packed = await of(packedList('EXT_meshopt_compression', { buffer: 0, byteLength: 4, count: 8, byteStride: 12, mode: 'ATTRIBUTES' }));
        expect(packed.one('opens')).toMatchObject({ verdict: 'NOT_ASSESSED', reason: 'PACKED_NOT_READ' });
        expect(checkOutcome(packed.results)).toBe('CHECK_FAILED');
        const broken = await of(oneBox({ bufferViews: [{ buffer: 0, byteOffset: 9_999_996, byteLength: 96 }, { buffer: 0, byteOffset: 9_999_996, byteLength: 144 }] }));
        expect(broken.one('opens')).toMatchObject({ verdict: 'FAIL', reason: 'NOT_READABLE' });
    });

    it('where it came from has to be written down: the licence, the address, and the maker where the licence asks', () => {
        const of = (over: Partial<JudgeInput['origin']>, creditAsked = false) => judged({ ok: false, reason: 'FILE_MISSING', found: null, about: null, validator: null }, { origin: { ...OWN_WORK, ...over }, creditAsked }).results.find((r) => r.check === 'origin_recorded');
        const bought = { licence: 'cc-by-4.0', sourceUrl: 'https://example.com/crate', author: 'A Maker' };
        expect(of({})).toMatchObject({ verdict: 'PASS', file: null });
        expect(of(bought, true)).toMatchObject({ verdict: 'PASS' });
        expect(of({ licence: null })).toMatchObject({ verdict: 'FAIL', reason: 'LICENCE_MISSING', blocks: true });
        expect(of({ ...bought, sourceUrl: null })).toMatchObject({ verdict: 'FAIL', reason: 'SOURCE_MISSING' });
        expect(of({ ...bought, author: null }, true)).toMatchObject({ verdict: 'FAIL', reason: 'AUTHOR_MISSING' });
        expect(LICENCES.standing('cc-by-4.0').standing).toBe('ALLOWED');
    });
});

describe('what must hold before an approval', () => {
    it('sound, with nothing to bump into: it is checked, and no engine is ready for it', async () => {
        const { results, one } = await crate({ collision: false });
        expect(checkOutcome(results)).toBe('CHECKED');
        expect(one('collision_parts')).toMatchObject({ verdict: 'FAIL', found: 0, allowed: 8, stage: 'READY' });
        expect(verdictOf(results)).toMatchObject({ ready: false, reason: 'CHECK_FAILED' });
        // A character is bumped into by a shape the engine makes.
        const character = await crate({ collision: false }, { assetType: 'character' });
        expect([character.one('collision_parts'), verdictOf(character.results)?.ready]).toEqual([undefined, true]);
    });

    it('one model for two engines gets two verdicts: levels of detail are asked for where there is no Nanite', async () => {
        const measured = await measureGlb(crateGlb());
        const { results } = judged(measured, {
            targetProfiles: ['unreal-desktop-nanite', 'unity-desktop-urp'],
            files: [
                { file: { path: 'engine/crate.glb', role: 'engine-unreal', format: 'glb' }, measured },
                { file: { path: 'engine/crate-unity.glb', role: 'engine-unity', format: 'glb' }, measured },
            ],
        });
        const said = (check: string) => results.filter((r) => r.check === check).map((r) => [r.profile, r.file, r.verdict]);
        expect(said('lod_levels')).toEqual([['unity-desktop-urp', 'engine/crate-unity.glb', 'PASS']]);
        expect(said('normals')).toEqual([['unreal-desktop-nanite', 'engine/crate.glb', 'PASS'], ['unity-desktop-urp', 'engine/crate-unity.glb', 'PASS']]);
    });

    it('levels of detail: each at most sixty in a hundred of the one before, in the same box, in one file or in several', async () => {
        const unity = (...files: Array<[string, Buffer]>) =>
            Promise.all(files.map(async ([path, bytes]) => ({ file: { path, role: 'engine-unity' as const, format: 'glb' as const }, measured: await measureGlb(bytes) }))).then((f) => judged(f[0]!.measured, { targetProfiles: ['unity-desktop-urp'], files: f }).results);
        const one = (results: Awaited<ReturnType<typeof unity>>, check: string) => results.find((r) => r.check === check);
        const good = await unity(['crate.glb', crateGlb({ levels: [0, 1] })]);
        expect(['lod_levels', 'lod_triangles', 'lod_bounds'].map((c) => one(good, c)?.verdict)).toEqual(['PASS', 'PASS', 'PASS']);
        expect(one(good, 'lod_triangles')).toMatchObject({ found: 33.333, allowed: 60 });
        const apart = await unity(['crate_LOD0.glb', crateGlb({ levels: [0] })], ['crate_LOD1.glb', crateGlb({ levels: [0], collision: false, high: [0.5, 1.5, 0.5] })]);
        expect(one(apart, 'lod_levels')).toMatchObject({ verdict: 'PASS', found: 2 });
        expect(one(apart, 'lod_triangles')).toMatchObject({ verdict: 'FAIL', found: 100 });
        expect(one(apart, 'lod_bounds')).toMatchObject({ verdict: 'FAIL', found: 50 });
    });

    it('a level that lost a limb: every figure but the way back would pass it', async () => {
        const ball = (n: number, limb: boolean): Shape => {
            const at = (a: number, b: number): readonly [number, number, number] => [Math.sin((Math.PI * a) / n) * Math.cos((2 * Math.PI * b) / n) / 2, 0.5 - Math.cos((Math.PI * a) / n) / 2, Math.sin((Math.PI * a) / n) * Math.sin((2 * Math.PI * b) / n) / 2];
            const points = Array.from({ length: (n + 1) * n }, (_, i) => at(Math.floor(i / n), i % n));
            const triangles = Array.from({ length: n * n }, (_, i) => i).flatMap((i) => { const e = Math.floor(i / n) * n + ((i + 1) % n); return [[i, e, e + n], [i, e + n, i + n]] as Array<[number, number, number]>; });
            const horn = box([-0.05, 0.4, -0.05], [0.05, 0.6, 0.05]);
            // Inside the box of the whole, so that its bounds say nothing.
            const arm = { points: horn.points.map(([x, y, z]) => [x + 0.44, y + 0.2, z + 0.44] as const), triangles: horn.triangles };
            return limb ? { points: [...points, ...arm.points], triangles: [...triangles, ...arm.triangles.map((t) => t.map((k) => k + points.length) as unknown as readonly [number, number, number])] } : { points, triangles };
        };
        const attributes = (s: Shape) => ({ NORMAL: { type: 'VEC3', of: s.points.map(() => [0, 1, 0]).flat() }, TEXCOORD_0: { type: 'VEC2', of: s.points.flatMap(([x, y]) => [x + 0.5, y / 2]) } }) as const;
        const file = (s: Shape, name: string) => { const g = new Glb(); g.node(name, g.mesh(s, name, { attributes: attributes(s) })); return g.bytes(); };
        const whole = file(ball(24, true), 'Idol');
        const judge = async (level: Shape, against: Buffer | null = whole) => {
            const files = [
                { file: { path: 'engine-unity/idol.glb', role: 'engine-unity' as const, format: 'glb' as const }, measured: await measureGlb(whole) },
                { file: { path: 'engine-unity/idol_LOD1.glb', role: 'engine-unity' as const, format: 'glb' as const }, measured: await measureGlb(file(level, 'Idol_LOD1'), against) },
            ];
            const { results } = judged(files[0]!.measured, { targetProfiles: ['unity-desktop-urp'], files });
            results.forEach((x) => checkResultSchema.parse(x));
            return (check: string) => results.find((x) => x.check === check);
        };
        const kept = await judge(ball(16, true));
        expect(['lod_levels', 'lod_triangles', 'lod_bounds', 'lod_smallest', 'lod_drift'].map((c) => kept(c)?.verdict)).toEqual(['PASS', 'PASS', 'PASS', 'PASS', 'PASS']);
        const lost = await judge(ball(16, false));
        expect(['lod_levels', 'lod_triangles', 'lod_bounds', 'lod_smallest'].map((c) => lost(c)?.verdict)).toEqual(['PASS', 'PASS', 'PASS', 'PASS']);
        expect(lost('lod_drift')).toMatchObject({ verdict: 'FAIL', allowed: 1, unit: 'percent', about: 'Idol_LOD1', blocks: true });
        // With no model beside it nobody compared anything, which is not the same as nothing being wrong.
        expect((await judge(ball(16, true), null))('lod_drift')).toMatchObject({ verdict: 'NOT_ASSESSED', reason: 'NOT_COMPARED', blocks: true });
    });

    it('a model too small to take triangles from needs no other level, and that is said; a level next to nothing is warned about', async () => {
        const unity = async (over: CrateOver) => {
            const measured = await measureGlb(crateGlb(over));
            const { results } = judged(measured, { targetProfiles: ['unity-desktop-urp'], files: [{ file: { path: 'crate.glb', role: 'engine-unity', format: 'glb' }, measured }] });
            return (check: string) => results.find((x) => x.check === check);
        };
        expect((await unity({}))('lod_levels')).toMatchObject({ verdict: 'PASS', reason: 'TOO_SMALL_TO_REDUCE', found: 1, allowed: 2 });
        const boxes = (n: number) => (g: Glb) => { for (let i = 0; i < n; i++) g.node(`Box${i}`, g.mesh(box(), `Box${i}`)); };
        // 108 triangles: 60 % of them are not one more than the 64 that a step of two may come down to, and Blender makes none.
        expect((await unity({ also: boxes(8) }))('lod_levels')).toMatchObject({ verdict: 'PASS', reason: 'TOO_SMALL_TO_REDUCE' });
        expect((await unity({ also: boxes(9) }))('lod_levels')).toMatchObject({ verdict: 'FAIL', reason: null, found: 1, allowed: 2 });
        expect((await unity({ levels: [0, 1] }))('lod_smallest')).toMatchObject({ verdict: 'FAIL', found: 4, allowed: 64, about: 'Crate_LOD1', blocks: false });
    });

    it.each<[string, CrateOver, string, Record<string, unknown>]>([
        ['normals', { also: (g) => void g.node('Bare', g.mesh(box(), 'Bare')) }, 'normals', { found: 1, about: 'Bare', blocks: true }],
        ['UVs', { also: (g) => void g.node('Bare', g.mesh(box(), 'Bare')) }, 'uvs', { about: 'Bare', blocks: true }],
        ['tangents under a normal map', { material: { normalTexture: { index: 0 } } }, 'tangents', { about: 'Crate_LOD0', blocks: true }],
        ['its outside: it is inside out', { also: (g) => void g.node('Out', g.mesh({ ...box(), triangles: box().triangles.map(([a, b, c]) => [a, c, b] as const) }, 'Out')) }, 'reversed_faces', { found: 1, about: 'Out', blocks: true }],
        ['one face the right way round', { also: (g) => void g.node('Turned', g.mesh({ ...box(), triangles: box().triangles.map(([a, b, c], i) => (i === 5 ? [a, c, b] : [a, b, c]) as [number, number, number]) }, 'Turned')) }, 'reversed_faces', { found: 1, about: 'Turned' }],
        ['a side of its picture that is a power of two', { picture: picture(500, 512) }, 'texture_power_of_two', { about: 'Crate_colour', blocks: true }],
        ['room in its picture’s bound', { picture: picture(4_096, 4) }, 'texture_side', { found: 4_096, allowed: 2_048 }],
        ['a picture of its own for its figures', { material: { occlusionTexture: { index: 0 } } }, 'colour_space', { found: 1, about: 'Crate_colour', blocks: true }],
        ['three channels', { picture: encodePng(512, 512, 1, () => [9]) }, 'texture_channels', { about: 'Crate_colour' }],
        ['its place over its origin', { low: [0, 0, 0], high: [1, 1, 1] }, 'pivot', { found: 0.5, allowed: 0.01, unit: 'metre', blocks: false }],
        ['pixels a metre', { picture: picture(64) }, 'texel_density', { found: 17.92, allowed: 512, blocks: false }],
        ['a shape without a hole', { collision: false, also: (g) => void g.node('UCX_Crate_01', g.mesh({ ...box(), triangles: box().triangles.slice(1) }, 'UCX_Crate_01')) }, 'collision_closed', { found: 1, about: 'UCX_Crate_01' }],
    ])('a model that lacks %s says so', async (_what, over, check, expected) => {
        const { one } = await crate(over);
        expect(one(check)).toMatchObject({ verdict: 'FAIL', ...expected });
    });

    it('a picture that is cut at its edge is held to its range, and one that repeats is a tile', async () => {
        const wide = (g: Glb) => {
            const b = hardBox();
            g.node('Wide', g.mesh(b.shape, 'Wide', { attributes: { NORMAL: { type: 'VEC3', of: b.normals }, TEXCOORD_0: { type: 'VEC2', of: b.uvs.map((n) => n * 4) } }, primitive: { material: 0 } }));
        };
        expect((await crate({ also: wide })).one('uv_range')).toMatchObject({ verdict: 'PASS' });
        expect((await crate({ also: wide, document: { samplers: [{ wrapS: 33071, wrapT: 33071 }], textures: [{ source: 0, sampler: 0 }] } })).one('uv_range')).toMatchObject({ verdict: 'FAIL', about: 'Wide', blocks: false });
    });

    it('lightmap UVs are held to no overlap and a margin of two pixels, warn, and say when there are none', async () => {
        const second = (uvs: (own: number[]) => number[]) => (g: Glb) => {
            const b = hardBox();
            g.node('Lit', g.mesh(b.shape, 'Lit', { attributes: { NORMAL: { type: 'VEC3', of: b.normals }, TEXCOORD_0: { type: 'VEC2', of: b.uvs }, TEXCOORD_1: { type: 'VEC2', of: uvs(b.uvs) } } }));
        };
        const good = await crate({ also: second((u) => u) });
        expect([good.one('lightmap_overlap')?.verdict, good.one('lightmap_gutter')?.verdict]).toEqual(['PASS', 'PASS']);
        const piled = await crate({ also: second((u) => u.map((_, i) => u[i % 8]!)) });
        expect(piled.one('lightmap_overlap')).toMatchObject({ verdict: 'FAIL', found: 100, allowed: 0.2, unit: 'percent', about: 'Lit', blocks: false });
        expect((await crate()).one('lightmap_overlap')).toMatchObject({ verdict: 'NOT_ASSESSED', reason: 'NO_SECOND_UVS' });
    });

    it('only what is marked as solid has to be closed: a half-open box fails, and a flag of cloth is not assessed', async () => {
        const b = hardBox();
        const open = (g: Glb) => void g.node('Open', g.mesh({ ...b.shape, triangles: b.shape.triangles.slice(2) }, 'Open', { attributes: { NORMAL: { type: 'VEC3', of: b.normals }, TEXCOORD_0: { type: 'VEC2', of: b.uvs } } }));
        const solid = await crate({ also: open }, { solid: true });
        expect(solid.one('open_edges')).toMatchObject({ verdict: 'FAIL', found: 4, allowed: 0, about: 'Open', blocks: true });
        expect(verdictOf(solid.results)).toMatchObject({ ready: false, reason: 'CHECK_FAILED' });
        const cloth = await crate({ also: open });
        expect(cloth.one('open_edges')).toMatchObject({ verdict: 'NOT_ASSESSED', reason: 'NOT_MARKED_SOLID', found: 4, blocks: false });
        expect(verdictOf(cloth.results)?.ready).toBe(true);
        expect((await crate({}, { solid: true })).one('open_edges')).toMatchObject({ verdict: 'PASS', found: 0 });
        // Closed, and with nothing between its two sides: a card is a card, and no solid thing.
        const card = (g: Glb) => void g.node('Card', g.mesh({ points: [[0, 0, 0], [1, 0, 0], [0.3, 1, 0]], triangles: [[0, 1, 2], [2, 1, 0]] }, 'Card'));
        expect((await crate({ also: card })).one('reversed_faces')).toMatchObject({ verdict: 'PASS' });
        expect((await crate({ also: card }, { solid: true })).one('reversed_faces')).toMatchObject({ verdict: 'FAIL', found: 1, about: 'Card' });
    });

    it('an unwrap that made nothing is no map; one that lies on itself fails where it was made here, and an artist’s own does not', async () => {
        const mapped = (uvs: (own: number[]) => number[]) => (g: Glb) => {
            const b = hardBox();
            g.node('Mapped', g.mesh(b.shape, 'Mapped', { attributes: { NORMAL: { type: 'VEC3', of: b.normals }, TEXCOORD_0: { type: 'VEC2', of: uvs(b.uvs) } }, primitive: { material: 0 } }));
        };
        expect((await crate({ also: mapped((u) => u.map(() => 0)) })).one('uvs')).toMatchObject({ verdict: 'FAIL', found: 1, about: 'Mapped', blocks: true });
        const piled = mapped((u) => u.map((_, i) => u[i % 8]!));
        const made = await crate({ also: piled }, { unwrapped: true });
        expect(made.one('uv_overlap')).toMatchObject({ verdict: 'FAIL', found: 100, allowed: 0.2, about: 'Mapped', blocks: true });
        expect(verdictOf(made.results)?.ready).toBe(false);
        const came = await crate({ also: piled });
        expect(came.one('uv_overlap')).toMatchObject({ verdict: 'NOT_ASSESSED', reason: 'UVS_NOT_MADE_HERE', blocks: false });
        expect(verdictOf(came.results)?.ready).toBe(true);
        expect((await crate({}, { unwrapped: true })).one('uv_overlap')).toMatchObject({ verdict: 'PASS', found: 0 });
        // Two parts, each sound alone, on the same place of the one square they were laid out in; an artist's have a picture each.
        const second = mapped((u) => u);
        expect((await crate({ also: second }, { unwrapped: true })).one('uv_overlap')).toMatchObject({ verdict: 'FAIL', found: 50, about: 'Mapped', blocks: true });
        expect((await crate({ also: second })).one('uv_overlap')).toMatchObject({ verdict: 'NOT_ASSESSED', found: 0 });
        expect((await crate({ also: mapped((u) => u.map((n) => n + 2)) }, { unwrapped: true })).one('uv_overlap')).toMatchObject({ verdict: 'PASS', found: 0 });
    });

    it('collision: at most eight parts of a hundred and twenty-four triangles, each one closed and with no hollow in it', async () => {
        const parts = await crate({ collision: false, also: (g) => { for (let i = 0; i < 9; i++) g.node(`UCX_Crate_0${i}`, g.mesh(box(), `Part${i}`)); } });
        expect(parts.one('collision_parts')).toMatchObject({ verdict: 'FAIL', found: 9 });
        // An L, seen from above: closed, and hollow at its corner.
        const outline = [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]] as const;
        const points = [0, 1].flatMap((y) => outline.map(([x, z]) => [x, y, z] as const));
        const cap = [[0, 1, 2], [0, 2, 3], [0, 3, 5], [3, 4, 5]] as const;
        const triangles = [...cap.map(([a, b, c]) => [a, b, c] as const), ...cap.map(([a, b, c]) => [a + 6, c + 6, b + 6] as const), ...outline.flatMap((_, i) => { const n = (i + 1) % 6; return [[i, i + 6, n + 6], [i, n + 6, n]] as const; })];
        const hollow = await crate({ collision: false, also: (g) => void g.node('UCX_Crate_01', g.mesh({ points, triangles }, 'L')) });
        expect(hollow.one('collision_closed')).toMatchObject({ verdict: 'PASS' });
        expect(hollow.one('collision_convex')).toMatchObject({ verdict: 'FAIL', found: 1, about: 'UCX_Crate_01' });
        // The same, with each point written once before in a copy that no triangle uses.
        const twice = triangles.map(([a, b, c]) => [a + points.length, b + points.length, c + points.length] as const);
        const spare = await crate({ collision: false, also: (g) => void g.node('UCX_Crate_01', g.mesh({ points: [...points, ...points], triangles: twice }, 'L')) });
        expect(spare.one('collision_convex')).toMatchObject({ verdict: 'FAIL', found: 1 });
    });

    /** Points on a ball, closed and with no hollow: 2 * points - 4 triangles. */
    const ball = (rings: number, around: number, size = 0.5): Shape => {
        const points: Array<readonly [number, number, number]> = [[0, size, 0]];
        for (let r = 1; r <= rings; r++)
            for (let i = 0; i < around; i++) {
                const [up, turn] = [(Math.PI * r) / (rings + 1), (2 * Math.PI * i) / around];
                points.push([size * Math.sin(up) * Math.cos(turn), size * Math.cos(up), size * Math.sin(up) * Math.sin(turn)]);
            }
        points.push([0, -size, 0]);
        const [at, last] = [(r: number, i: number) => 1 + r * around + (i % around), points.length - 1];
        const triangles: Array<readonly [number, number, number]> = [];
        for (let i = 0; i < around; i++) {
            triangles.push([0, at(0, i + 1), at(0, i)], [last, at(rings - 1, i), at(rings - 1, i + 1)]);
            for (let r = 0; r + 1 < rings; r++) triangles.push([at(r, i), at(r, i + 1), at(r + 1, i + 1)], [at(r, i), at(r + 1, i + 1), at(r + 1, i)]);
        }
        return { points, triangles };
    };
    const shape = (s: Shape) => crate({ collision: false, also: (g) => void g.node('UCX_Crate_01', g.mesh(s, 'Ball')) });

    it('collision: a hundred and twenty-four triangles are taken, and two more are not', async () => {
        const taken = await shape(ball(1, 62));
        expect(taken.one('collision_triangles')).toMatchObject({ verdict: 'PASS', found: 124, allowed: 124 });
        expect(['collision_closed', 'collision_convex'].map((c) => taken.one(c)?.verdict)).toEqual(['PASS', 'PASS']);
        expect((await shape(ball(1, 63))).one('collision_triangles')).toMatchObject({ verdict: 'FAIL', found: 126, allowed: 124, about: 'UCX_Crate_01' });
    });

    it('collision: a dent of a hundredth of a per cent of its size is the rounding of a file, and a deeper one is a hollow', async () => {
        const dented = (by: number) => {
            const { points, triangles } = ball(3, 8);
            // One point of the middle ring, drawn in behind the four around it.
            return shape({ points: points.map((p, i) => (i === 9 ? [p[0] * by, p[1], p[2] * by] as const : p)), triangles });
        };
        expect((await shape(ball(3, 8))).one('collision_convex')?.verdict).toBe('PASS');
        expect((await dented(0.6)).one('collision_convex')).toMatchObject({ verdict: 'FAIL', found: 1 });
    });

    it('collision: one that takes up more than half as much room again warns, and holds nothing back', async () => {
        const wide = (by: number) => crate({ collision: false, also: (g) => void g.node('UCX_Crate_01', g.mesh(box([-by / 2, 0, -0.5], [by / 2, 1, 0.5]), 'Wide')) });
        expect((await wide(1.5)).one('collision_volume')).toMatchObject({ verdict: 'PASS', allowed: 150 });
        expect((await wide(1.6)).one('collision_volume')).toMatchObject({ verdict: 'FAIL', found: 160, blocks: false });
        // A model that is not closed has no volume to hold it against.
        const open = await crate({ collision: false, also: (g) => { g.node('UCX_Crate_01', g.mesh(box(), 'Shape')); g.node('Sheet', g.mesh({ ...box(), triangles: box().triangles.slice(2) }, 'Sheet')); } });
        expect(open.one('collision_volume')).toMatchObject({ verdict: 'NOT_ASSESSED', reason: 'NOT_CLOSED', blocks: false });
    });

    it('a file with nothing in it but a collision shape shows no model, and nothing passes', async () => {
        const g = new Glb();
        g.node('UCX_Crate_00', g.mesh(box(), 'Shape'));
        const { one, results } = await of(g.bytes());
        expect(one('has_triangles')).toMatchObject({ verdict: 'NOT_ASSESSED', reason: 'NOTHING_IN_IT' });
        expect(checkOutcome(results)).toBe('CHECK_FAILED');
        expect(verdictOf(results)).toMatchObject({ ready: false });
    });

    it('a file made beside a GLB has that GLB’s figures, is as ready as it is, and says that nobody saw it stand in its engine', async () => {
        const measured = await measureGlb(crateGlb());
        const glb = { file: { path: 'engine-unity/crate.glb', role: 'engine-unity' as const, format: 'glb' as const }, measured };
        const [fbx, picture] = [
            { path: 'engine-unity/crate.fbx', role: 'engine-unity' as const, format: 'fbx' as const },
            { path: 'engine-unity/T_Crate_BC.png', role: 'engine-unity' as const, format: 'png' as const },
        ];
        const nothing = notMeasured('FORMAT_NOT_READ');
        const model = { is: 'MODEL' as const, file: fbx.path, sha256: 'a'.repeat(64), glb: glb.file.path, triangles: 24, axes: 'UNCONFIRMED' as const };
        const colour = { is: 'PICTURE' as const, file: picture.path, sha256: 'b'.repeat(64), glb: glb.file.path, map: 'BASE_COLOUR' as const, colourSpace: 'SRGB' as const, green: null };
        const said = (files: JudgeInput['files']) => {
            const { results } = judged(measured, { targetProfiles: ['unity-desktop-urp'], files });
            results.forEach((r) => checkResultSchema.parse(r));
            return { of: (file: string) => results.filter((r) => r.file === file).map((r) => [r.check, r.verdict, r.reason]), outcome: checkOutcome(results), blocked: results.filter((r) => r.blocks && r.verdict !== 'PASS').map((r) => [r.check, r.file]) };
        };
        // Twelve triangles of the crate and twelve of its shape.
        const good = said([glb, { file: fbx, measured: nothing, beside: model }, { file: picture, measured: nothing, beside: colour }]);
        expect(good.of(fbx.path)).toEqual([['opens', 'PASS', 'MEASURED_AS_GLB'], ['figures_of_glb', 'PASS', 'MEASURED_AS_GLB'], ['root_transform', 'NOT_ASSESSED', 'AXES_UNCONFIRMED']]);
        expect(good.of(picture.path)).toEqual([['opens', 'PASS', 'MEASURED_AS_GLB'], ['figures_of_glb', 'PASS', 'MEASURED_AS_GLB']]);
        expect([good.outcome, good.blocked]).toEqual(['CHECKED', []]);
        // Another number of triangles is another model.
        expect(said([glb, { file: fbx, measured: nothing, beside: { ...model, triangles: 12 } }]).blocked).toEqual([['figures_of_glb', fbx.path]]);
        // Without its GLB it is an FBX like any other, and those are not read.
        expect(said([{ file: fbx, measured: nothing, beside: model }]).outcome).toBe('CHECK_FAILED');
        expect(said([glb, { file: fbx, measured: nothing }])).toMatchObject({ outcome: 'CHECK_FAILED', blocked: expect.arrayContaining([['opens', fbx.path]]) });
    });

    it('a skin: at most four bones a point, and what they pull adds up to one', async () => {
        const skinned = (weights: readonly number[], more: readonly number[] = []) => {
            const g = new Glb();
            const b = hardBox();
            const four = (w: readonly number[]) => Array.from({ length: 24 }, () => w).flat();
            const joints = () => {
                g.accessors.push({ bufferView: g.view(Buffer.alloc(24 * 4)), componentType: 5121, count: 24, type: 'VEC4' });
                return g.accessors.length - 1;
            };
            const mesh = g.mesh(b.shape, 'Body', { attributes: { NORMAL: { type: 'VEC3', of: b.normals }, TEXCOORD_0: { type: 'VEC2', of: b.uvs }, WEIGHTS_0: { type: 'VEC4', of: four(weights) }, ...(more.length ? { WEIGHTS_1: { type: 'VEC4', of: four(more) } } : {}) } });
            const primitive = (g.meshes[mesh]!.primitives as Array<{ attributes: Record<string, number> }>)[0]!;
            primitive.attributes.JOINTS_0 = joints();
            if (more.length) primitive.attributes.JOINTS_1 = joints();
            const bone = g.node('Bone', null, { scale: [2, 2, 2] });
            g.node('Body', mesh, { skin: 0, translation: [50, 0, 0] });
            return of(g.bytes({ skins: [{ joints: [bone] }] }), { assetType: 'character' });
        };
        const good = await skinned([0.5, 0.5, 0, 0]);
        expect([good.one('skin_influences'), good.one('skin_weights')]).toEqual([expect.objectContaining({ verdict: 'PASS', found: 2 }), expect.objectContaining({ verdict: 'PASS' })]);
        // It stands where its bones are, whatever its own node says.
        expect(good.content.meshes[0]).toMatchObject({ size: { x: 2, y: 2, z: 2 } });
        expect(good.one('pivot')).toMatchObject({ verdict: 'PASS' });
        expect((await skinned([0.2, 0.2, 0.2, 0.2], [0.2, 0, 0, 0])).one('skin_influences')).toMatchObject({ verdict: 'FAIL', found: 5, allowed: 4, about: 'Body' });
        expect((await skinned([0.5, 0.4, 0, 0])).one('skin_weights')).toMatchObject({ verdict: 'FAIL', found: 0.1 });
        const endless = await skinned([Infinity, 0, 0, 0]);
        expect([endless.one('skin_weights')?.verdict, endless.one('finite_numbers')?.verdict]).toEqual(['FAIL', 'FAIL']);
    });

    it('what the entry asks for takes the place of the limit: its height, its triangles and its picture’s side', async () => {
        const asks = (over: Record<string, number>) => crate({}, { brief: { ...NO_BRIEF, ...over } });
        expect((await asks({ height_metres: 1.05 })).one('height')).toMatchObject({ verdict: 'PASS', found: 1, allowed: 1.05, blocks: true });
        expect((await asks({ height_metres: 2 })).one('height')).toMatchObject({ verdict: 'FAIL', blocks: true });
        expect((await asks({ triangle_limit: 12 })).one('triangles')).toMatchObject({ verdict: 'PASS', found: 12, allowed: 12 });
        expect((await asks({ triangle_limit: 11 })).one('triangles')).toMatchObject({ verdict: 'FAIL', blocks: true });
        expect((await asks({ texture_pixels: 256 })).one('texture_side')).toMatchObject({ verdict: 'FAIL', allowed: 256 });
    });

    it('a limit nobody set, and a figure nobody asked for, warn and hold nothing back; so does what only a tool can find out', async () => {
        for (const budgetClass of [null, 'prop.medium']) {
            const { one, results } = await crate({}, { budgetClass });
            expect(one('triangles')).toMatchObject({ verdict: 'NOT_ASSESSED', reason: 'NO_LIMIT_SET', found: 12, blocks: false });
            expect(one('height')).toMatchObject({ verdict: 'NOT_ASSESSED', reason: 'NOT_IN_THE_BRIEF', blocks: false });
            expect(['root_transform', 'round_trip'].map((c) => one(c))).toEqual([expect.objectContaining({ stage: 'TOOL', reason: 'NOT_CHECKED_HERE', blocks: false }), expect.objectContaining({ stage: 'TOOL', blocks: false })]);
            expect(verdictOf(results)?.ready).toBe(true);
        }
    });

    it('a file that could not be read leaves its engine unready, and says why', () => {
        const { results } = judged({ ok: false, reason: 'TOO_MUCH_MEMORY', found: null, about: null, validator: null });
        expect(results.filter((r) => r.stage !== 'SOURCE')).toEqual([expect.objectContaining({ check: 'normals', verdict: 'NOT_ASSESSED', reason: 'TOO_MUCH_MEMORY', blocks: true })]);
        expect([checkOutcome(results), verdictOf(results)?.reason]).toEqual(['CHECK_FAILED', 'NOT_CHECKED']);
    });
});

describe('the file of limits', () => {
    const file = structuredClone(raw);
    const withRow = (over: Record<string, unknown>, check = 'pivot') => ({ ...file, limits: file.limits.map((l) => (l.check === check ? { ...l, ...over } : l)) });

    it('has a row for every check, each with a source, and none reviewed until the owner reads it', () => {
        expect(new Set(CHECK_LIMITS.rows.map((r) => r.check))).toEqual(new Set(CHECK_IDS));
        expect(CHECK_LIMITS.rows.every((r) => r.source !== '')).toBe(true);
        expect(CHECK_LIMITS.budgetClasses).toContain('prop.medium');
    });

    it('does not load with a row that has no source, half a review, a check nobody knows, or two rows for one asset', () => {
        expect(() => checkLimits(file)).not.toThrow();
        for (const bad of [withRow({ source: '' }), withRow({ source: '   ' }), withRow({ source: undefined }), withRow({ reviewedBy: 'The owner' }), withRow({ check: 'colour' }), withRow({ profiles: null }), withRow({ note: 'x' })]) expect(() => checkLimits(bad)).toThrow();
        expect(() => checkLimits({ ...file, limits: [...file.limits, file.limits[0]] })).toThrow('two rows for one asset');
        expect(() => checkLimits({ ...file, limits: file.limits.filter((l) => l.check !== 'clips') })).toThrow('clips (row 21) has no limit');
        expect(() => checkLimits(withRow({ blocks: true }, 'round_trip'))).toThrow('holds nothing back');
    });

    it('is what the checks go by: another figure is another verdict', async () => {
        const limits = checkLimits(withRow({ value: 0 }, 'materials'));
        expect((await crate({}, { limits })).one('materials')).toMatchObject({ verdict: 'FAIL', allowed: 0 });
    });
});
