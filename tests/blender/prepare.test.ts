/**
 * MODELS MADE READY BY A REAL BLENDER, AND WHAT OUR OWN CHECKS SAY OF THEM (Phase 14.4): `npm run test:blender`. The runner's
 * own tests (`bridges/blender/tests/blender/test_prepare.py`) hold each step; here the files that come out are measured by the
 * code an approval rests on, so that the two sides are seen to agree about one file.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { preparedPath } from '@/lib/game/asset/ask';
import type { Measured } from '@/lib/game/asset/checks/facts';
import { measureGlb } from '@/lib/game/asset/checks/measure';
import { engineNames } from '@/lib/game/asset/name-rules';
import { MARKER_SIZE, MARKER_TRIANGLES, markerModelGlb } from '@/lib/game/marker-model';
import type { PreparedAsset, PreparedFile } from '@/lib/tools/adapters/blender/assets';
import { COMMANDS, type PrepareStep } from '@/lib/tools/catalogue';
import { sha256Of } from '@/lib/tools/command';
import type { Command } from '@/lib/tools/contract';
import { judged } from '../helpers/asset-files';
import { aCall, connected } from '../helpers/adapter-contract';
import { makeBlenderSubject, type BlenderSubject } from '../helpers/blender-tool';
import { Glb, type Shape } from '../helpers/glb';

jest.setTimeout(300_000);
const executable = process.env.INK_BLENDER ?? '';
if (!path.isAbsolute(executable)) throw new Error('INK_BLENDER has to name the Blender to test, by its full path');

const NORMALISE: PrepareStep = { id: 'transform.normalise', version: 1, pivot: 'BASE_CENTRE' };
const CLEAN: PrepareStep = { id: 'mesh.clean', version: 1, mergeMetres: 0.0001, normals: 'OUTWARD' };
const UVS: PrepareStep = { id: 'uv.auto', version: 1, angleDegrees: 66, margin: 0.01, where: 'ALL' };
const LODS: PrepareStep = { id: 'mesh.lods', version: 1, ratios: [0.5, 0.25] };

const open: BlenderSubject[] = [];
afterEach(async () => {
    for (const s of open.splice(0)) await s.dispose();
});
/** What came of it, and each file with its bytes, by its level. */
async function prepare(model: Buffer, steps: readonly PrepareStep[], fbx = false): Promise<{ made: PreparedAsset; files: ReadonlyMap<number, Buffer>; fbx: ReadonlyMap<string, Buffer> }> {
    let made: PreparedAsset | null = null;
    const s = await makeBlenderSubject({ real: { executable, version: '5.2.6' }, assets: { read: async () => ({ ok: true, asset: { model, pictures: new Map(), names: engineNames('thing'), engines: [{ engine: 'unity', levels: true }, { engine: 'unreal', levels: false }] } }), made: (one) => void (made = one) } });
    open.push(s);
    const call = aCall({ deadlineMs: 240_000 });
    const command = { id: 'asset.prepare', version: COMMANDS['asset.prepare'].version, args: { assetVersionId: 'version000001', sha256: sha256Of(model), steps, fbx }, plan: null } as unknown as Command;
    const seen = await s.adapter.observe(await connected(s), command, call);
    if (!seen.ok) throw new Error(`${seen.error.code} ${seen.error.detail ?? ''}`);
    const { files } = made! as PreparedAsset;
    const read = (f: PreparedFile) => readFile(path.join(s.jobsRoot, call.callId, f.jobPath));
    return {
        made: made!,
        files: new Map(await Promise.all(files.filter((f) => f.format === 'glb').map(async (f) => [f.level, await read(f)] as const))),
        fbx: new Map(await Promise.all(files.filter((f) => f.format === 'fbx').map(async (f) => [`${f.engine}-${f.level}`, await read(f)] as const))),
    };
}
/** Judged as the host judges it: every file, a level against the model it was made from. */
async function judge(files: ReadonlyMap<number, Buffer>, made: PreparedAsset, solid = true) {
    const all: Array<{ file: { path: string; role: 'engine-unity'; format: 'glb' }; measured: Measured }> = [];
    for (const [level, bytes] of files) all.push({ file: { path: preparedPath('engine-unity', 'thing', level), role: 'engine-unity', format: 'glb' }, measured: await measureGlb(bytes, level ? files.get(0)! : undefined) });
    const { results, content } = judged(all[0]!.measured, { targetProfiles: ['unity-desktop-urp'], files: all, solid, unwrapped: made.prepared.uvs === 'MADE' });
    return { content, verdict: (check: string) => [...new Set(results.filter((r) => r.check === check).map((r) => r.verdict))], bad: results.filter((r) => r.blocks && r.verdict !== 'PASS').map((r) => [r.check, r.found, r.reason]) };
}
/** An egg with a tail to one side: round, closed, and like itself in no mirror. */
function egg(n: number): Shape {
    const at = (i: number): readonly [number, number, number] => {
        const [a, b] = [(Math.PI * (Math.floor(i / n) + 1)) / n, (2 * Math.PI * (i % n)) / n];
        const wide = Math.sin(a) * (1 + 0.6 * Math.max(0, Math.cos(b)) ** 3);
        return [wide * Math.cos(b), 1.5 - Math.cos(a) * 1.5, wide * Math.sin(b) * 0.7];
    };
    const [rings, bottom, top] = [(n - 1) * n, (n - 1) * n, (n - 1) * n + 1];
    const next = (i: number) => Math.floor(i / n) * n + ((i + 1) % n);
    const triangles = Array.from({ length: rings - n }, (_, i) => i).flatMap((i) => [[i, next(i) + n, next(i)], [i, i + n, next(i) + n]] as Array<[number, number, number]>);
    for (let i = 0; i < n; i++) triangles.push([bottom, i, next(i)], [top, next(rings - n + i), rings - n + i]);
    return { points: [...Array.from({ length: rings }, (_, i) => at(i)), [0, 0, 0], [0, 3, 0]], triangles };
}
const eggGlb = (over: Record<string, unknown> = {}): Buffer => {
    const g = new Glb();
    g.node('Egg', g.mesh(egg(48), 'Egg'), over);
    return g.bytes();
};

