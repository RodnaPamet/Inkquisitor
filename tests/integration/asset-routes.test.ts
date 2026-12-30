/**
 * THE ASSET ROUTES (Phase 14.1), called: each answers in the desktop application's test lane; each is a 404 where the tools
 * are not offered, for the OWNER of a game that has assets, and nothing is written or sent; and each is a 404 for a novel. A
 * READER sees them and changes nothing, and is not told where files are on the author's computer. The page is on the same
 * terms (`getAssetsPage`). Who else may call them is `api-route-authorization.test.ts`'s.
 */
const session: { userId: string | null } = { userId: null };
jest.mock('@/auth', () => ({
    auth: async () => (session.userId ? { user: { id: session.userId, email: 'x@example.test', name: null }, expires: '' } : null),
}));
const sent: Array<[string, Record<string, unknown>]> = [];
jest.mock('@/app-layer/jobs/queue', () => ({ enqueue: async (name: string, payload: Record<string, unknown>) => void sent.push([name, payload]) }));

import path from 'node:path';
import { NextRequest } from 'next/server';
import { getAssetsPage } from '@/app-layer/usecases/asset-page';
import { createBook } from '@/app-layer/usecases/books';
import { prisma } from '@/lib/db';
import { exportsOf, readRoute, routeHandlerFiles, urlAndParamsFor } from '../helpers/api-routes';
import { assetEntry, makeAsset, readyVersion } from '../helpers/game-assets';
import { LOCAL, LOCAL_LANE, ONLINE, runInLocalLane } from '../helpers/edition';
import { REPO_ROOT } from '../helpers/repo-files';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';

const FOLDER = 'src/app/api/w/[workspaceSlug]/books/[bookId]/assets/';
const routes = routeHandlerFiles()
    .filter((f) => f.startsWith(FOLDER))
    .flatMap((file) => exportsOf(readRoute(file), file).handlers.map((h) => ({ file, method: h.method, tail: `${h.method} ${file.slice(FOLDER.length).replace(/\/?route\.ts$/, '')}`.trim() })));

let owner: Awaited<ReturnType<typeof createAccount>>;
let reader: string;
let game: string;
let novel: string;
let entry: string;
let spare: string;
let assetId: string;
let version: { id: string; sha256: string | null };
const kept = { ...process.env };
const put = (k: string, v: string | undefined): void => {
    if (v === undefined) delete process.env[k];
    else Object.assign(process.env, { [k]: v });
};
runInLocalLane();
beforeAll(async () => {
    owner = await createAccount();
    const ctx = workspaceCtx(owner);
    ({ id: reader } = await createBareUser());
    await addMember(owner.workspaceId, reader, 'READER');
    game = (await createBook(ctx, { title: 'The Drowned Tower', medium: 'GAME' })).id;
    novel = (await createBook(ctx, { title: 'A novel' })).id;
    entry = await assetEntry(ctx, game, 'Old mill');
    spare = await assetEntry(ctx, game, 'Water wheel');
    assetId = (await makeAsset(ctx, game, { elementId: entry })).id;
    version = await readyVersion(ctx, game, assetId);
});
beforeEach(() => {
    session.userId = owner.userId;
    sent.length = 0;
});
afterEach(() => {
    for (const k of ['NODE_ENV', 'APP_URL', 'NEXTAUTH_URL', 'GAME']) put(k, kept[k]);
    for (const [k, v] of Object.entries(LOCAL_LANE)) put(k, v);
});
afterAll(() => prisma.$disconnect());

const files = { files: [{ role: 'engine-unity', path: '/home/ada/mill.glb' }], origin: 'EDITED', parentVersion: 1 };
const bodyOf = (tail: string): unknown =>
    ({ POST: { elementId: spare }, 'POST errands': { do: 'LIBRARY_SEARCH', kind: 'SKY', word: 'dusk' }, 'POST errands/[errandId]/confirm': { files: [{ index: 0, assetId, role: 'master' }], licence: 'own-work', author: null, sourceUrl: null, obtainedAt: '2026-12-30' }, 'PATCH [assetId]': { baseVersion: 1, budgetClass: 'prop.large' }, 'POST [assetId]/files': files, 'POST [assetId]/versions/[versionId]/decision': { decision: 'APPROVED', sha256: version.sha256 }, 'POST [assetId]/versions/[versionId]/prepare': { projectLinkId: 'nowhere', sha256: version.sha256, steps: [{ id: 'mesh.clean', version: 1, mergeMetres: 0, normals: 'KEEP' }], fbx: false }, 'POST versions/[versionId]/preview': { sha256: 'a'.repeat(64) } })[tail] ?? {};
