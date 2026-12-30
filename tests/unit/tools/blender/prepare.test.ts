/**
 * A model made ready (Phase 14.4), by the adapter over the stand-in: what the job is, what is believed of what came back, and
 * that no file of the project is read or written. Blender itself does it in `tests/blender`.
 */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { AssetDesk, PreparedAsset } from '@/lib/tools/adapters/blender/assets';
import { engineNames } from '@/lib/game/asset/name-rules';
import { boxGlb } from '@/lib/tools/adapters/blender/check-box';
import { COMMANDS, type PrepareStep } from '@/lib/tools/catalogue';
import { sha256Of } from '@/lib/tools/command';
import type { Command } from '@/lib/tools/contract';
import { PREFILTER_BOUNDS } from '@/lib/game/asset/check-limits';
import { prefilterGlb } from '@/lib/game/asset/prefilter';
import { aCall, connected } from '../../../helpers/adapter-contract';
import { makeBlenderSubject, type BlenderSubject } from '../../../helpers/blender-tool';
import { box, Glb } from '../../../helpers/glb';

const VERSION = 'version000001';
const SHOWN = sha256Of('the version as it was shown');
const model = boxGlb([1, 2, 1], 'Crate');
const wood = Buffer.from('a picture');
const CLEAN: PrepareStep = { id: 'mesh.clean', version: 1, mergeMetres: 0.0001, normals: 'OUTWARD' };
const UVS: PrepareStep = { id: 'uv.auto', version: 1, angleDegrees: 66, margin: 0.01, where: 'MISSING' };
const LODS: PrepareStep = { id: 'mesh.lods', version: 1, ratios: [0.5, 0.25] };

const NAMES = engineNames('old_mill');
function deskOf(over: { model?: Buffer; reason?: string } = {}) {
    const asked: Parameters<AssetDesk['read']>[0][] = [];
    const made: PreparedAsset[] = [];
    const desk: AssetDesk = {
        read: async (a) => {
            asked.push(a);
            return over.reason ? { ok: false, reason: over.reason } : { ok: true, asset: { model: over.model ?? model, pictures: new Map(a.pictures.map((p) => [p, wood])), names: NAMES, engines: [{ engine: 'unity', levels: true }, { engine: 'unreal', levels: false }] } };
        },
        made: (one) => void made.push(one),
    };
    return { desk, asked, made };
}

const subjects: BlenderSubject[] = [];
afterEach(async () => {
    for (const s of subjects.splice(0)) await s.dispose();
});
async function prepare(steps: readonly PrepareStep[], desk: AssetDesk | null, runner: Partial<Pick<NonNullable<BlenderSubject['runner']>, 'notMade' | 'kept'>> = {}, fbx = false) {
    const s = await makeBlenderSubject({ assets: desk ?? undefined });
    subjects.push(s);
    Object.assign(s.runner!, runner);
    const call = aCall();
    const before = await readdir(s.projectRoot);
    const seen = await s.adapter.observe(await connected(s), { id: 'asset.prepare', version: COMMANDS['asset.prepare'].version, args: { assetVersionId: VERSION, sha256: SHOWN, steps, fbx }, plan: null } as unknown as Command, call);
    expect(await readdir(s.projectRoot)).toEqual(before);
    return { s, seen, said: seen.ok ? null : `${seen.error.code} ${seen.error.detail}`, folder: path.join(s.jobsRoot, call.callId), job: s.runner!.asked.at(-1) };
}

