/**
 * A MODEL MADE READY (Phase 14.4, D77), from the author's button to a checked version, against a real database and real
 * folders, with a runner that starts no program. What Blender itself does is `tests/blender/`'s; this holds what is kept of
 * it: one version with its recipe or none at all, the source as it was, and nothing in the linked folder.
 */
const sent: Array<{ name: string; payload: Record<string, string> }> = [];
let queueIsAway = false;
jest.mock('@/app-layer/jobs/queue', () => ({
    enqueue: async (name: string, payload: Record<string, string>) => {
        if (queueIsAway) throw new Error('no queue');
        sent.push({ name, payload });
    },
}));

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { GameAssetVersionRepository } from '@/app-layer/repositories/game-asset.repository';
import { executeAssetCheck, executeAssetFile } from '@/app-layer/tool-host/assets';
import { offerTools, type ToolHostDeps } from '@/app-layer/tool-host/deps';
import { executeGameRun } from '@/app-layer/tool-host/run';
import { askForAssetFiles } from '@/app-layer/usecases/asset-files';
import { getAssetPreparing, startAssetPreparing } from '@/app-layer/usecases/asset-prepare';
import { assetDeskOf } from '@/app-layer/usecases/asset-prepare-steps';
import { decideAssetVersion, getGameAsset, getGameAssetVersion, registerAssetVersion, updateGameAsset, type VersionView } from '@/app-layer/usecases/game-assets';
import { linkGameProject } from '@/app-layer/usecases/game-projects';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { prisma } from '@/lib/db';
import { AppError } from '@/lib/errors/types';
import { blobPath, takeInOurs } from '@/lib/game/asset/blobs';
import { pixelsOf } from '@/lib/game/asset/engine-pictures';
import { LICENCES, type LicenceTable } from '@/lib/game/asset/licences';
import type { TargetProfile } from '@/lib/game/asset/vocabulary';
import { encodePng } from '@/lib/png';
import type { PrepareStep } from '@/lib/tools/catalogue';
import { sha256Of } from '@/lib/tools/command';
import { crateGlb } from '../helpers/asset-files';
import { runInLocalLane } from '../helpers/edition';
import { fakeRunner, type FakeRunner } from '../helpers/fake-runner';
import { assetEntry, makeAsset } from '../helpers/game-assets';
import { box, Glb } from '../helpers/glb';
import { madeUpMachine } from '../helpers/made-up-machine';
import { hostDeps, hostFolders, type HostFolders } from '../helpers/tool-host';
import { makeGame } from '../helpers/tool-runs';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';

const BLENDER = '/usr/bin/blender';
const CLEAN: PrepareStep = { id: 'mesh.clean', version: 1, mergeMetres: 0.0001, normals: 'OUTWARD' };
const UVS: PrepareStep = { id: 'uv.auto', version: 1, angleDegrees: 66, margin: 0.01, where: 'ALL' };
const LODS: PrepareStep = { id: 'mesh.lods', version: 1, ratios: [0.5, 0.25] };
const BOTH: TargetProfile[] = ['unreal-desktop-nanite', 'unity-desktop-urp'];

let ctx: WorkspaceRequestContext;
let folders: HostFolders;
let runner: FakeRunner;
let game: string;
let linkId: string;
let root: string;
let made = 0;
runInLocalLane();
beforeAll(async () => {
    folders = await hostFolders();
    ctx = workspaceCtx(await createAccount());
    game = await makeGame(ctx);
    root = await folders.project('Models');
    linkId = (await linkGameProject(ctx, game, { tool: 'BLENDER', rootPath: root })).project.id;
});
beforeEach(() => {
    sent.length = 0;
    queueIsAway = false;
    runner = fakeRunner();
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
    await folders.dispose();
    await prisma.$disconnect();
});

const deps = (over: Partial<ToolHostDeps> = {}): ToolHostDeps =>
    hostDeps(folders.appData, { computer: () => madeUpMachine({ platform: 'linux', files: { [BLENDER]: '' }, path: ['/usr/bin'], answers: { [BLENDER]: { exitCode: 0, text: 'Blender 5.2.6' } } }), offer: offerTools(false, runner.start), ...over });
