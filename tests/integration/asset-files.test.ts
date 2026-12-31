/**
 * An asset's files from the author's path to a checked version (Phase 14.1), against a real database and real folders: what
 * is asked, what the tool host copies, what the checks make of it, and what is left when something goes wrong on the way.
 */
const sentJobs: Array<{ name: string; payload: Record<string, string> }> = [];
let queueIsAway = false;
jest.mock('@/app-layer/jobs/queue', () => ({
    enqueue: async (name: string, payload: Record<string, string>) => {
        if (queueIsAway) throw new Error('no queue');
        sentJobs.push({ name, payload });
    },
}));
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { executeAssetCheck, executeAssetFile, settleAssetWorkLeftBehind } from '@/app-layer/tool-host/assets';
import { askForAssetCheck, askForAssetFiles } from '@/app-layer/usecases/asset-files';
import { decideAssetVersion, getGameAsset, updateGameAsset } from '@/app-layer/usecases/game-assets';
import type { AssetCheckPayload, AssetFilePayload } from '@/app-layer/jobs/types';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { prisma } from '@/lib/db';
import { AppError } from '@/lib/errors/types';
import { blobPath, takeIn } from '@/lib/game/asset/blobs';
import { CHECK_LIMITS } from '@/lib/game/asset/check-limits';
import { removeProjectData } from '@/lib/tools/app-data';
import { sha256Of } from '@/lib/tools/command';
import { encodePng } from '@/lib/png';
import { crateGlb } from '../helpers/asset-files';
import { runInLocalLane } from '../helpers/edition';
import { assetEntry, makeAsset } from '../helpers/game-assets';
import { claiming } from '../helpers/glb';
import { hostDeps } from '../helpers/tool-host';
import { makeGame } from '../helpers/tool-runs';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

let ctx: WorkspaceRequestContext;
let game: string;
let folder: string;
let appData: string;
runInLocalLane();
beforeAll(async () => {
    folder = mkdtempSync(path.join(tmpdir(), 'ink-asset-files-'));
    appData = path.join(folder, 'app-data');
    mkdirSync(appData);
    ctx = workspaceCtx(await createAccount());
    game = await makeGame(ctx);
});
beforeEach(() => {
    sentJobs.length = 0;
    queueIsAway = false;
});
afterAll(async () => {
    rmSync(folder, { recursive: true, force: true });
    await prisma.$disconnect();
});

const onDisk = (name: string, bytes: Uint8Array): string => {
    const at = path.join(folder, name);
    writeFileSync(at, bytes);
    return at;
};
const mine = (files: Array<[string, string]>, over: Record<string, unknown> = {}) => ({ files: files.map(([role, p]) => ({ role, path: p })), origin: 'IMPORTED', licence: 'own-work', author: null, sourceUrl: null, obtainedAt: '2026-12-29', ...over });
const prop = async (over: Record<string, unknown> = {}) => makeAsset(ctx, game, { targetProfiles: ['unreal-desktop-nanite'], elementId: await assetEntry(ctx, game, `Crate ${Math.floor(performance.now() * 1000)}`, { asset_type: 'prop', height_metres: 1, triangle_limit: 100, ...over }) });
const deps = (over: Parameters<typeof hostDeps>[1] = {}) => hostDeps(appData, over);
/** The host takes every job there is, until there is none. */
async function hostWorks(over: Parameters<typeof hostDeps>[1] = {}): Promise<string[]> {
    const outcomes: string[] = [];
    for (let job = sentJobs.shift(); job; job = sentJobs.shift()) {
        const r = job.name === 'asset-file' ? await executeAssetFile(job.payload as unknown as AssetFilePayload, deps(over)) : await executeAssetCheck(job.payload as unknown as AssetCheckPayload, deps(over));
        outcomes.push(`${job.name}:${r.outcome}`);
    }
    return outcomes;
}
const refusal = async (work: Promise<unknown>) => {
    const err = await work.then(() => null, (e: unknown) => e);
    if (!(err instanceof AppError)) throw err ?? new Error('it was not refused');
    return { status: err.status, ...(err.details as Record<string, unknown> | undefined) };
};
const blobs = (): string[] => {
    const root = path.join(appData, 'projects', game, 'blobs');
    return existsSync(root) ? readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name) : [];
};