it('one job does it all: the model comes in, each step in its order, and a file for it and for each smaller version', async () => {
    const { desk, asked, made } = deskOf();
    const picture = sha256Of(wood);
    const steps: PrepareStep[] = [{ id: 'transform.normalise', version: 1, pivot: 'BASE_CENTRE' }, CLEAN, UVS, { id: 'material.assign_maps', version: 1, baseColour: picture, normal: null, packed: picture }, LODS];
    const { seen, job, folder } = await prepare(steps, desk);
    expect(asked).toEqual([{ assetVersionId: VERSION, sha256: SHOWN, pictures: [picture] }]);
    const file = `in/${picture.slice(0, 32)}.png`;
    expect(job!.commands.map(({ name, params }) => [name, params])).toEqual([
        ['asset.import', { file: 'in/model.glb' }],
        ['transform.normalise', { pivot: 'BASE_CENTRE' }],
        ['mesh.clean', { mergeMetres: 0.0001, normals: 'OUTWARD' }],
        ['uv.auto', { angleDegrees: 66, margin: 0.01, where: 'MISSING' }],
        ['material.assign_maps', { baseColour: file, packed: file }],
        ['mesh.lods', { ratios: [0.5, 0.25] }],
        ...[0, 1, 2].map((level) => ['export.gltf', { file: `out/${level}.glb`, level, names: NAMES }]),
    ]);
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ assetVersionId: VERSION, prepared: { uvs: 'MADE', notMade: [] }, recipe: { tool: 'BLENDER', toolVersion: '5.2.6', inputs: [sha256Of(model), picture] } });
    expect(made[0]!.recipe.commands.map((c) => c.id)).toEqual(job!.commands.map((c) => c.name));
    for (const f of made[0]!.files) expect(sha256Of(await readFile(path.join(folder, f.jobPath)))).toBe(f.sha256);
    expect(seen).toMatchObject({ ok: true, value: { outputs: [{ kind: 'MODEL', jobPath: 'out/0.glb' }, { kind: 'MODEL', jobPath: 'out/1.glb' }, { kind: 'MODEL', jobPath: 'out/2.glb' }, { kind: 'REPORT' }] } });
});

it('the same model and steps are the same job, and another figure is another recipe', async () => {
    const recipes: string[] = [];
    for (const ratio of [0.5, 0.5, 0.4]) {
        const { desk, made } = deskOf();
        await prepare([CLEAN, { ...LODS, ratios: [ratio] }], desk);
        recipes.push(JSON.stringify([made[0]!.recipe, made[0]!.files.map((f) => f.sha256)]));
    }
    expect(recipes[1]).toBe(recipes[0]);
    expect(recipes[2]).not.toBe(recipes[0]);
});

it('for each engine there is an FBX of every version beside the GLB, out of the same job and counted alike', async () => {
    const { desk, made } = deskOf();
    const { job, seen } = await prepare([CLEAN, LODS, { id: 'mesh.collision', version: 1, shape: 'CONVEX' }], desk, { notMade: { from: 2, reason: 'TOO_SMALL' } }, true);
    expect(job!.commands.slice(3).map(({ name, params }) => [name, params])).toEqual([
        ['mesh.collision', { shape: 'CONVEX' }],
        ...[0, 1, 2].map((level) => ['export.gltf', { file: `out/${level}.glb`, level, names: NAMES }]),
        ...[0, 1, 2].map((level) => ['export.fbx', { file: `out/unity-${level}.fbx`, preset: 'UNITY', level, names: NAMES }]),
        // Nanite makes its own.
        ['export.fbx', { file: 'out/unreal-0.fbx', preset: 'UNREAL', level: 0, names: NAMES }],
    ]);
    expect(made[0]!.files.map((f) => [f.format, f.engine, f.level, f.triangles])).toEqual([
        ['glb', null, 0, 12],
        ['glb', null, 1, 12],
        ['fbx', 'unity', 0, 12],
        ['fbx', 'unity', 1, 12],
        ['fbx', 'unreal', 0, 12],
    ]);
    // A level nobody made is said once, and not once for each file it would have been.
    expect(made[0]!.prepared.notMade).toEqual([{ level: 2, reason: 'TOO_SMALL' }]);
    expect(seen).toMatchObject({ ok: true });
});

