/**
 * THE ENGINE ROUTES (Phase 13.2), called: each answers in the desktop application's test lane; each is a 404 where the
 * tools are not offered (the hosted service, a person's own copy until they are released, or the `GAME` switch off), for
 * the OWNER of a game that has runs, and nothing is written or sent; and each is a 404 for a novel. Who may call them is `api-route-authorization.test.ts`'s.
 */
const session: { userId: string | null } = { userId: null };
jest.mock('@/auth', () => ({
    auth: async () => (session.userId ? { user: { id: session.userId, email: 'x@example.test', name: null }, expires: '' } : null),
}));

const sent: Array<[string, Record<string, unknown>, string | undefined]> = [];
let queueIsDown = false;
jest.mock('@/app-layer/jobs/queue', () => ({
    enqueue: async (name: string, payload: Record<string, unknown>, o?: { jobId?: string }) => {
        if (queueIsDown) throw new Error('no queue');
        sent.push([name, payload, o?.jobId]);
    },
}));

import path from 'node:path';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { TOOLS_RELEASED } from '@/lib/game/release';
import { exportsOf, readRoute, routeHandlerFiles, urlAndParamsFor } from '../helpers/api-routes';
import { seedEngineRows, type EngineRows } from '../helpers/engine-rows';
import { LOCAL, LOCAL_LANE, ONLINE, runInLocalLane } from '../helpers/edition';
import { REPO_ROOT } from '../helpers/repo-files';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

const FOLDER = 'src/app/api/w/[workspaceSlug]/books/[bookId]/engine/';
const routes = routeHandlerFiles()
    .filter((f) => f.startsWith(FOLDER))
    .flatMap((file) => exportsOf(readRoute(file), file).handlers.map((h) => ({ file, method: h.method, tail: `${h.method} ${file.slice(FOLDER.length).replace('/route.ts', '')}` })));

let owner: Awaited<ReturnType<typeof createAccount>>;
let game: string;
let novel: string;
let rows: EngineRows;
const kept = { ...process.env };
const put = (k: string, v: string | undefined): void => {
    if (v === undefined) delete process.env[k];
    else Object.assign(process.env, { [k]: v });
};

runInLocalLane();
beforeAll(async () => {
    owner = await createAccount();
    const ctx = workspaceCtx(owner);
    game = (await createBook(ctx, { title: 'The Drowned Tower', medium: 'GAME' })).id;
    novel = (await createBook(ctx, { title: 'A novel' })).id;
    rows = await seedEngineRows(ctx, game, 'routes');
    session.userId = owner.userId;
});
afterEach(() => {
    for (const k of ['NODE_ENV', 'APP_URL', 'NEXTAUTH_URL', 'GAME']) put(k, kept[k]);
    for (const [k, v] of Object.entries(LOCAL_LANE)) put(k, v);
    sent.length = 0;
    queueIsDown = false;
});
afterAll(() => prisma.$disconnect());