it('a file the author names is copied under its own hash, checked, and stands ready to be approved; theirs is not touched', async () => {
    const asset = await prop();
    const bytes = crateGlb();
    const crate = onDisk('my crate & lid.glb', bytes);
    await askForAssetFiles(ctx, game, asset.id, mine([['engine-unreal', crate]]));
    // Ids alone travel in the job, and what was asked is kept encrypted.
    expect(sentJobs).toEqual([{ name: 'asset-file', payload: { workspaceId: ctx.workspaceId, assetId: asset.id, userId: ctx.userId } }]);
    const [{ ask }] = await prisma.$queryRaw<Array<{ ask: string }>>`SELECT "ask" FROM "GameAsset" WHERE "id" = ${asset.id}`;
    expect(ask).toMatch(/^v2:/);
    expect((await getGameAsset(ctx, game, asset.id)).ask).toMatchObject({ state: 'WAITING', asked: { files: [{ path: crate }] } });

    expect(await hostWorks()).toEqual(['asset-file:REGISTERED', 'asset-check:CHECKED']);
    const { newest, ask: left } = await getGameAsset(ctx, game, asset.id);
    expect(left).toBeNull();
    expect(newest).toMatchObject({ number: 1, state: 'CHECKED', checkSetVersion: CHECK_LIMITS.version, engines: [{ ready: true }] });
    expect(newest!.manifest).toMatchObject({ kind: 'STATIC_MESH', sourceSha256: sha256Of(bytes), representations: [{ role: 'engine-unreal', path: `engine-unreal/${asset.key}.glb`, sha256: sha256Of(bytes), bytes: bytes.length }], meshes: [{ name: 'Crate_LOD0', triangles: 12 }] });
    expect(newest!.manifest!.results.find((r) => r.check === 'height')).toMatchObject({ verdict: 'PASS', allowed: 1 });
    expect(readFileSync(blobPath(appData, game, sha256Of(bytes)))).toEqual(bytes);
    expect(readFileSync(crate)).toEqual(bytes);
    expect(await decideAssetVersion(ctx, game, asset.id, newest!.id, { decision: 'APPROVED', sha256: newest!.sha256 })).toMatchObject({ state: 'APPROVED' });
    expect((await prisma.auditLog.findMany({ where: { entityId: asset.id, action: 'GAME_ASSET_FILES_ASKED' }, select: { detailsJson: true } }))).toEqual([{ detailsJson: { bookId: game, files: 1, origin: 'IMPORTED' } }]);
});

it('one file added twice is kept once, and a changed copy is a version of its own with its parent’s licence and nobody’s approval', async () => {
    const asset = await prop();
    const crate = onDisk('twice.glb', crateGlb({ high: [0.4, 1, 0.5] }));
    const before = blobs().length;
    await askForAssetFiles(ctx, game, asset.id, mine([['engine-unreal', crate], ['master', crate]], { licence: 'cc-by-4.0', author: 'A Maker', sourceUrl: 'https://models.example/crate' }));
    expect(await hostWorks()).toEqual(['asset-file:REGISTERED', 'asset-check:CHECKED']);
    expect(blobs()).toHaveLength(before + 1);
    const { newest } = await getGameAsset(ctx, game, asset.id);
    await decideAssetVersion(ctx, game, asset.id, newest!.id, { decision: 'APPROVED', sha256: newest!.sha256 });
    writeFileSync(crate, crateGlb({ high: [0.45, 1, 0.5] }));
    await askForAssetFiles(ctx, game, asset.id, { files: [{ role: 'engine-unreal', path: crate }], origin: 'EDITED', parentVersion: 1 });
    await hostWorks();
    const now = await getGameAsset(ctx, game, asset.id);
    expect(now.newest).toMatchObject({ number: 2, state: 'CHECKED', origin: 'EDITED', licence: { code: 'cc-by-4.0' }, manifest: { parentVersion: 1, author: 'A Maker' } });
    expect(now.approved).toMatchObject({ number: 1 });
});

it('a file that claims too much, one that is not there and one that is no file are refused by name, and nothing of them is kept', async () => {
    const asset = await prop();
    const before = blobs().length;
    const good = onDisk('good.glb', crateGlb({ low: [-0.3, 0, -0.5] }));
    mkdirSync(path.join(folder, 'folder.glb'));
    const cases: Array<[Array<[string, string]>, string, number]> = [
        [[['engine-unreal', onDisk('bomb.glb', claiming(2_000_000_000))]], 'TOO_MANY_TRIANGLES', 0],
        [[['engine-unreal', good], ['master', path.join(folder, 'nothing here.glb')]], 'FILE_MISSING', 1],
        [[['engine-unreal', path.join(folder, 'folder.glb')]], 'NOT_A_FILE', 0],
        [[['engine-unreal', onDisk('text.glb', Buffer.from('a letter'))]], 'NOT_GLB', 0],
    ];
    for (const [files, reason, file] of cases) {
        await askForAssetFiles(ctx, game, asset.id, mine(files));
        expect(await hostWorks()).toEqual([`asset-file:${reason}`]);
        // The words the author typed are still there to be put right.
        expect((await getGameAsset(ctx, game, asset.id)).ask).toMatchObject({ state: 'REFUSED', reason, file, asked: { files: files.map(([role, p]) => ({ role, path: p })) } });
    }
    expect(blobs()).toHaveLength(before);
    expect((await getGameAsset(ctx, game, asset.id)).versions).toEqual([]);
});