it('without smaller versions there is one file, and what its UVs are is what the runner did', async () => {
    const uvs = async (steps: PrepareStep[], kept: number) => {
        const { desk, made } = deskOf();
        const { job } = await prepare(steps, desk, { kept });
        expect(job!.commands.at(-1)).toMatchObject({ name: 'export.gltf', params: { file: 'out/0.glb' } });
        return made[0]!.prepared.uvs;
    };
    expect([await uvs([CLEAN], 0), await uvs([UVS], 0), await uvs([UVS], 1)]).toEqual(['KEPT', 'MADE', 'PARTLY']);
});

it('a level that was not made is no file, and says why; a reason nobody knows is no answer', async () => {
    const small = deskOf();
    await prepare([CLEAN, LODS], small.desk, { notMade: { from: 1, reason: 'TOO_SMALL' } });
    expect(small.made[0]).toMatchObject({ files: [{ level: 0 }], prepared: { notMade: [{ level: 1, reason: 'TOO_SMALL' }, { level: 2, reason: 'TOO_SMALL' }] } });
    const odd = deskOf();
    expect((await prepare([CLEAN, LODS], odd.desk, { notMade: { from: 2, reason: 'rm -rf' } })).said).toBe('TOOL_ERROR RESULT_UNREADABLE');
    // The model itself is never what may be missing.
    expect((await prepare([CLEAN, LODS], odd.desk, { notMade: { from: 0, reason: 'TOO_SMALL' } })).said).toMatch(/^TOOL_ERROR /);
    expect(odd.made).toEqual([]);
});

it('what is refused is refused by name, before a program starts, and nothing is made', async () => {
    const rigged = new Glb();
    const bone = rigged.node('Bone', null);
    rigged.node('Body', rigged.mesh(box(), 'Body'), { skin: 0 });
    const riggedBytes = rigged.bytes({ skins: [{ joints: [bone] }] });
    expect(prefilterGlb({ size: riggedBytes.length, read: (at, length) => riggedBytes.subarray(at, at + length) }, PREFILTER_BOUNDS)).toMatchObject({ ok: true, facts: { skinned: true } });
    // A door that slides. Blender would stand it where its motion begins, and go on moving it after its place was worked into its points.
    const sliding = new Glb();
    sliding.node('Door', sliding.mesh(box(), 'Door'));
    const movingBytes = sliding.bytes({ animations: [{ samplers: [{ input: sliding.floats([0, 1], 'SCALAR', true), output: sliding.floats([5, 0, 0, 9, 0, 0], 'VEC3') }], channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }] }] });
    expect(prefilterGlb({ size: movingBytes.length, read: (at, length) => movingBytes.subarray(at, at + length) }, PREFILTER_BOUNDS)).toMatchObject({ ok: true, facts: { skinned: false, moves: true } });
    for (const [desk, steps, said] of [
        [deskOf({ model: riggedBytes }).desk, [CLEAN], 'INVALID_ARGS RIGGED_MODEL'],
        [deskOf({ model: movingBytes }).desk, [CLEAN], 'INVALID_ARGS RIGGED_MODEL'],
        [deskOf({ model: Buffer.from('no model') }).desk, [CLEAN], 'INVALID_ARGS NOT_GLB'],
        [deskOf({ reason: 'VERSION_CHANGED' }).desk, [CLEAN], 'INVALID_ARGS VERSION_CHANGED'],
        [null, [CLEAN], 'INVALID_ARGS NO_ASSETS'],
        [deskOf().desk, [], 'INVALID_ARGS'],
        [deskOf().desk, [LODS], 'INVALID_ARGS'],
        [deskOf().desk, [LODS, CLEAN], 'INVALID_ARGS'],
        [deskOf().desk, [CLEAN, CLEAN], 'INVALID_ARGS'],
        [deskOf().desk, [{ ...CLEAN, code: 'import os' } as PrepareStep], 'INVALID_ARGS'],
        [deskOf().desk, [{ id: 'material.assign_maps', version: 1, baseColour: null, normal: null, packed: null }], 'INVALID_ARGS'],
    ] as const) {
        const { said: answer, s } = await prepare(steps, desk);
        expect(answer).toContain(said);
        expect(s.runner!.jobs).toEqual([]);
    }
});