async function hostWorks(over: Partial<ToolHostDeps> = {}): Promise<string[]> {
    const outcomes: string[] = [];
    for (let job = sent.shift(); job; job = sent.shift()) {
        const run = { 'game-run': executeGameRun, 'asset-file': executeAssetFile, 'asset-check': executeAssetCheck }[job.name];
        if (run) outcomes.push(`${job.name}:${(await run(job.payload as never, deps(over))).outcome}`);
    }
    return outcomes;
}
const newestOf = async (assetId: string): Promise<VersionView> => (await getGameAsset(ctx, game, assetId)).newest!;
/** An asset with one checked version, of a file of the author's. */
async function checked(over: { targetProfiles?: TargetProfile[]; bytes?: Buffer } = {}): Promise<{ id: string; key: string; version: VersionView }> {
    const asset = await makeAsset(ctx, game, { targetProfiles: over.targetProfiles ?? BOTH, elementId: await assetEntry(ctx, game, `Crate ${++made}`, { asset_type: 'prop', height_metres: 1 }) });
    const file = path.join(folders.top, `crate-${made}.glb`);
    // Each its own file: one that is in the game already makes no new version (14.6).
    writeFileSync(file, over.bytes ?? crateGlb({ document: { extras: { made } } }));
    await askForAssetFiles(ctx, game, asset.id, { files: [{ role: 'master', path: file }], origin: 'IMPORTED', licence: 'cc-by-4.0', author: 'A Maker', sourceUrl: 'https://models.example/crate', obtainedAt: '2026-12-29' });
    await hostWorks();
    return { id: asset.id, key: asset.key, version: await newestOf(asset.id) };
}
const prepare = (a: { id: string; version: VersionView }, steps: readonly PrepareStep[], over: Record<string, unknown> = {}) => startAssetPreparing(ctx, game, a.id, a.version.id, { projectLinkId: linkId, sha256: a.version.sha256, steps, fbx: false, ...over });
const refusal = async (work: Promise<unknown>) => {
    const err = await work.then(() => null, (e: unknown) => e);
    if (!(err instanceof AppError)) throw err ?? new Error('it was not refused');
    return `${err.status} ${(err.details as { reason?: string } | undefined)?.reason ?? ''}`.trim();
};
const blobs = (): string[] => {
    const at = path.join(folders.appData, 'projects', game, 'blobs');
    return existsSync(at) ? readdirSync(at, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name).sort() : [];
};
const jobsLeft = async () => readdir(path.join(folders.appData, 'projects', game, 'jobs'));
const lastRun = async (a: { id: string; version: VersionView }) => (await getAssetPreparing(ctx, game, a.id, a.version.id)).places[0]!.run;

it('an asset for both engines gets one new version with both engines’ files, its recipe and its parent’s licence; the source is as it was', async () => {
    const a = await checked();
    const project = await readdir(root);
    expect(await getAssetPreparing(ctx, game, a.id, a.version.id)).toMatchObject({ no: null, levels: true, places: [{ projectLinkId: linkId, state: 'LINKED', run: null }] });
    await prepare(a, [{ id: 'transform.normalise', version: 1, pivot: 'BASE_CENTRE' }, CLEAN, UVS, LODS]);
    // Ids alone travel, and nobody is asked for a yes: nothing of the project is changed.
    expect(sent.map((s) => [s.name, Object.keys(s.payload).sort()])).toEqual([['game-run', ['runId', 'workspaceId']]]);
    expect(await hostWorks()).toEqual(['game-run:DONE', 'asset-check:CHECKED']);

    const now = await getGameAsset(ctx, game, a.id);
    expect(now.versions.map((v) => v.number)).toEqual([2, 1]);
    const { manifest } = now.newest!;
    expect(now.newest).toMatchObject({ origin: 'EDITED', state: 'CHECKED', licence: { code: 'cc-by-4.0' } });
    expect(manifest).toMatchObject({ kind: 'STATIC_MESH', parentVersion: 1, author: 'A Maker', sourceSha256: a.version.manifest!.sourceSha256, prepared: { uvs: 'MADE', notMade: [], beside: [] } });
    expect(manifest!.recipe).toMatchObject({ tool: 'BLENDER', toolVersion: '5.2.6', inputs: [a.version.manifest!.representations[0]!.sha256] });
    expect(manifest!.recipe!.commands.map((c) => c.id)).toEqual(['asset.import', 'transform.normalise', 'mesh.clean', 'uv.auto', 'mesh.lods', 'export.gltf', 'export.gltf', 'export.gltf']);
    // Nanite makes its own levels of detail; Unity asks for them.
    expect(manifest!.representations.map((r) => r.path)).toEqual([`engine-unreal/${a.key}.glb`, `engine-unity/${a.key}.glb`, `engine-unity/${a.key}_LOD1.glb`, `engine-unity/${a.key}_LOD2.glb`]);
    const [unreal, unity] = manifest!.representations;
    expect(unreal!.sha256).toBe(unity!.sha256);
    const sizes = manifest!.meshes.filter((m) => m.name === 'Crate_LOD0').map((m) => m.size);
    expect(sizes.length).toBeGreaterThanOrEqual(2);
    expect(new Set(sizes.map((s) => JSON.stringify(s))).size).toBe(1);
    for (const r of manifest!.representations) expect(sha256Of(readFileSync(blobPath(folders.appData, game, r.sha256)))).toBe(r.sha256);
    // The levels were held against the model they came from.
    expect(manifest!.results.find((r) => r.check === 'lod_drift')).toMatchObject({ verdict: 'PASS', found: 0 });

    // The version it was made from is untouched, and nothing of it is in the author's folder or left of the call.
    expect((await prisma.gameAssetVersion.findUniqueOrThrow({ where: { id: a.version.id } })).state).toBe('CHECKED');
    expect((await readdir(root)).filter((n) => n !== '.inkquisitor')).toEqual(project.filter((n) => n !== '.inkquisitor'));
    expect(await jobsLeft()).toEqual([]);
    expect(await lastRun(a)).toMatchObject({ status: 'DONE', errorCode: null });
    const events = await prisma.auditLog.findMany({ where: { entityId: now.newest!.id, action: 'GAME_ASSET_VERSION_REGISTERED' }, select: { detailsJson: true } });
    expect(events).toEqual([{ detailsJson: { bookId: game, assetId: a.id, number: 2, origin: 'EDITED', files: 4 } }]);
});