it('what a check fails on holds the version back, and one that could not be read says so', async () => {
    const asset = await prop();
    const twin = onDisk('twin.glb', crateGlb({ also: (g) => void g.node('CRATE_LOD0', null) }));
    await askForAssetFiles(ctx, game, asset.id, mine([['engine-unreal', twin]]));
    expect(await hostWorks()).toEqual(['asset-file:REGISTERED', 'asset-check:CHECK_FAILED']);
    await askForAssetFiles(ctx, game, asset.id, mine([['engine-unreal', onDisk('sound.glb', crateGlb({ low: [-0.45, 0, -0.5] }))]]));
    await executeAssetFile(sentJobs.shift()!.payload as unknown as AssetFilePayload, deps());
    // Somebody changed the copy between the two jobs.
    const sha256 = sha256Of(crateGlb({ low: [-0.45, 0, -0.5] }));
    writeFileSync(blobPath(appData, game, sha256), crateGlb());
    expect(await hostWorks()).toEqual(['asset-check:CHECK_FAILED']);
    const { newest } = await getGameAsset(ctx, game, asset.id);
    expect(newest!.manifest!.results.find((r) => r.check === 'opens')).toMatchObject({ verdict: 'FAIL', reason: 'FILE_CHANGED' });
});

it('what is asked is held to what a path is, what may be read, and what the asset is', async () => {
    const asset = await prop();
    const ask = (p: string, over: Record<string, unknown> = {}) => refusal(askForAssetFiles(ctx, game, asset.id, mine([['engine-unreal', p]], over)));
    expect(await ask('crate.glb')).toEqual({ status: 400, reason: 'PATH_INVALID', problem: 'NOT_ABSOLUTE', index: 0 });
    expect(await ask('/home/ana/../crate.glb')).toMatchObject({ reason: 'PATH_INVALID', problem: 'DOT_SEGMENT' });
    expect(await ask('//server/crate.glb')).toMatchObject({ problem: 'NETWORK_PATH' });
    expect(await ask('/home/ana/crate.fbx')).toEqual({ status: 400, reason: 'OPEN_IN_BLENDER', index: 0 });
    expect(await ask('/home/ana/crate.zip')).toEqual({ status: 400, reason: 'FORMAT_NOT_TAKEN', index: 0 });
    expect(await ask('/home/ana/crate.glb', { parentVersion: 4 })).toEqual({ status: 400, reason: 'PARENT_UNKNOWN' });
    await expect(askForAssetFiles(ctx, game, asset.id, mine([['preview', '/home/ana/crate.glb']]))).rejects.toThrow();
    await expect(askForAssetFiles(ctx, game, asset.id, { ...mine([['master', '/a.glb']]), bytes: 'AAAA' })).rejects.toThrow();
    await updateGameAsset(ctx, game, asset.id, { baseVersion: 1, state: 'RETIRED' });
    expect(await ask('/home/ana/crate.glb')).toEqual({ status: 409, reason: 'ASSET_RETIRED' });
    expect(sentJobs).toEqual([]);
});

it('asked again before the host began, the last words stand; while it reads, nothing takes their place', async () => {
    const asset = await prop();
    await askForAssetFiles(ctx, game, asset.id, mine([['engine-unreal', '/nowhere/first.glb']]));
    await askForAssetFiles(ctx, game, asset.id, mine([['engine-unreal', onDisk('second.glb', crateGlb({ low: [-0.35, 0, -0.5] }))]]));
    expect(await hostWorks()).toEqual(['asset-file:REGISTERED', 'asset-file:NOTHING_ASKED', 'asset-check:CHECKED']);
    await askForAssetFiles(ctx, game, asset.id, mine([['engine-unreal', '/nowhere/third.glb']]));
    await prisma.gameAsset.update({ where: { id: asset.id }, data: { askState: 'READING' } });
    expect(await refusal(askForAssetFiles(ctx, game, asset.id, mine([['engine-unreal', '/nowhere/fourth.glb']])))).toEqual({ status: 409, reason: 'FILES_BEING_READ' });
});