const BODIES: Record<string, unknown> = {
    'POST projects': { tool: 'BLENDER', rootPath: '/projects/another tower' },
    'PUT projects/[projectLinkId]/folder': { filesAllowed: true, bibleAllowed: true },
    'PUT projects/[projectLinkId]/checkpoints': { folder: '/copies/another disk' },
    'POST runs/[runId]/rollback': { do: 'LOOK' },
    'POST runs/[runId]/calls/[callId]/decision': { decision: 'APPROVED', commandSha256: '0'.repeat(64), stateSha256: '0'.repeat(64) },
};
async function call(r: (typeof routes)[number], bookId: string): Promise<{ status: number; body: Record<string, unknown> }> {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const handler = (require(path.join(REPO_ROOT, r.file)) as Record<string, (req: NextRequest, c: { params: Promise<Record<string, string>> }) => Promise<Response>>)[r.method];
    const { url, params } = urlAndParamsFor(r.file, (p) => ({ workspaceSlug: owner.workspaceSlug, bookId, runId: rows.runId, callId: rows.callId, projectLinkId: rows.projectLinkId })[p] ?? `probe-${p}`);
    const res = await handler(
        new NextRequest(`http://localhost${url}`, { method: r.method, headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.91' }, body: r.method === 'GET' ? undefined : JSON.stringify(r.tail === 'POST runs' ? { projectLinkId: rows.projectLinkId } : (BODIES[r.tail] ?? {})) }),
        { params: Promise.resolve(params) },
    );
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}
const written = async () => [await prisma.gameProjectLink.count({ where: { workspaceId: owner.workspaceId } }), (await prisma.agentRun.findUniqueOrThrow({ where: { id: rows.runId } })).status, await prisma.toolApproval.count({ where: { runId: rows.runId } })];

it('these are all of them', () => {
    expect(routes.map((r) => r.tail).sort()).toEqual([
        'GET projects', 'GET runs', 'GET runs/[runId]', 'POST projects', 'POST projects/[projectLinkId]/bible', 'POST projects/[projectLinkId]/folder', 'POST projects/[projectLinkId]/unlink',
        'POST runs', 'POST runs/[runId]/calls/[callId]/check', 'POST runs/[runId]/calls/[callId]/close', 'POST runs/[runId]/calls/[callId]/decision', 'POST runs/[runId]/rollback', 'POST runs/[runId]/stop',
        'PUT projects/[projectLinkId]/checkpoints', 'PUT projects/[projectLinkId]/folder',
    ]);
});

describe('not offered', () => {
    const HOST = { NODE_ENV: 'production', APP_URL: 'https://app.example.test', NEXTAUTH_URL: 'https://app.example.test' };

    it.each([
        ['the hosted service', { ...HOST, ...ONLINE }],
        ['the hosted service with GAME=on', { ...HOST, ...ONLINE, GAME: 'on' }],
        ['the hosted edition’s own test server', ONLINE],
        ['somebody’s own desktop application, until the tools are released', { ...LOCAL, NODE_ENV: 'production', APP_URL: 'http://localhost:3000', NEXTAUTH_URL: 'http://localhost:3000' }],
        ['the test lane with games switched off', { GAME: 'off' }],
    ] as Array<[string, Record<string, string | undefined>]>)('on %s every route is a 404, nothing is written and nothing is sent', async (_what, e) => {
        expect(TOOLS_RELEASED).toBe(false);
        const before = await written();
        for (const [k, v] of Object.entries(e)) put(k, v);
        for (const r of routes) expect([r.tail, (await call(r, game)).status]).toEqual([r.tail, 404]);
        expect(await written()).toEqual(before);
        expect(sent).toEqual([]);
    });
});

it('a novel has none of them', async () => {
    for (const r of routes) expect([r.tail, (await call(r, novel)).status]).toEqual([r.tail, 404]);
});

const at = async (tail: string) => call(routes.find((r) => r.tail === tail)!, game);

it('in the test lane each answers for a game', async () => {
    expect(await at('GET projects')).toMatchObject({ status: 200, body: { projects: [{ id: rows.projectLinkId, tool: 'BLENDER' }] } });
    expect(await at('GET runs')).toMatchObject({ status: 200, body: { runs: [{ id: rows.runId }] } });
    expect(await at('GET runs/[runId]')).toMatchObject({ status: 200, body: { run: { id: rows.runId, status: 'QUEUED' } } });
    expect(await at('POST runs/[runId]/calls/[callId]/decision')).toMatchObject({ status: 409, body: { error: { details: { reason: 'PLAN_CHANGED' } } } });
    expect(await at('POST projects/[projectLinkId]/unlink')).toMatchObject({ status: 409, body: { error: { details: { reason: 'RUN_IN_PROGRESS' } } } });
    // Nothing to close: the call is as it was.
    expect(await at('POST runs/[runId]/calls/[callId]/close')).toMatchObject({ status: 200, body: { run: { calls: [{ status: 'PROPOSED' }] } } });
    // Beside a run that is not over, our own files stay as they are, and no other run starts.
    for (const tail of ['PUT projects/[projectLinkId]/folder', 'POST projects/[projectLinkId]/folder', 'POST projects/[projectLinkId]/bible', 'POST runs', 'PUT projects/[projectLinkId]/checkpoints', 'POST runs/[runId]/rollback']) {
        expect([tail, await at(tail)]).toMatchObject([tail, { status: 409, body: { error: { details: { reason: 'RUN_IN_PROGRESS' } } } }]);
    }
    // Nothing is unknown, so nothing is asked.
    expect(await at('POST runs/[runId]/calls/[callId]/check')).toMatchObject({ status: 202 });
    expect(sent).toEqual([]);
    expect(await at('POST projects')).toMatchObject({ status: 201 });
    expect(await at('POST projects')).toMatchObject({ status: 200 });
    expect((await at('POST runs/[runId]/stop')).status).toBe(200);
    expect((await prisma.agentRun.findUniqueOrThrow({ where: { id: rows.runId } })).stopReason).toBe('AUTHOR_STOPPED');
});

it('what is sent to the tool host is ids, after the rows are there', async () => {
    const ids = { workspaceId: owner.workspaceId, projectLinkId: rows.projectLinkId, userId: owner.userId };
    expect(await at('POST projects/[projectLinkId]/bible')).toMatchObject({ status: 400, body: { error: { details: { reason: 'BIBLE_NOT_ALLOWED' } } } });
    expect((await at('PUT projects/[projectLinkId]/folder')).status).toBe(202);
    expect(await prisma.gameProjectLink.findUniqueOrThrow({ where: { id: rows.projectLinkId } })).toMatchObject({ filesAllowed: true, bibleAllowed: true, bibleWrittenAt: null });
    expect((await at('POST projects/[projectLinkId]/folder')).status).toBe(202);
    expect((await at('POST projects/[projectLinkId]/bible')).status).toBe(202);
    expect(await at('PUT projects/[projectLinkId]/checkpoints')).toMatchObject({ status: 200 });
    // Where the copies go is encrypted, so it is read back through the page's own route.
    expect(await at('GET projects')).toMatchObject({ body: { projects: expect.arrayContaining([expect.objectContaining({ id: rows.projectLinkId, checkpointRoot: '/copies/another disk' })]) } });
    expect(await at('POST runs/[runId]/rollback')).toMatchObject({ status: 202, body: { run: { checkpoints: [{ id: rows.checkpointId, rollback: { state: 'ASKED' } }] } } });
    const started = await at('POST runs');
    expect(started.status).toBe(201);
    const { id } = started.body.run as { id: string };
    expect(sent).toEqual([
        ['project-folder', ids, undefined],
        ['project-folder', ids, undefined],
        ['project-bible', ids, undefined],
        ['run-rollback', { workspaceId: owner.workspaceId, checkpointId: rows.checkpointId }, undefined],
        ['game-run', { workspaceId: owner.workspaceId, runId: id }, `game-run-${id}`],
    ]);
    await prisma.agentRun.update({ where: { id }, data: { status: 'STOPPED', stopReason: 'AUTHOR_STOPPED', finishedAt: new Date() } });
});

it('a run whose job cannot be sent does not wait for a host that was never told', async () => {
    queueIsDown = true;
    expect((await at('POST runs')).status).toBe(500);
    const [run] = await prisma.agentRun.findMany({ where: { projectLinkId: rows.projectLinkId }, orderBy: { createdAt: 'desc' }, take: 1 });
    expect(run).toMatchObject({ status: 'STOPPED', stopReason: 'HOST_STOPPED' });
});