it('the same work twice has one recipe and the same bytes, and only the approval of a version lets it in', async () => {
    const a = await checked({ targetProfiles: ['unity-desktop-urp'] });
    runner.notMade = { from: 1, reason: 'TOO_SMALL' };
    const versions: VersionView[] = [];
    for (let i = 0; i < 2; i++) {
        await prepare(a, [CLEAN, LODS]);
        await hostWorks();
        versions.push(await newestOf(a.id));
    }
    const [one, two] = versions.map((v) => v.manifest!);
    expect([one!.version, two!.version]).toEqual([2, 3]);
    expect(two!.recipe!.sha256).toBe(one!.recipe!.sha256);
    expect(two!.representations).toEqual(one!.representations);
    expect(one!.prepared).toEqual({ uvs: 'KEPT', notMade: [{ level: 1, reason: 'TOO_SMALL' }, { level: 2, reason: 'TOO_SMALL' }], beside: [] });
    // A model that small needs no levels, and that is said.
    expect(two!.results.find((r) => r.check === 'lod_levels')).toMatchObject({ verdict: 'PASS', reason: 'TOO_SMALL_TO_REDUCE' });
    expect(two!.results.filter((r) => r.blocks && r.verdict !== 'PASS')).toEqual([]);
    expect((await getGameAsset(ctx, game, a.id)).approved).toBeNull();
    expect(await decideAssetVersion(ctx, game, a.id, versions[1]!.id, { decision: 'APPROVED', sha256: versions[1]!.sha256 })).toMatchObject({ state: 'APPROVED' });
});

it('a map that was laid out here is still ours in the version after it, and is held to what ours are', async () => {
    const a = await checked({ targetProfiles: ['unreal-desktop-nanite'], bytes: crateGlb({ high: [0.34, 1, 0.5] }) });
    await prepare(a, [CLEAN, UVS]);
    await hostWorks();
    const one = await newestOf(a.id);
    await prepare({ id: a.id, version: one }, [CLEAN]);
    await hostWorks();
    const two = (await newestOf(a.id)).manifest!;
    expect([one.manifest!.prepared!.uvs, two.version, two.parentVersion, two.prepared!.uvs]).toEqual(['MADE', 3, 2, 'MADE']);
    expect(two.results.find((r) => r.check === 'uv_overlap')).toMatchObject({ verdict: 'PASS', reason: null });
});

it('with an FBX for each engine there are the FBX and the pictures of each beside its GLB, in one version', async () => {
    const wood = encodePng(4, 4, 3, (x, y) => [x * 60, y * 60, 200]);
    const a = await checked({ bytes: crateGlb({ picture: wood, high: [0.38, 1, 0.5] }) });
    const before = blobs();
    await prepare(a, [CLEAN, UVS, LODS], { fbx: true });
    expect(await hostWorks()).toEqual(['game-run:DONE', 'asset-check:CHECKED']);
    const now = await newestOf(a.id);
    const { representations, prepared, recipe, results, meshes } = now.manifest!;
    const name = a.key.replace(/(^|_)([a-z])/g, (_, before: string, letter: string) => before + letter.toUpperCase());
    const [unreal, unity] = [`engine-unreal/${a.key}`, `engine-unity/${a.key}`];
    // Nanite makes its own smaller versions, so there is no FBX of one either.
    expect(representations.map((r) => r.path)).toEqual([
        `${unreal}.glb`,
        `${unreal}.fbx`,
        `engine-unreal/T_${name}_BC.png`,
        ...['', '_LOD1', '_LOD2'].map((l) => `${unity}${l}.glb`),
        ...['', '_LOD1', '_LOD2'].map((l) => `${unity}${l}.fbx`),
        `engine-unity/T_${name}_BC.png`,
    ]);
    const of = new Map(representations.map((r) => [r.path, r]));
    expect(of.get(`${unreal}.fbx`)!.sha256).not.toBe(of.get(`${unity}.fbx`)!.sha256);
    expect(prepared!.beside.map((b) => [b.is, b.file, b.glb])).toEqual([
        ['MODEL', `${unreal}.fbx`, `${unreal}.glb`],
        ['PICTURE', `engine-unreal/T_${name}_BC.png`, `${unreal}.glb`],
        ...['', '_LOD1', '_LOD2'].map((l) => ['MODEL', `${unity}${l}.fbx`, `${unity}${l}.glb`]),
        ['PICTURE', `engine-unity/T_${name}_BC.png`, `${unity}.glb`],
    ]);
    // Nobody has seen one stand in an engine, and the file says so.
    expect(prepared!.beside.flatMap((b) => (b.is === 'MODEL' ? [b.axes] : []))).toEqual(Array.from({ length: 4 }, () => 'UNCONFIRMED'));
    expect(results.filter((r) => r.reason === 'AXES_UNCONFIRMED')).toHaveLength(4);
    expect(results.filter((r) => r.file?.endsWith('.fbx') && r.check === 'figures_of_glb').map((r) => [r.verdict, r.found === r.allowed])).toEqual(Array.from({ length: 4 }, () => ['PASS', true]));
    expect(meshes.filter((m) => !m.file.endsWith('.glb'))).toEqual([]);
    expect(recipe!.commands.map((c) => c.id)).toEqual(['asset.import', 'mesh.clean', 'uv.auto', 'mesh.lods', ...Array(3).fill('export.gltf'), ...Array(4).fill('export.fbx'), 'pictures.pack']);
    // Every file is kept under its own hash, and none that no version names.
    for (const r of representations) expect(sha256Of(readFileSync(blobPath(folders.appData, game, r.sha256)))).toBe(r.sha256);
    expect(blobs().filter((f) => !before.includes(f)).sort()).toEqual([...new Set(representations.map((r) => r.sha256))].sort());
    const colour = await pixelsOf(readFileSync(blobPath(folders.appData, game, of.get(`engine-unity/T_${name}_BC.png`)!.sha256)), 'COLOUR');
    expect([colour.width, [...colour.data.subarray(0, 6)]]).toEqual([4, [0, 0, 200, 60, 0, 200]]);
    expect(await jobsLeft()).toEqual([]);
    // A picture that was made for an engine is no picture to give a material: its green may be turned over already, and it
    // would be turned a second time. Asked on the page's side and again where the host begins.
    const made = of.get(`engine-unreal/T_${name}_BC.png`)!.sha256;
    const again = { id: a.id, version: now };
    expect(await refusal(prepare(again, [{ id: 'material.assign_maps', version: 1, baseColour: null, normal: made, packed: null }]))).toBe('409 PICTURE_UNKNOWN');
    const desk = assetDeskOf({ workspaceId: ctx.workspaceId, bookId: game, appData: folders.appData });
    expect(await desk.read({ assetVersionId: now.id, sha256: now.sha256!, pictures: [made] })).toEqual({ ok: false, reason: 'PICTURE_UNKNOWN' });
    expect(await desk.read({ assetVersionId: now.id, sha256: now.sha256!, pictures: [] })).toMatchObject({ ok: true });
});