it('the marker goes through every step with its size, its way round and its triangles; and it is too small for a level', async () => {
    const { made, files } = await prepare(markerModelGlb(), [NORMALISE, CLEAN, UVS, LODS]);
    expect(made.prepared).toEqual({ uvs: 'MADE', notMade: [{ level: 1, reason: 'TOO_SMALL' }, { level: 2, reason: 'TOO_SMALL' }] });
    const { bad, content } = await judge(files, made, false);
    expect(content.meshes).toMatchObject([{ name: 'SM_Thing', triangles: MARKER_TRIANGLES, size: MARKER_SIZE }]);
    // Nobody asked for a shape to bump into. Nothing else holds it back.
    expect(bad.filter(([check]) => check !== 'collision_parts')).toEqual([]);
});

it.each(['BOX', 'CONVEX'] as const)('with a shape to bump into (%s) and an FBX for each engine there is nothing left to hold it back', async (shape) => {
    const { made, files, fbx } = await prepare(eggGlb(), [NORMALISE, CLEAN, UVS, LODS, { id: 'mesh.collision', version: 1, shape }], true);
    const { bad, content, verdict } = await judge(files, made);
    expect(bad).toEqual([]);
    expect(content.meshes.map((m) => m.name)).toEqual(['SM_Thing_LOD0', 'SM_Thing_LOD1', 'SM_Thing_LOD2']);
    // One shape, in the file of the model itself, named for the mesh it belongs to.
    expect(content.collision).toMatchObject([{ name: 'UCX_SM_Thing_LOD0_00', closed: true, convex: true }]);
    // The box of a round thing is a good deal larger than it is, and that is said; the hull is not.
    expect(verdict('collision_volume')).toEqual([shape === 'BOX' ? 'FAIL' : 'PASS']);
    expect([...fbx.keys()]).toEqual(['unity-0', 'unity-1', 'unity-2', 'unreal-0']);
    // As many triangles as our own reader finds in the GLB beside it, the shape counted too.
    const triangles = (level: number) => content.lods.find((l) => l.level === level)!.triangles;
    const measured = await measureGlb(files.get(0)!);
    const shapes = measured.ok ? measured.facts.collision.reduce((n, c) => n + c.triangles, 0) : NaN;
    expect(made.files.filter((f) => f.format === 'fbx').map((f) => f.triangles)).toEqual([triangles(0) + shapes, triangles(1), triangles(2), triangles(0) + shapes]);
});

