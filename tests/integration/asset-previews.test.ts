/**
 * What is shown of an asset's files (Phase 14.5), against a real database, real folders and the real routes: asked for once,
 * made by the tool host, served a file at a time. Another game's version, a path for a name and a file that was changed are
 * each as unknown as one that never was; and nothing here touches the version or anybody's approval.
 */
const session: { userId: string | null } = { userId: null };
jest.mock('@/auth', () => ({
    auth: async () => (session.userId ? { user: { id: session.userId, email: 'x@example.test', name: null }, expires: '' } : null),
}));
const sentJobs: Array<{ name: string; payload: Record<string, string> }> = [];
let queueIsAway = false;
jest.mock('@/app-layer/jobs/queue', () => ({
    enqueue: async (name: string, payload: Record<string, string>) => {
        if (queueIsAway) throw new Error('no queue');
        sentJobs.push({ name, payload });
    },
}));
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { GET as getFile } from '@/app/api/w/[workspaceSlug]/books/[bookId]/assets/versions/[versionId]/preview/[file]/route';
import { GET as getPreviews, POST as askFor } from '@/app/api/w/[workspaceSlug]/books/[bookId]/assets/versions/[versionId]/preview/route';
import { executeAssetCheck, executeAssetFile, executeAssetPreview, settleAssetWorkLeftBehind } from '@/app-layer/tool-host/assets';
import { askForAssetFiles } from '@/app-layer/usecases/asset-files';
import { decideAssetVersion, getGameAsset } from '@/app-layer/usecases/game-assets';
import type { AssetCheckPayload, AssetFilePayload, AssetPreviewPayload } from '@/app-layer/jobs/types';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { prisma } from '@/lib/db';
import type { PreviewView } from '@/lib/game/asset/preview-list';
import { markerModelGlb } from '@/lib/game/marker-model';
import { removeProjectData } from '@/lib/tools/app-data';
import { sha256Of } from '@/lib/tools/command';
import { crateGlb } from '../helpers/asset-files';
import { runInLocalLane } from '../helpers/edition';
import { assetEntry, makeAsset } from '../helpers/game-assets';
import { hostDeps } from '../helpers/tool-host';
import { makeGame } from '../helpers/tool-runs';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';

let owner: Awaited<ReturnType<typeof createAccount>>;
let ctx: WorkspaceRequestContext;
let reader: string;
let game: string;
let other: string;
let folder: string;
let appData: string;
let marker: { assetId: string; versionId: string; sha256: string; of: string };
const kept = process.env.FILE_STORAGE_ROOT;
runInLocalLane();

/** A game's asset with one version of one file, as the tool host leaves it. */
async function versionOf(bookId: string, name: string, bytes: Buffer) {
    const asset = await makeAsset(ctx, bookId, { targetProfiles: ['unreal-desktop-nanite'], elementId: await assetEntry(ctx, bookId, name, { asset_type: 'prop' }) });
    const at = path.join(folder, `${name}.glb`);
    writeFileSync(at, bytes);
    await askForAssetFiles(ctx, bookId, asset.id, { files: [{ role: 'engine-unreal', path: at }], origin: 'IMPORTED', licence: 'own-work', author: null, sourceUrl: null, obtainedAt: '2026-12-29' });
    for (let job = sentJobs.shift(); job; job = sentJobs.shift()) await (job.name === 'asset-file' ? executeAssetFile(job.payload as unknown as AssetFilePayload, hostDeps(appData)) : executeAssetCheck(job.payload as unknown as AssetCheckPayload, hostDeps(appData)));
    const { newest } = await getGameAsset(ctx, bookId, asset.id);
    return { assetId: asset.id, versionId: newest!.id, sha256: newest!.sha256!, of: sha256Of(bytes) };
}
beforeAll(async () => {
    folder = mkdtempSync(path.join(tmpdir(), 'ink-asset-previews-'));
    appData = path.join(folder, 'app-data');
    mkdirSync(appData);
    process.env.FILE_STORAGE_ROOT = appData;
    owner = await createAccount();
    ctx = workspaceCtx(owner);
    ({ id: reader } = await createBareUser());
    await addMember(owner.workspaceId, reader, 'READER');
    game = await makeGame(ctx);
    other = await makeGame(ctx);
    marker = await versionOf(game, 'Marker', markerModelGlb());
});
beforeEach(() => {
    session.userId = owner.userId;
    sentJobs.length = 0;
    queueIsAway = false;
});
afterAll(async () => {
    if (kept === undefined) delete process.env.FILE_STORAGE_ROOT;
    else process.env.FILE_STORAGE_ROOT = kept;
    rmSync(folder, { recursive: true, force: true });
    await prisma.$disconnect();
});