it('the same work twice has one recipe and the same GLBs, the FBX files are others by the hour in them, and a version with one can be approved', async () => {
    const a = await checked({ targetProfiles: ['unity-desktop-urp'], bytes: crateGlb({ high: [0.39, 1, 0.5] }) });
    runner.notMade = { from: 1, reason: 'TOO_SMALL' };
    const made: Array<NonNullable<VersionView['manifest']>> = [];
    for (let i = 0; i < 2; i++) {
        await prepare(a, [CLEAN, LODS, { id: 'mesh.collision', version: 1, shape: 'CONVEX' }], { fbx: true });
        await hostWorks();
        made.push((await newestOf(a.id)).manifest!);
    }
    const [one, two] = made;
    expect(two!.recipe).toEqual(one!.recipe);
    const by = (format: string) => made.map((m) => m.representations.filter((r) => r.format === format).map((r) => r.sha256));
    expect(by('glb')[0]).toEqual(by('glb')[1]);
    expect(by('png')[0]).toEqual(by('png')[1]);
    expect(by('fbx')[0]).not.toEqual(by('fbx')[1]);
    const newest = await newestOf(a.id);
    // A project gets a version only once its author said yes to it.
    const ask = { assetVersionId: newest.id, sha256: newest.sha256!, pictures: [], approved: true as const };
    const desk = assetDeskOf({ workspaceId: ctx.workspaceId, bookId: game, appData: folders.appData });
    expect(await desk.read(ask)).toEqual({ ok: false, reason: 'NOT_APPROVED' });
    expect(await decideAssetVersion(ctx, game, a.id, newest.id, { decision: 'APPROVED', sha256: newest.sha256 })).toMatchObject({ state: 'APPROVED' });
    expect(await desk.read(ask)).toMatchObject({ ok: true, asset: { engines: [{ engine: 'unity', levels: true }], names: { mesh: expect.stringMatching(/^SM_Crate_\d+$/) } } });

    // 14.H, item 9: the yes is asked again on the way into a project, of the licence and the engines as they are NOW.
    expect(await desk.read({ ...ask, engine: 'unity' })).toMatchObject({ ok: true });
    expect(await desk.read({ ...ask, engine: 'unreal' })).toEqual({ ok: false, reason: 'NOT_ENGINE_READY' });
    const noRow = { ...LICENCES, standing: (code: string | null) => ({ ...LICENCES.standing(code), standing: 'UNKNOWN' as const }) } as LicenceTable;
    expect(await assetDeskOf({ workspaceId: ctx.workspaceId, bookId: game, appData: folders.appData, licences: noRow }).read(ask)).toEqual({ ok: false, reason: 'LICENCE_UNKNOWN' });
    const refused = { ...LICENCES, standing: (code: string | null) => ({ ...LICENCES.standing(code), standing: 'REFUSED' as const }) } as LicenceTable;
    expect(await assetDeskOf({ workspaceId: ctx.workspaceId, bookId: game, appData: folders.appData, licences: refused }).read(ask)).toEqual({ ok: false, reason: 'LICENCE_NOT_ALLOWED' });
    // The author gives the asset a second engine, whose files nobody made or looked at: the approved version goes nowhere.
    const { asset } = await getGameAsset(ctx, game, a.id);
    await updateGameAsset(ctx, game, a.id, { baseVersion: asset.version, targetProfiles: ['unity-desktop-urp', 'unreal-desktop-nanite'] });
    expect(await desk.read(ask)).toEqual({ ok: false, reason: 'NOT_ENGINE_READY' });
    expect(await desk.read({ ...ask, engine: 'unity' })).toEqual({ ok: false, reason: 'NOT_ENGINE_READY' });
    // a call already made is read back all the same: that puts nothing into the project (14.H, second review)
    expect(await desk.read({ ...ask, engine: 'unity', readBack: true })).toMatchObject({ ok: true });
    expect(await assetDeskOf({ workspaceId: ctx.workspaceId, bookId: game, appData: folders.appData, licences: refused }).read({ ...ask, readBack: true })).toMatchObject({ ok: true });
    // and back as it was, it goes again
    await updateGameAsset(ctx, game, a.id, { baseVersion: asset.version + 1, targetProfiles: ['unity-desktop-urp'] });
    expect(await desk.read(ask)).toMatchObject({ ok: true });
    // Another version approved since leaves this one SUPERSEDED: it goes nowhere more, and a call made with it is still read back.
    const { versions } = await getGameAsset(ctx, game, a.id);
    const other = versions.find((v) => v.id !== newest.id && v.state === 'CHECKED')!;
    const shown = await getGameAssetVersion(ctx, game, a.id, other.id);
    expect(await decideAssetVersion(ctx, game, a.id, other.id, { decision: 'APPROVED', sha256: shown.sha256 })).toMatchObject({ state: 'APPROVED' });
    expect(await desk.read(ask)).toEqual({ ok: false, reason: 'NOT_APPROVED' });
    expect(await desk.read({ ...ask, readBack: true })).toMatchObject({ ok: true });
});