it('with no queue the author is told at once, and a version that waits is checked when it is asked for', async () => {
    const asset = await prop();
    queueIsAway = true;
    const crate = onDisk('waits.glb', crateGlb({ low: [-0.25, 0, -0.5] }));
    await askForAssetFiles(ctx, game, asset.id, mine([['engine-unreal', crate]]));
    expect((await getGameAsset(ctx, game, asset.id)).ask).toMatchObject({ state: 'REFUSED', reason: 'NOT_SENT' });
    queueIsAway = false;
    await askForAssetFiles(ctx, game, asset.id, mine([['engine-unreal', crate]]));
    await executeAssetFile(sentJobs.shift()!.payload as unknown as AssetFilePayload, deps());
    sentJobs.length = 0;
    const { newest } = await getGameAsset(ctx, game, asset.id);
    expect(newest).toMatchObject({ state: 'REGISTERED' });
    queueIsAway = true;
    expect(await askForAssetCheck(ctx, game, asset.id, newest!.id)).toEqual({ sent: false });
    queueIsAway = false;
    expect(await askForAssetCheck(ctx, game, asset.id, newest!.id)).toEqual({ sent: true });
    expect(await hostWorks()).toEqual(['asset-check:CHECKED']);
    expect(await refusal(askForAssetCheck(ctx, game, asset.id, newest!.id))).toEqual({ status: 409, reason: 'NOT_WAITING', state: 'CHECKED' });
});

it('a host that is called off gives everything back, and one that died is cleared up after by the next', async () => {
    const asset = await prop();
    const crate = onDisk('called-off.glb', crateGlb({ low: [-0.2, 0, -0.5] }));
    const off = new AbortController();
    off.abort();
    await askForAssetFiles(ctx, game, asset.id, mine([['engine-unreal', crate]]));
    expect(await hostWorks({ signal: off.signal })).toEqual(['asset-file:HOST_STOPPED']);
    expect((await getGameAsset(ctx, game, asset.id)).ask).toMatchObject({ state: 'REFUSED', reason: 'HOST_STOPPED' });
    await askForAssetFiles(ctx, game, asset.id, mine([['engine-unreal', crate]]));
    await executeAssetFile(sentJobs.shift()!.payload as unknown as AssetFilePayload, deps());
    expect(await hostWorks({ signal: off.signal })).toEqual(['asset-check:HOST_STOPPED']);
    const { newest } = await getGameAsset(ctx, game, asset.id);
    expect(newest).toMatchObject({ state: 'REGISTERED' });

    // It died: one version under its hands, one ask, and half a file.
    await prisma.gameAssetVersion.update({ where: { id: newest!.id }, data: { state: 'CHECKING' } });
    const other = await prop();
    await askForAssetFiles(ctx, game, other.id, mine([['engine-unreal', crate]]));
    sentJobs.length = 0;
    await prisma.gameAsset.update({ where: { id: other.id }, data: { askState: 'READING' } });
    const staging = path.join(appData, 'projects', game, 'blobs', 'staging');
    mkdirSync(staging, { recursive: true });
    writeFileSync(path.join(staging, 'half'), 'x');
    expect(await settleAssetWorkLeftBehind(appData)).toBeGreaterThanOrEqual(2);
    expect(existsSync(staging)).toBe(false);
    expect((await getGameAsset(ctx, game, asset.id)).newest).toMatchObject({ state: 'REGISTERED' });
    expect((await getGameAsset(ctx, game, other.id)).ask).toMatchObject({ state: 'REFUSED', reason: 'HOST_STOPPED' });
});

it('a file is copied as it was when it was opened, and not at all while it grows or may not be read', async () => {
    const at = onDisk('moving.glb', crateGlb());
    const signal = new AbortController().signal;
    expect(await takeIn(appData, game, at, signal)).toMatchObject({ ok: true, sha256: sha256Of(crateGlb()) });
    // Larger than one piece of the copy, and whole all the same.
    const large = crateGlb({ picture: encodePng(1_024, 1_024, 3, (x, y) => [(x * y) % 251, (x * 7 + y * y) % 253, (x ^ (y * 5)) % 256]) });
    expect(large.length).toBeGreaterThan(1024 * 1024);
    expect(await takeIn(appData, game, onDisk('large.glb', large), signal)).toMatchObject({ ok: true, sha256: sha256Of(large), bytes: large.length });
    expect(readFileSync(blobPath(appData, game, sha256Of(large))).equals(large)).toBe(true);
    // Another program is still writing it.
    const growing = { aborted: false, throwIfAborted: () => appendFileSync(at, 'more') } as unknown as AbortSignal;
    expect(await takeIn(appData, game, at, growing)).toEqual({ ok: false, reason: 'FILE_CHANGED' });
    // Moved under a name of a kind that is taken (14.6 refuses an unknown ending before it reads a byte).
    const away = at.replace(/moving\.glb$/, 'moved-away.glb');
    renameSync(at, away);
    expect(await takeIn(appData, game, at, signal)).toEqual({ ok: false, reason: 'FILE_MISSING' });
    if (process.getuid?.() !== 0) {
        chmodSync(away, 0);
        expect(await takeIn(appData, game, away, signal)).toEqual({ ok: false, reason: 'NOT_ALLOWED_TO_READ' });
    }
});

it('the purge of a game takes its files with it', async () => {
    expect(blobs().length).toBeGreaterThan(0);
    expect(await removeProjectData(game, appData)).toBe(true);
    expect(blobs()).toEqual([]);
});