async function call(r: (typeof routes)[number], bookId: string): Promise<{ status: number; body: Record<string, unknown> }> {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const handler = (require(path.join(REPO_ROOT, r.file)) as Record<string, (req: NextRequest, c: { params: Promise<Record<string, string>> }) => Promise<Response>>)[r.method];
    const { url, params } = urlAndParamsFor(r.file, (p) => ({ workspaceSlug: owner.workspaceSlug, bookId, assetId, versionId: version.id })[p] ?? `probe-${p}`);
    const res = await handler(new NextRequest(`http://localhost${url}`, { method: r.method, headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.92' }, body: r.method === 'GET' ? undefined : JSON.stringify(bodyOf(r.tail)) }), { params: Promise.resolve(params) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}
const at = (tail: string) => call(routes.find((r) => r.tail === tail)!, game);
const written = async () => [await prisma.gameAsset.count({ where: { bookId: game } }), await prisma.gameAsset.findUniqueOrThrow({ where: { id: assetId } }), await prisma.gameAssetVersion.findUniqueOrThrow({ where: { id: version.id } })];

it('these are all of them, and none takes a file', () => {
    expect(routes.map((r) => r.tail).sort()).toEqual(['GET', 'GET [assetId]', 'GET [assetId]/versions/[versionId]', 'GET [assetId]/versions/[versionId]/prepare', 'PATCH [assetId]', 'POST', 'POST [assetId]/files', 'POST [assetId]/versions/[versionId]/check', 'POST [assetId]/versions/[versionId]/decision', 'POST [assetId]/versions/[versionId]/prepare', 'GET versions/[versionId]/preview', 'GET versions/[versionId]/preview/[file]', 'POST versions/[versionId]/preview', 'GET credits', 'GET errands/[errandId]', 'GET library/pictures/[id]', 'POST errands', 'POST errands/[errandId]/confirm'].sort());
});

it.each([
    ['the hosted service', { NODE_ENV: 'production', APP_URL: 'https://app.example.test', NEXTAUTH_URL: 'https://app.example.test', ...ONLINE, GAME: 'on' }],
    ['somebody’s own desktop application, until the tools are released', { ...LOCAL, NODE_ENV: 'production', APP_URL: 'http://localhost:3000', NEXTAUTH_URL: 'http://localhost:3000' }],
    ['the test lane with games switched off', { GAME: 'off' }],
] as Array<[string, Record<string, string | undefined>]>)('on %s every route and the page are a 404, and nothing is written or sent', async (_what, e) => {
    const before = await written();
    for (const [k, v] of Object.entries(e)) put(k, v);
    for (const r of routes) expect([r.tail, (await call(r, game)).status]).toEqual([r.tail, 404]);
    await expect(getAssetsPage(workspaceCtx(owner), game)).rejects.toMatchObject({ status: 404 });
    expect(await written()).toEqual(before);
    expect(sent).toEqual([]);
});

it('a novel has none of them', async () => {
    for (const r of routes) expect([r.tail, (await call(r, novel)).status]).toEqual([r.tail, 404]);
    await expect(getAssetsPage(workspaceCtx(owner), novel)).rejects.toMatchObject({ status: 404 });
});

it('in the test lane each answers for a game, and what is sent to the tool host is ids', async () => {
    expect(await at('GET')).toMatchObject({ status: 200, body: { entries: [{ id: entry, name: 'Old mill' }, { id: spare, name: 'Water wheel' }], entriesTruncated: false, assets: [{ id: assetId, versions: { CHECKED: 1 } }] } });
    expect(await at('POST [assetId]/files')).toEqual({ status: 202, body: { asked: true } });
    expect(sent).toEqual([['asset-file', { workspaceId: owner.workspaceId, assetId, userId: owner.userId }]]);
    expect(await at('GET [assetId]')).toMatchObject({ status: 200, body: { asset: { key: 'old_mill' }, ask: { state: 'WAITING', asked: files }, newest: { id: version.id, state: 'CHECKED' } } });
    expect(await at('POST [assetId]/versions/[versionId]/check')).toMatchObject({ status: 409, body: { error: { details: { reason: 'NOT_WAITING' } } } });
    // Whether it can be made ready is answered with no Blender folder linked; a run needs one.
    expect(await at('GET [assetId]/versions/[versionId]/prepare')).toMatchObject({ status: 200, body: { no: null, places: [] } });
    expect(await at('POST [assetId]/versions/[versionId]/prepare')).toMatchObject({ status: 404 });
    expect(await at('POST [assetId]/versions/[versionId]/decision')).toMatchObject({ status: 200, body: { version: { state: 'APPROVED' } } });
    expect(await at('GET [assetId]/versions/[versionId]')).toMatchObject({ status: 200, body: { version: { number: 1, state: 'APPROVED' } } });
    expect(await at('PATCH [assetId]')).toMatchObject({ status: 200, body: { asset: { budgetClass: 'prop.large', version: 2 } } });
    expect(await at('POST')).toMatchObject({ status: 201, body: { asset: { elementId: spare, key: 'water_wheel' } } });
});

it('a reader reads all of it but where the files are, and changes none of it', async () => {
    session.userId = reader;
    expect(await at('GET [assetId]')).toMatchObject({ status: 200, body: { ask: { state: 'WAITING', asked: null } } });
    // The page offers it to nobody who may not start it, and neither does the route.
    expect((await at('GET [assetId]/versions/[versionId]/prepare')).status).toBe(403);
    expect(JSON.stringify((await at('GET [assetId]')).body)).not.toContain('/home/ada');
    for (const r of routes.filter((x) => x.method !== 'GET')) expect([r.tail, (await call(r, game)).status]).toEqual([r.tail, 403]);
    const ctx = workspaceCtx({ ...owner, userId: reader }, 'READER');
    expect(await getAssetsPage(ctx, game)).toMatchObject({ canRun: false, open: { ask: { asked: null } } });
    expect(await getAssetsPage(workspaceCtx(owner), game)).toMatchObject({ canRun: true, list: { entries: [{}, {}] }, licences: expect.arrayContaining([expect.objectContaining({ code: 'cc-by-sa-4.0', allowed: true })]) });
});