it('an FBX that is not the one that was made stops the version', async () => {
    const a = await checked({ bytes: crateGlb({ high: [0.41, 1, 0.5] }) });
    const before = blobs();
    const offer: ToolHostDeps['offer'] = (o) => {
        const found = offerTools(false, runner.start)(o)!;
        const observe = found.adapter.observe.bind(found.adapter);
        const later: typeof observe = async (session, command, options) => {
            const seen = await observe(session, command, options);
            writeFileSync(path.join(o.jobsRoot, options.callId, 'out', 'unity-0.fbx'), 'something else');
            return seen;
        };
        return { ...found, adapter: Object.assign(Object.create(found.adapter), { observe: later }) };
    };
    await prepare(a, [CLEAN], { fbx: true });
    expect(await hostWorks({ offer })).toEqual(['game-run:CALL_FAILED']);
    expect(await lastRun(a)).toMatchObject({ errorCode: 'TOOL_ERROR', detail: 'FILE_CHANGED' });
    expect(blobs()).toEqual(before);
    expect((await getGameAsset(ctx, game, a.id)).versions).toHaveLength(1);
});

it('a host that dies between the files and the version leaves the asset’s newest version as it was', async () => {
    const a = await checked({ bytes: crateGlb({ high: [0.42, 1, 0.5] }) });
    const before = blobs();
    jest.spyOn(GameAssetVersionRepository, 'create').mockRejectedValueOnce(new Error('the lights went out'));
    await prepare(a, [CLEAN], { fbx: true });
    expect(await hostWorks()).toEqual(['game-run:CALL_FAILED']);
    expect(await newestOf(a.id)).toMatchObject({ number: 1, state: 'CHECKED', sha256: a.version.sha256 });
    expect(blobs()).toEqual(before);
});

it('an FBX from somewhere else is not read, and its version is not checked', async () => {
    // Under the very hash of one of ours: what makes it ours is that this version's own job wrote it.
    const a = await checked({ targetProfiles: ['unity-desktop-urp'], bytes: crateGlb({ high: [0.43, 1, 0.5] }) });
    await prepare(a, [CLEAN], { fbx: true });
    await hostWorks();
    const ours = (await newestOf(a.id)).manifest!;
    const fbx = ours.representations.find((r) => r.format === 'fbx')!;
    
    const elsewhere = await registerAssetVersion(ctx, game, a.id, { kind: 'STATIC_MESH', representations: ours.representations, recipe: null, origin: 'IMPORTED', licence: 'cc-by-4.0', author: 'A Maker', sourceUrl: 'https://models.example/crate', obtainedAt: '2026-12-29', sourceSha256: fbx.sha256 });
    await executeAssetCheck({ workspaceId: ctx.workspaceId, bookId: game, versionId: elsewhere.id, userId: ctx.userId } as never, deps());
    const said = await newestOf(a.id);
    expect(said.state).toBe('CHECK_FAILED');
    expect(said.manifest!.results.find((r) => r.file === fbx.path && r.check === 'opens')).toMatchObject({ verdict: 'NOT_ASSESSED', reason: 'FORMAT_NOT_READ' });
});

it('a file of ours is taken in only as the one with its hash', async () => {
    const from = path.join(folders.top, 'one.fbx');
    writeFileSync(from, 'one');
    const never = new AbortController().signal;
    const before = blobs();
    expect(await takeInOurs(folders.appData, game, from, sha256Of('another'), never)).toEqual({ ok: false, reason: 'FILE_CHANGED' });
    await mkdir(path.join(folders.top, 'a.fbx'));
    expect(await takeInOurs(folders.appData, game, path.join(folders.top, 'a.fbx'), sha256Of('one'), never)).toEqual({ ok: false, reason: 'NOT_A_FILE' });
    expect(blobs()).toEqual(before);
    expect(await takeInOurs(folders.appData, game, from, sha256Of('one'), never)).toEqual({ ok: true, sha256: sha256Of('one'), bytes: 3, isNew: true });
    expect(await takeInOurs(folders.appData, game, from, sha256Of('one'), never)).toMatchObject({ ok: true, isNew: false });
    await rm(blobPath(folders.appData, game, sha256Of('one')));
});

