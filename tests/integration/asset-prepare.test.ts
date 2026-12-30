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
import { readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { GameAssetVersionRepository } from '@/app-layer/repositories/game-asset.repository';
import { executeAssetCheck, executeAssetFile } from '@/app-layer/tool-host/assets';
import { offerTools, type ToolHostDeps } from '@/app-layer/tool-host/deps';
import { executeGameRun } from '@/app-layer/tool-host/run';
import { askForAssetFiles } from '@/app-layer/usecases/asset-files';
import { getAssetPreparing, startAssetPreparing } from '@/app-layer/usecases/asset-prepare';
import { decideAssetVersion, getGameAsset, updateGameAsset, type VersionView } from '@/app-layer/usecases/game-assets';
import { linkGameProject } from '@/app-layer/usecases/game-projects';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { prisma } from '@/lib/db';
import { AppError } from '@/lib/errors/types';
import { blobPath } from '@/lib/game/asset/blobs';
import type { TargetProfile } from '@/lib/game/asset/vocabulary';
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
    writeFileSync(file, over.bytes ?? crateGlb());
    await askForAssetFiles(ctx, game, asset.id, { files: [{ role: 'master', path: file }], origin: 'IMPORTED', licence: 'cc-by-4.0', author: 'A Maker', sourceUrl: 'https://models.example/crate', obtainedAt: '2026-12-29' });
    await hostWorks();
    return { id: asset.id, key: asset.key, version: await newestOf(asset.id) };
}
const prepare = (a: { id: string; version: VersionView }, steps: readonly PrepareStep[], over: Record<string, unknown> = {}) => startAssetPreparing(ctx, game, a.id, a.version.id, { projectLinkId: linkId, sha256: a.version.sha256, steps, ...over });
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
    expect(manifest).toMatchObject({ kind: 'STATIC_MESH', parentVersion: 1, author: 'A Maker', sourceSha256: a.version.manifest!.sourceSha256, prepared: { uvs: 'MADE', notMade: [] } });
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
    expect(one!.prepared).toEqual({ uvs: 'KEPT', notMade: [{ level: 1, reason: 'TOO_SMALL' }, { level: 2, reason: 'TOO_SMALL' }] });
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
        [startAssetPreparing(ctx, game, b.id, a.version.id, { projectLinkId: linkId, sha256: a.version.sha256, steps: [CLEAN] }), '404'],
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
        await startAssetPreparing(editor, game, a.id, a.version.id, { projectLinkId: linkId, sha256: a.version.sha256, steps: [CLEAN, UVS] });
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