it('a model with levels and a camera of its own keeps the levels, and its FBX holds as much as its GLB', async () => {
    const g = new Glb();
    g.node('Egg_LOD0', g.mesh(egg(48), 'Egg'));
    g.node('Egg_LOD1', g.mesh(egg(24), 'Egg less'));
    g.node('Shot', null, { camera: 0 });
    const { made, files } = await prepare(g.bytes({ cameras: [{ type: 'perspective', perspective: { yfov: 0.8, znear: 0.1 } }] }), [NORMALISE, CLEAN, UVS, LODS], true);
    expect(made.prepared.notMade.map((l) => l.reason)).toEqual(['HAS_LEVELS', 'HAS_LEVELS']);
    const measured = await measureGlb(files.get(0)!);
    if (!measured.ok) throw new Error(measured.reason);
    expect(measured.facts.levels.map((l) => [l.level, l.meshes])).toEqual([[0, ['SM_Thing_LOD0']], [1, ['SM_Thing_LOD1']]]);
    expect(made.files.filter((f) => f.format === 'fbx').map((f) => f.triangles)).toEqual([measured.facts.triangles, measured.facts.triangles]);
});

it('a solid with enough triangles gets its levels, and they pass every check an engine asks of them', async () => {
    const { made, files } = await prepare(eggGlb(), [NORMALISE, CLEAN, UVS, LODS]);
    expect(made.prepared).toEqual({ uvs: 'MADE', notMade: [] });
    const { bad, content, verdict } = await judge(files, made);
    expect(bad.filter(([check]) => check !== 'collision_parts')).toEqual([]);
    expect(['open_edges', 'reversed_faces', 'uv_overlap', 'lod_levels', 'lod_triangles', 'lod_bounds', 'lod_drift', 'lod_smallest'].map((c) => [c, verdict(c)])).toEqual(['open_edges', 'reversed_faces', 'uv_overlap', 'lod_levels', 'lod_triangles', 'lod_bounds', 'lod_drift', 'lod_smallest'].map((c) => [c, ['PASS']]));
    const triangles = content.lods.map((l) => l.triangles);
    expect(triangles).toHaveLength(3);
    expect(triangles[1]! / triangles[0]!).toBeCloseTo(0.5, 1);
    expect(triangles[2]! / triangles[0]!).toBeCloseTo(0.25, 1);
});

it('a model of several parts is laid out as one map: no part lies on another, in the model or in a level', async () => {
    const g = new Glb();
    for (const [i, n] of [48, 40, 24].entries()) g.node(`Egg${i}`, g.mesh(egg(n), `Egg${i}`), { translation: [i * 3, 0, 0], scale: [1 / (i + 1), 1, 1] });
    const { made, files } = await prepare(g.bytes(), [NORMALISE, CLEAN, UVS, LODS]);
    expect([made.prepared, files.size]).toEqual([{ uvs: 'MADE', notMade: [] }, 3]);
    const { bad, content, verdict } = await judge(files, made);
    expect(bad.filter(([check]) => check !== 'collision_parts')).toEqual([]);
    expect(content.meshes).toHaveLength(9);
    expect([verdict('uv_overlap'), verdict('lod_uv_overlap')]).toEqual([['PASS'], ['PASS']]);
});

it('a part that was mirrored and stretched keeps its faces outward', async () => {
    const { made, files } = await prepare(eggGlb({ scale: [-1, 2, 1], translation: [5, 1, 0] }), [NORMALISE, { ...CLEAN, normals: 'KEEP' }, UVS]);
    const { bad, content } = await judge(files, made);
    expect(bad.filter(([check]) => !['collision_parts', 'lod_levels'].includes(check as string))).toEqual([]);
    expect(content.meshes[0]!.size.y).toBeCloseTo(6, 3);
});

it('the same work on the same model has one recipe and the same bytes', async () => {
    const [one, two] = [await prepare(eggGlb(), [NORMALISE, CLEAN, UVS, LODS]), await prepare(eggGlb(), [NORMALISE, CLEAN, UVS, LODS])];
    expect(two.made).toEqual(one.made);
    expect(one.files.size).toBe(3);
    for (const [level, bytes] of one.files) expect(bytes.equals(two.files.get(level)!)).toBe(true);
});