it('what is not made ready is refused by name before a run is made', async () => {
    const a = await checked({ targetProfiles: ['unreal-desktop-nanite'] });
    // Sound in every way, and with a bone: it passes what each file has to pass.
    const rigged = new Glb();
    const bone = rigged.node('Bone', null);
    const shape = box();
    const weights = { type: 'VEC4', of: shape.points.flatMap(() => [1, 0, 0, 0]) } as const;
    const joints = rigged.accessors.push({ bufferView: rigged.view(Buffer.alloc(shape.points.length * 4)), componentType: 5121, count: shape.points.length, type: 'VEC4' }) - 1;
    const body = rigged.mesh(shape, 'Body', { attributes: { WEIGHTS_0: weights } });
    const primitives = rigged.meshes[body]!.primitives as Array<{ attributes: Record<string, number> }>;
    primitives[0]!.attributes.JOINTS_0 = joints;
    rigged.node('Body', body, { skin: 0 });
    const b = await checked({ bytes: rigged.bytes({ skins: [{ joints: [bone] }] }) });
    expect(b.version).toMatchObject({ state: 'CHECKED', manifest: { kind: 'SKINNED_MESH' } });
    const none = await checked({ targetProfiles: [] });
    expect((await getAssetPreparing(ctx, game, b.id, b.version.id))).toMatchObject({ no: 'RIGGED_MODEL', places: [{ run: null }] });
    expect(await getAssetPreparing(ctx, game, none.id, none.version.id)).toMatchObject({ no: 'NO_ENGINE', levels: false });
    const before = await prisma.agentRun.count({ where: { bookId: game } });
    for (const [work, why] of [
        [prepare(a, [CLEAN, LODS]), '409 LEVELS_NOT_ASKED'],
        [prepare(a, [CLEAN], { sha256: 'a'.repeat(64) }), '409 VERSION_CHANGED'],
        [prepare(a, [{ id: 'material.assign_maps', version: 1, baseColour: 'b'.repeat(64), normal: null, packed: null }]), '409 PICTURE_UNKNOWN'],
        [prepare(none, [CLEAN]), '409 NO_ENGINE'],
        [prepare(b, [CLEAN]), '409 RIGGED_MODEL'],
        [prepare(a, [CLEAN], { projectLinkId: 'nowhere' }), '404'],
        [startAssetPreparing(ctx, game, b.id, a.version.id, { projectLinkId: linkId, sha256: a.version.sha256, steps: [CLEAN], fbx: false }), '404'],
    ] as const)
        expect(await refusal(work)).toBe(why);
    await expect(prepare(a, [LODS, CLEAN])).rejects.toMatchObject({ name: 'ZodError' });
    await updateGameAsset(ctx, game, a.id, { baseVersion: 1, state: 'RETIRED' });
    expect(await refusal(prepare(a, [CLEAN]))).toBe('409 ASSET_RETIRED');
    expect(await prisma.agentRun.count({ where: { bookId: game } })).toBe(before);
    expect(sent).toEqual([]);
});

