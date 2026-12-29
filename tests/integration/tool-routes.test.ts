/**
 * THE ENGINE ROUTES (Phase 13.2), called: each answers on a test server; each is a 404 once the tools are not offered (not
 * released and not a test server, or the `GAME` switch off), for the OWNER of a game that has runs, and nothing is
 * written; and each is a 404 for a novel. Who may call them is `api-route-authorization.test.ts`'s.
 */
const session: { userId: string | null } = { userId: null };
jest.mock('@/auth', () => ({
    auth: async () => (session.userId ? { user: { id: session.userId, email: 'x@example.test', name: null }, expires: '' } : null),
}));

import path from 'node:path';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { TOOLS_RELEASED } from '@/lib/game/release';
import { exportsOf, readRoute, routeHandlerFiles, urlAndParamsFor } from '../helpers/api-routes';
import { seedEngineRows, type EngineRows } from '../helpers/engine-rows';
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

beforeAll(async () => {
    owner = await createAccount();
    const ctx = workspaceCtx(owner);
    game = (await createBook(ctx, { title: 'The Drowned Tower', medium: 'GAME' })).id;
    novel = (await createBook(ctx, { title: 'A novel' })).id;
    rows = await seedEngineRows(ctx, game, 'routes');
    session.userId = owner.userId;
});
afterEach(() => {
    for (const k of ['NODE_ENV', 'APP_URL', 'NEXTAUTH_URL', 'GAME']) {
        if (kept[k] === undefined) delete process.env[k];
        else Object.assign(process.env, { [k]: kept[k] });
    }
});
afterAll(() => prisma.$disconnect());

const BODIES: Record<string, unknown> = {
    'POST projects': { tool: 'BLENDER', rootPath: '/projects/another tower' },
    'POST runs/[runId]/calls/[callId]/decision': { decision: 'APPROVED', commandSha256: '0'.repeat(64), stateSha256: '0'.repeat(64) },
};
async function call(r: (typeof routes)[number], bookId: string): Promise<{ status: number; body: Record<string, unknown> }> {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const handler = (require(path.join(REPO_ROOT, r.file)) as Record<string, (req: NextRequest, c: { params: Promise<Record<string, string>> }) => Promise<Response>>)[r.method];
    const { url, params } = urlAndParamsFor(r.file, (p) => ({ workspaceSlug: owner.workspaceSlug, bookId, runId: rows.runId, callId: rows.callId, projectLinkId: rows.projectLinkId })[p] ?? `probe-${p}`);
    const res = await handler(
        new NextRequest(`http://localhost${url}`, { method: r.method, headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.91' }, body: r.method === 'GET' ? undefined : JSON.stringify(BODIES[r.tail] ?? {}) }),
        { params: Promise.resolve(params) },
    );
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}
const written = async () => [await prisma.gameProjectLink.count({ where: { workspaceId: owner.workspaceId } }), (await prisma.agentRun.findUniqueOrThrow({ where: { id: rows.runId } })).status, await prisma.toolApproval.count({ where: { runId: rows.runId } })];

it('none of them starts a run: nothing would carry one out yet', () => {
    expect(routes.map((r) => r.tail).sort()).toEqual([
        'GET projects', 'GET runs', 'GET runs/[runId]', 'POST projects', 'POST projects/[projectLinkId]/unlink',
        'POST runs/[runId]/calls/[callId]/close', 'POST runs/[runId]/calls/[callId]/decision', 'POST runs/[runId]/stop',
    ]);
});

describe('not offered', () => {
    const HOST = { NODE_ENV: 'production', APP_URL: 'https://app.example.test', NEXTAUTH_URL: 'https://app.example.test' };

    it.each([
        ['a real host, where the tools are not released', HOST],
        ['a real host that sets GAME=on', { ...HOST, GAME: 'on' }],
        ['a test server with games switched off', { GAME: 'off' }],
    ] as Array<[string, Record<string, string>]>)('on %s every route is a 404 and nothing is written', async (_what, e) => {
        expect(TOOLS_RELEASED).toBe(false);
        const before = await written();
        Object.assign(process.env, e);
        for (const r of routes) expect([r.tail, (await call(r, game)).status]).toEqual([r.tail, 404]);
        expect(await written()).toEqual(before);
    });
});

it('a novel has none of them', async () => {
    for (const r of routes) expect([r.tail, (await call(r, novel)).status]).toEqual([r.tail, 404]);
});

it('on a test server each answers for a game', async () => {
    const at = async (tail: string) => call(routes.find((r) => r.tail === tail)!, game);
    expect(await at('GET projects')).toMatchObject({ status: 200, body: { projects: [{ id: rows.projectLinkId, tool: 'BLENDER' }] } });
    expect(await at('GET runs')).toMatchObject({ status: 200, body: { runs: [{ id: rows.runId }] } });
    expect(await at('GET runs/[runId]')).toMatchObject({ status: 200, body: { run: { id: rows.runId, status: 'QUEUED' } } });
    expect(await at('POST runs/[runId]/calls/[callId]/decision')).toMatchObject({ status: 409, body: { error: { details: { reason: 'PLAN_CHANGED' } } } });
    expect(await at('POST projects/[projectLinkId]/unlink')).toMatchObject({ status: 409, body: { error: { details: { reason: 'RUN_IN_PROGRESS' } } } });
    // Nothing to close: the call is as it was.
    expect(await at('POST runs/[runId]/calls/[callId]/close')).toMatchObject({ status: 200, body: { run: { calls: [{ status: 'PROPOSED' }] } } });
    expect(await at('POST projects')).toMatchObject({ status: 201 });
    expect(await at('POST projects')).toMatchObject({ status: 200 });
    expect((await at('POST runs/[runId]/stop')).status).toBe(200);
    expect((await prisma.agentRun.findUniqueOrThrow({ where: { id: rows.runId } })).stopReason).toBe('AUTHOR_STOPPED');
});