const request = (url: string, body?: unknown) => new NextRequest(`http://localhost${url}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.93' }, body: body === undefined ? undefined : JSON.stringify(body) });
const where = (bookId: string, versionId: string) => ({ workspaceSlug: owner.workspaceSlug, bookId, versionId });
const base = (bookId: string, versionId: string) => `/api/w/${owner.workspaceSlug}/books/${bookId}/assets/versions/${versionId}/preview`;
async function previews(bookId = game, versionId = marker.versionId): Promise<{ status: number; files: PreviewView[] }> {
    const res = await getPreviews(request(base(bookId, versionId)), { params: Promise.resolve(where(bookId, versionId)) });
    return { status: res.status, files: ((await res.json()) as { files: PreviewView[] }).files };
}
const file = (name: string, bookId = game, versionId = marker.versionId): Promise<Response> => getFile(request(`${base(bookId, versionId)}/${encodeURIComponent(name)}`), { params: Promise.resolve({ ...where(bookId, versionId), file: name }) });
async function ask(sha256: unknown, bookId = game, versionId = marker.versionId): Promise<{ status: number; body: unknown }> {
    const res = await askFor(request(base(bookId, versionId), { sha256 }), { params: Promise.resolve(where(bookId, versionId)) });
    return { status: res.status, body: await res.json() };
}
const hostMakes = async (over: Partial<AssetPreviewPayload> = {}, deps: Parameters<typeof hostDeps>[1] = {}) =>
    executeAssetPreview({ workspaceId: ctx.workspaceId, bookId: game, versionId: marker.versionId, sha256: marker.of, userId: owner.userId, ...over }, hostDeps(appData, deps));
const placeOf = (bookId = game, sha = marker.of) => path.join(appData, 'projects', bookId, 'previews', sha);
const ready = async (): Promise<Extract<PreviewView, { preview: 'READY' }>> => {
    await hostMakes();
    const [view] = (await previews()).files;
    if (view?.preview !== 'READY') throw new Error(JSON.stringify(view));
    return view;
};

it('asked for once, made by the host, and served a file at a time, each under the hash that names it', async () => {
    expect(await previews()).toEqual({ status: 200, files: [{ path: expect.stringMatching(/^engine-unreal\//), role: 'engine-unreal', sha256: marker.of, preview: 'NONE' }] });
    expect(await ask(marker.of)).toEqual({ status: 202, body: { sent: true } });
    const payload = { workspaceId: ctx.workspaceId, bookId: game, versionId: marker.versionId, sha256: marker.of, userId: owner.userId };
    expect(sentJobs).toEqual([{ name: 'asset-preview', payload }]);
    const before = await prisma.gameAssetVersion.findUniqueOrThrow({ where: { id: marker.versionId } });

    expect(await executeAssetPreview(payload, hostDeps(appData))).toEqual({ ran: true, outcome: 'READY' });
    const [view] = (await previews()).files;
    expect(view).toMatchObject({ preview: 'READY', simplified: false, list: { levels: [{ triangles: 36 }], shown: { triangles: 36 } } });
    // A second look makes nothing again.
    expect(await hostMakes({}, { show: () => Promise.reject(new Error('not again')) })).toEqual({ ran: false, outcome: 'ALREADY_THERE' });

    const { open } = (view as Extract<PreviewView, { preview: 'READY' }>).list;
    const names = readdirSync(placeOf()).filter((n) => n !== 'preview.json');
    expect(names).toContain(open);
    for (const [name, type] of [[open, 'model/gltf+json'], [names.find((n) => n.endsWith('.bin'))!, 'application/octet-stream']]) {
        const res = await file(name!);
        expect([res.status, res.headers.get('content-type'), res.headers.get('x-content-type-options'), res.headers.get('cache-control')]).toEqual([200, type, 'nosniff', 'private, max-age=31536000, immutable']);
        expect(sha256Of(Buffer.from(await res.arrayBuffer()))).toBe(name!.split('.')[0]);
    }
    // It is no part of the version: nothing anybody approves has moved.
    expect(await prisma.gameAssetVersion.findUniqueOrThrow({ where: { id: marker.versionId } })).toEqual(before);
});

it('another game’s version, a path for a name and a name that is not listed are as unknown as one that never was', async () => {
    const { list } = await ready();
    const theirs = await versionOf(other, 'Crate', crateGlb());
    const unknown = { status: 404, body: await (await file(`${'0'.repeat(64)}.bin`)).json() };
    const said = async (res: Response) => ({ status: res.status, body: await res.json() });
    for (const name of ['../preview.json', 'preview.json', `../${marker.of}/${list.open}`, '..%2Fpreview.json', '/etc/hostname', `${list.open}/`, path.join(placeOf(), list.open)]) expect([name, await said(await file(name))]).toEqual([name, { ...unknown, body: expect.objectContaining({ error: expect.objectContaining({ code: 'NOT_FOUND' }) }) }]);
    // A real file, asked for of another game, of another game's version, and of a version that is not.
    for (const [bookId, versionId] of [[other, marker.versionId], [game, theirs.versionId], [other, theirs.versionId], [game, 'cnothing00000000000000001']] as const) {
        expect([(await file(list.open, bookId, versionId)).status, bookId === other && versionId === theirs.versionId ? 404 : (await previews(bookId, versionId)).status]).toEqual([404, 404]);
    }
    expect((await ask(theirs.of)).status).toBe(404);
    expect((await ask(theirs.of, game, theirs.versionId)).status).toBe(404);
    for (const bad of ['../x', '', 7, 'A'.repeat(64)]) expect((await ask(bad)).status).toBe(400);
    expect(sentJobs).toEqual([]);
    // The host asks all of it again.
    expect(await hostMakes({ versionId: theirs.versionId })).toEqual({ ran: false, outcome: 'NO_SUCH_FILE' });
    expect(await hostMakes({ sha256: theirs.of })).toEqual({ ran: false, outcome: 'NO_SUCH_FILE' });
    expect(await hostMakes({ userId: reader })).toEqual({ ran: false, outcome: 'NOT_PERMITTED' });
    expect(existsSync(placeOf(game, theirs.of))).toBe(false);
});

it('nobody who is not signed in reads any of it; a reader looks and starts nothing', async () => {
    const { list } = await ready();
    session.userId = null;
    expect([(await previews()).status, (await file(list.open)).status, (await ask(marker.of)).status]).toEqual([401, 401, 401]);
    const { id: stranger } = await createBareUser();
    session.userId = stranger;
    expect([(await previews()).status, (await file(list.open)).status, (await ask(marker.of)).status]).toEqual([404, 404, 404]);
    session.userId = reader;
    expect([(await previews()).status, (await file(list.open)).status, (await ask(marker.of)).status]).toEqual([200, 200, 403]);
    expect(sentJobs).toEqual([]);
});

it('one that was changed on the disk is served to nobody, is none until it is asked for again, and is then made anew', async () => {
    const { list } = await ready();
    const binary = readdirSync(placeOf()).find((n) => n.endsWith('.bin'))!;
    writeFileSync(path.join(placeOf(), binary), 'something else');
    expect((await file(binary)).status).toBe(404);
    expect((await previews()).files).toMatchObject([{ preview: 'NONE' }]);
    expect(await hostMakes()).toEqual({ ran: true, outcome: 'READY' });
    expect((await previews()).files).toMatchObject([{ preview: 'READY', list }]);
    expect((await file(binary)).status).toBe(200);
});

it('why there is none is kept for the page; a host that goes leaves nothing, and a queue that is away is said', async () => {
    rmSync(placeOf(), { recursive: true });
    expect(await hostMakes({}, { show: async () => ({ ok: false, reason: 'TOOK_TOO_LONG' }) })).toEqual({ ran: false, outcome: 'TOOK_TOO_LONG' });
    expect((await previews()).files).toMatchObject([{ preview: 'FAILED', reason: 'TOOK_TOO_LONG', at: expect.any(String) }]);
    rmSync(placeOf(), { recursive: true });
    const off = new AbortController();
    expect(await hostMakes({}, { signal: off.signal, show: async () => { off.abort(); return { ok: false, reason: 'TOOK_TOO_LONG' }; } })).toEqual({ ran: false, outcome: 'HOST_STOPPED' });
    expect((await previews()).files).toMatchObject([{ preview: 'NONE' }]);
    mkdirSync(path.join(appData, 'projects', game, 'previews', 'staging', 'left'), { recursive: true });
    await settleAssetWorkLeftBehind(appData);
    expect(existsSync(path.join(appData, 'projects', game, 'previews', 'staging'))).toBe(false);
    queueIsAway = true;
    expect(await ask(marker.of)).toEqual({ status: 202, body: { sent: false } });
});

it('an approval names what was shown: another hash is refused, whatever picture was looked at', async () => {
    await ready();
    const decide = (sha256: string) => decideAssetVersion(ctx, game, marker.assetId, marker.versionId, { decision: 'REJECTED', sha256 });
    await expect(decide(marker.of)).rejects.toMatchObject({ status: 409, details: { reason: 'ASSET_CHANGED' } });
    await expect(decide('0'.repeat(64))).rejects.toMatchObject({ status: 409, details: { reason: 'ASSET_CHANGED' } });
    expect(await decide(marker.sha256)).toMatchObject({ state: 'REJECTED' });
});

it('a game’s previews go with the rest of what is kept for it', async () => {
    await ready();
    await removeProjectData(game, appData);
    expect(existsSync(placeOf())).toBe(false);
    expect((await previews()).files).toMatchObject([{ preview: 'NONE' }]);
});