describe('whatever goes wrong, the asset stays as it was', () => {
    const wrong = async (a: { id: string; version: VersionView }, over: Partial<ToolHostDeps> = {}) => {
        const before = blobs();
        await prepare(a, [CLEAN, UVS]);
        const outcomes = await hostWorks(over);
        const { versions } = await getGameAsset(ctx, game, a.id);
        expect(versions.map((v) => [v.number, v.state])).toEqual([[1, 'CHECKED']]);
        expect(blobs()).toEqual(before);
        return outcomes;
    };

    it('a host that breaks as it writes the version down, and the next one that does not', async () => {
        // A model of its own: a file that was there before is nobody's to take away.
        const a = await checked({ bytes: crateGlb({ high: [0.35, 1, 0.5] }) });
        jest.spyOn(GameAssetVersionRepository, 'create').mockRejectedValueOnce(new Error('the database went away'));
        expect(await wrong(a)).toEqual(['game-run:CALL_FAILED']);
        // Not a call left open: a look changed nothing that somebody would have to settle.
        expect(await prisma.agentToolCall.count({ where: { run: { bookId: game }, status: { in: ['INTENDED', 'UNKNOWN'] } } })).toBe(0);
        await prepare(a, [CLEAN]);
        expect(await hostWorks()).toEqual(['game-run:DONE', 'asset-check:CHECKED']);
        expect((await newestOf(a.id)).number).toBe(2);
    });

    it('Blender refuses, or what it left is another file than it said', async () => {
        const a = await checked();
        runner.next = async (_folder, said) => {
            Object.assign(said.result, { status: 'FAILED', error: { code: 'RIGGED_MODEL', detail: 'it has bones' }, outputs: [] });
            said.exitCode = 5;
        };
        expect(await wrong(a)).toEqual(['game-run:CALL_FAILED']);
        expect(await lastRun(a)).toMatchObject({ status: 'STOPPED', errorCode: 'INVALID_ARGS', detail: 'RIGGED_MODEL' });
        runner.next = (folder) => writeFileSync(path.join(folder, 'out', '0.glb'), 'something else');
        expect(await wrong(a)).toEqual(['game-run:CALL_FAILED']);
        expect(await lastRun(a)).toMatchObject({ errorCode: 'TOOL_ERROR', detail: 'OUTPUT_DISAGREES' });
    });

    it('another file stands in the folder than the one that was looked at', async () => {
        const a = await checked({ bytes: crateGlb({ high: [0.36, 1, 0.5] }) });
        const offer: ToolHostDeps['offer'] = (o) => {
            const found = offerTools(false, runner.start)(o)!;
            const observe = found.adapter.observe.bind(found.adapter);
            const later: typeof observe = async (session, command, options) => {
                const seen = await observe(session, command, options);
                writeFileSync(path.join(o.jobsRoot, options.callId, 'out', '0.glb'), crateGlb({ high: [0.37, 1, 0.5] }));
                return seen;
            };
            return { ...found, adapter: Object.assign(Object.create(found.adapter), { observe: later }) };
        };
        expect(await wrong(a, { offer })).toEqual(['game-run:CALL_FAILED']);
        expect(await lastRun(a)).toMatchObject({ errorCode: 'TOOL_ERROR', detail: 'FILE_CHANGED' });
    });

    it('the asset was put away, or its own file went or was damaged, while the run waited', async () => {
        const a = await checked();
        const before = blobs();
        await prepare(a, [CLEAN]);
        await updateGameAsset(ctx, game, a.id, { baseVersion: 1, state: 'RETIRED' });
        expect(await hostWorks()).toEqual(['game-run:CALL_FAILED']);
        expect(await lastRun(a)).toMatchObject({ errorCode: 'INVALID_ARGS', detail: 'ASSET_RETIRED' });
        expect(blobs()).toEqual(before);
        expect(runner.jobs).toEqual([]);

        const b = await checked({ bytes: crateGlb({ high: [0.31, 1, 0.5] }) });
        const file = blobPath(folders.appData, game, b.version.manifest!.representations[0]!.sha256);
        writeFileSync(file, 'damaged');
        await prepare(b, [CLEAN]);
        await hostWorks();
        expect(await lastRun(b)).toMatchObject({ errorCode: 'INVALID_ARGS', detail: 'FILE_GONE' });
        await rm(file);
        await prepare(b, [CLEAN]);
        await hostWorks();
        expect(await lastRun(b)).toMatchObject({ errorCode: 'INVALID_ARGS', detail: 'FILE_GONE' });
        expect(runner.jobs).toEqual([]);
    });

    it('the one who asked may no longer use the tools once Blender is done: what was made is not kept', async () => {
        const a = await checked({ bytes: crateGlb({ high: [0.38, 1, 0.5] }) });
        const { id: userId } = await createBareUser();
        const membership = await addMember(ctx.workspaceId, userId, 'EDITOR');
        const editor = workspaceCtx({ userId, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug }, 'EDITOR');
        const before = blobs();
        await startAssetPreparing(editor, game, a.id, a.version.id, { projectLinkId: linkId, sha256: a.version.sha256, steps: [CLEAN, UVS], fbx: false });
        runner.next = async () => void (await prisma.workspaceMembership.update({ where: { id: membership.id }, data: { role: 'READER' } }));
        expect(await hostWorks()).toEqual(['game-run:CALL_FAILED']);
        expect(runner.jobs).toHaveLength(1);
        expect(await lastRun(a)).toMatchObject({ status: 'STOPPED', errorCode: 'TOOL_ERROR', detail: 'NOT_PERMITTED' });
        expect((await getGameAsset(ctx, game, a.id)).versions.map((v) => [v.number, v.state])).toEqual([[1, 'CHECKED']]);
        expect(blobs()).toEqual(before);
        expect(await jobsLeft()).toEqual([]);
    });

    it('it was put away while Blender worked: what was made is not kept', async () => {
        const a = await checked({ bytes: crateGlb({ high: [0.32, 1, 0.5] }) });
        runner.next = async () => void (await updateGameAsset(ctx, game, a.id, { baseVersion: 1, state: 'RETIRED' }));
        expect(await wrong(a)).toEqual(['game-run:CALL_FAILED']);
        expect(await lastRun(a)).toMatchObject({ errorCode: 'TOOL_ERROR', detail: 'ASSET_RETIRED' });
        expect(await jobsLeft()).toEqual([]);
    });
});

it('engines changed while Blender worked: the files are for those it is for now; and with no queue the version waits to be checked', async () => {
    const a = await checked({ targetProfiles: ['unity-desktop-urp'], bytes: crateGlb({ high: [0.33, 1, 0.5] }) });
    runner.next = async () => {
        await updateGameAsset(ctx, game, a.id, { baseVersion: 1, targetProfiles: ['unreal-desktop-nanite'] });
        queueIsAway = true;
    };
    await prepare(a, [CLEAN, LODS]);
    expect(await hostWorks()).toEqual(['game-run:DONE']);
    expect(await newestOf(a.id)).toMatchObject({ number: 2, state: 'REGISTERED', manifest: { representations: [{ path: `engine-unreal/${a.key}.glb` }] } });
});

it('an asset whose name ends as a level does is a model, and is made ready like any other', async () => {
    const asset = await makeAsset(ctx, game, { targetProfiles: ['unity-desktop-urp'], elementId: await assetEntry(ctx, game, 'Wall LOD1', { asset_type: 'prop', height_metres: 1 }) });
    expect(asset.key).toBe('wall_lod1');
    const file = path.join(folders.top, 'wall.glb');
    writeFileSync(file, crateGlb({ high: [0.385, 1, 0.5] }));
    await askForAssetFiles(ctx, game, asset.id, { files: [{ role: 'master', path: file }], origin: 'IMPORTED', licence: 'cc-by-4.0', author: 'A Maker', sourceUrl: 'https://models.example/crate', obtainedAt: '2026-12-29' });
    expect(await hostWorks()).toEqual(['asset-file:REGISTERED', 'asset-check:CHECKED']);
    const first = await newestOf(asset.id);
    // Its file is called by its key, and is the model itself: no first level of a model that is not there.
    expect(first.manifest!.lods.map((l) => [l.file, l.level])).toEqual([['master/wall_lod1.glb', 0]]);
    expect(await getAssetPreparing(ctx, game, asset.id, first.id)).toMatchObject({ no: null });
    await prepare({ id: asset.id, version: first }, [CLEAN, UVS, LODS], { fbx: true });
    expect(await hostWorks()).toEqual(['game-run:DONE', 'asset-check:CHECKED']);
    const now = await newestOf(asset.id);
    const at = (l: string, end: string) => `engine-unity/wall_lod1${l}.${end}`;
    expect(now.manifest!.representations.map((r) => r.path)).toEqual([...['', '_LOD1', '_LOD2'].map((l) => at(l, 'glb')), ...['', '_LOD1', '_LOD2'].map((l) => at(l, 'fbx')), 'engine-unity/T_Wall_Lod1_BC.png']);
    expect(now.manifest!.lods.map((l) => [l.file, l.level])).toEqual([[at('', 'glb'), 0], [at('_LOD1', 'glb'), 1], [at('_LOD2', 'glb'), 2]]);
    expect(now.manifest!.prepared!.beside.map((b) => [b.file, b.glb])).toEqual([...['', '_LOD1', '_LOD2'].map((l) => [at(l, 'fbx'), at(l, 'glb')]), ['engine-unity/T_Wall_Lod1_BC.png', at('', 'glb')]]);
    // And it can be made ready again from what was made.
    expect(await getAssetPreparing(ctx, game, asset.id, now.id)).toMatchObject({ no: null });
});

describe('killed at each command, by a counter (14.H, item 5, H6)', () => {
    type Death = 'BLENDER' | 'RUNNER' | 'HOST';
    /** Every file under the project, with its hash; our own `.inkquisitor/`, which every run writes as it sits down, aside. */
    const project = (): string[] =>
        readdirSync(root, { recursive: true, withFileTypes: true })
            .filter((e) => e.isFile() && !path.relative(root, e.parentPath).startsWith('.inkquisitor'))
            .map((e) => path.join(e.parentPath, e.name))
            .map((f) => `${path.relative(root, f)} ${sha256Of(readFileSync(f))}`)
            .sort();
    /**
     * The fake runner, stopped once the commands before `at` are done: the files of later ones are not there, the first file
     * of command `at` is half written, and there is no result. How it ends is `death`'s: Blender killed by a signal, our
     * runner gone with Python's code, or the tool host itself stopped while it waited.
     */
    function dying(at: number, death: Death, host: AbortController, seen: { commands: number }): ToolHostDeps['offer'] {
        const start: typeof runner.start = async (executable, place, o) => {
            runner.next = async (folder, said) => {
                const commands = (JSON.parse(readFileSync(path.join(folder, 'job.json'), 'utf8')) as { commands: { params: Record<string, unknown> }[] }).commands;
                seen.commands = commands.length;
                const by = (file: string) => commands.findIndex((c) => Object.values(c.params).includes(file));
                for (const o of said.result.outputs) {
                    const made = by(o.file);
                    if (made > at || made === -1) await rm(path.join(folder, o.file), { force: true });
                    else if (made === at) writeFileSync(path.join(folder, o.file), readFileSync(path.join(folder, o.file)).subarray(0, Math.floor(o.bytes / 2)));
                }
                await rm(path.join(folder, 'result.json'), { force: true });
                said.asLeft = true;
                said.exitCode = death === 'RUNNER' ? 3 : 0;
                if (death === 'HOST') host.abort();
            };
            const ended = await runner.start(executable, place, o);
            return death === 'BLENDER' ? { end: 'STOPPED', exitCode: null, gone: true } : ended;
        };
        return offerTools(false, start);
    }

    it.each<Death>(['BLENDER', 'RUNNER', 'HOST'])('%s killed at each command: no folder used twice, no half file a version, the project as it was', async (death) => {
        const a = await checked({ bytes: crateGlb({ high: [0.44 + ['BLENDER', 'RUNNER', 'HOST'].indexOf(death) / 100, 1, 0.5] }) });
        const [blobsBefore, projectBefore] = [blobs(), project()];
        const seen = { commands: Number.POSITIVE_INFINITY };
        for (let at = 0; at < seen.commands; at++) {
            const host = new AbortController();
            await prepare(a, [CLEAN, UVS, LODS]);
            const outcomes = await hostWorks({ offer: dying(at, death, host, seen), signal: host.signal });
            // A host stopped while Blender worked ends the run as the look that was cut off: CALL_FAILED, nothing done.
            expect([at, outcomes]).toEqual([at, ['game-run:CALL_FAILED']]);
            expect(await lastRun(a)).toMatchObject({ status: 'STOPPED' });
            expect((await getGameAsset(ctx, game, a.id)).versions.map((v) => [v.number, v.state])).toEqual([[1, 'CHECKED']]);
            expect(blobs()).toEqual(blobsBefore);
            expect(project()).toEqual(projectBefore);
            expect(await prisma.agentToolCall.count({ where: { run: { bookId: game }, status: { in: ['INTENDED', 'UNKNOWN'] } } })).toBe(0);
        }
        expect(seen.commands).toBeGreaterThan(3);
        // every try had a folder of its own, and the next one that is not killed makes the one version
        expect(new Set(runner.jobs).size).toBe(runner.jobs.length);
        await prepare(a, [CLEAN, UVS, LODS]);
        expect(await hostWorks()).toEqual(['game-run:DONE', 'asset-check:CHECKED']);
        expect(new Set(runner.jobs).size).toBe(runner.jobs.length);
        expect((await newestOf(a.id)).number).toBe(2);
        expect(project()).toEqual(projectBefore);
    });
});
