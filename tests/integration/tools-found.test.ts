/**
 * THE PROGRAMS OF THIS COMPUTER, FROM THE PAGE TO THE ROWS AND BACK (Phase 13.4, D77): a real database, the host's own job, and
 * a made-up machine. What is found where is `tests/unit/tools/discovery/`'s. This holds what is kept: a program that is
 * gone stays as "not found" and comes back; what the author turned off stays off; what they chose stays chosen; a look
 * that is asked for while another is under way is not lost; and where the tools are not offered nothing is looked for.
 */
const session: { userId: string | null } = { userId: null };
jest.mock('@/auth', () => ({
    auth: async () => (session.userId ? { user: { id: session.userId, email: 'x@example.test', name: null }, expires: '' } : null),
}));
const sent: Array<{ name: string; payload: { workspaceId: string; userId: string } }> = [];
let queueIsDown = false;
jest.mock('@/app-layer/jobs/queue', () => ({
    enqueue: async (name: string, payload: { workspaceId: string; userId: string }) => {
        if (queueIsDown) throw new Error('no queue');
        sent.push({ name, payload });
    },
}));

import { NextRequest } from 'next/server';
import * as oneProgram from '@/app/api/w/[workspaceSlug]/tools/[connectionId]/route';
import * as lookRoute from '@/app/api/w/[workspaceSlug]/tools/look/route';
import * as toolsRoute from '@/app/api/w/[workspaceSlug]/tools/route';
import { executeToolsDiscover, findInstalled } from '@/app-layer/tool-host/discover';
import { linkGameProject } from '@/app-layer/usecases/game-projects';
import { recordToolConnection } from '@/app-layer/usecases/tool-call-steps';
import { askForLook, chooseTool, getTools, setToolUse, type FoundProgramView, type ToolsView } from '@/app-layer/usecases/tools';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { prisma } from '@/lib/db';
import { LOOK_STALE_MS } from '@/lib/tools/found-vocabulary';
import type { Sha256, Tool } from '@/lib/tools/contract';
import { ONLINE, runInLocalLane } from '../helpers/edition';
import { factsOf, seenToWork } from '../helpers/engine-records';
import { seedEngineRows } from '../helpers/engine-rows';
import { madeUpMachine, type MadeUp, type MadeUpMachine } from '../helpers/made-up-machine';
import { hostDeps } from '../helpers/tool-host';
import { makeGame } from '../helpers/tool-runs';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

const never = new AbortController().signal;
let ctx: WorkspaceRequestContext;
runInLocalLane();
beforeEach(async () => {
    const account = await createAccount();
    ctx = workspaceCtx(account);
    session.userId = account.userId;
    sent.length = 0;
    queueIsDown = false;
});
afterAll(() => prisma.$disconnect());

const on = (machine: MadeUpMachine) => hostDeps('/nowhere', { computer: () => machine });
/** The host takes every look that was sent, on this machine. */
async function hostLooks(m: MadeUp): Promise<MadeUpMachine> {
    const machine = madeUpMachine(m);
    for (let job = sent.shift(); job; job = sent.shift()) {
        expect(job.name).toBe('tools-discover');
        await executeToolsDiscover(job.payload, on(machine));
    }
    return machine;
}
const look = async (m: MadeUp): Promise<ToolsView> => {
    await askForLook(ctx);
    await hostLooks(m);
    return getTools(ctx);
};
const of = (view: ToolsView, tool: Tool): FoundProgramView[] => view.tools.find((t) => t.tool === tool)!.programs;
/** What an add-on offers, as its hash. */
const LIST = 'a'.repeat(64) as Sha256;
const MAYA = (year: number) => `/usr/autodesk/maya${year}/bin/maya`;
const linux = (...files: string[]): MadeUp => ({ platform: 'linux', files: Object.fromEntries(files.map((f) => [f, ''])) });
const trail = async () => (await prisma.auditLog.findMany({ where: { workspaceId: ctx.workspaceId, entityType: 'ToolConnection' }, orderBy: { createdAt: 'asc' } })).map((a) => a.action);

it('a look finds each version once, a second changes nothing, and a new version is a row beside the old one', async () => {
    expect(await getTools(ctx)).toMatchObject({ look: { status: null, open: false, finishedAt: null }, tools: [{ programs: [] }, { programs: [] }, { programs: [] }, { programs: [] }] });
    const first = of(await look(linux(MAYA(2026))), 'MAYA');
    expect(first).toMatchObject([{ toolVersion: '2026', executable: MAYA(2026), foundBy: 'FOLDER', state: 'FOUND', publisherChecked: false, chosenByAuthor: false, problem: null, bridge: null, lastAnswerAt: null }]);
    // "Seen to work" is counted from the records the page is handed: none, another version's, this version's.
    const seen = async (...records: Parameters<typeof factsOf>[0]) => of(await getTools(ctx, { records: factsOf(records) }), 'MAYA')[0].checked.commands;
    expect([await seen(), await seen(seenToWork('MAYA', '2027', ['project.check', 'views.capture'])), await seen(seenToWork('BLENDER', '2026', ['project.check'])), await seen(seenToWork('MAYA', '2026', ['project.check', 'views.capture']))]).toEqual([0, 0, 0, 2]);
    const again = await look(linux(MAYA(2026), MAYA(2027)));
    expect(of(again, 'MAYA').map((p) => [p.toolVersion, p.id === first[0].id]).sort()).toEqual([['2026', true], ['2027', false]]);
    expect(again.look).toMatchObject({ status: 'DONE', open: false, notes: [] });
    expect(Date.parse(again.look.finishedAt!)).toBeGreaterThan(Date.parse(first[0].lastSeenAt!));
});

it('one that was removed is "not found", not gone; it comes back as itself', async () => {
    const [found] = of(await look(linux(MAYA(2027))), 'MAYA');
    const [gone] = of(await look(linux()), 'MAYA');
    expect(gone).toMatchObject({ id: found.id, state: 'NOT_FOUND', toolVersion: '2027', lastSeenAt: found.lastSeenAt, problem: 'NOT_THERE' });
    expect(of(await look(linux(MAYA(2027))), 'MAYA')).toMatchObject([{ id: found.id, state: 'FOUND', problem: null }]);
});

it('what an adapter wrote down is not judged by a look', async () => {
    const bookId = await makeGame(ctx);
    await seedEngineRows(ctx, bookId, 'other');
    expect(of(await look(linux()), 'BLENDER')).toMatchObject([{ executable: '/opt/other/blender', foundBy: null, state: 'READY' }]);
});

it('what the add-on said of the version stands when a look knows less; another version is the author’s to look at again', async () => {
    const at = '/usr/bin/blender';
    const blender = (said: string): MadeUp => ({ ...linux(at), path: ['/usr/bin'], answers: { [at]: { exitCode: 0, text: said } } });
    const [found] = of(await look(blender('Blender 4.5.1 LTS')), 'BLENDER');
    await recordToolConnection(ctx.workspaceId, { tool: 'BLENDER', executable: at, toolVersion: '4.5.1', adapterVersion: '1', toolListSha256: LIST, supported: true, trusted: true });
    const after = async (said: string) => of(await look(blender(said)), 'BLENDER').map((p) => [p.id === found.id, p.toolVersion, p.state, p.problem]);
    expect(await after('')).toEqual([[true, '4.5.1', 'READY', 'NO_ANSWER']]);
    expect(await after('Blender 4.5')).toEqual([[true, '4.5.1', 'READY', null]]);
    expect(await after('Blender 4.5.1 LTS')).toEqual([[true, '4.5.1', 'READY', null]]);
    expect(await after('Blender 4.5.10 LTS')).toEqual([[true, '4.5.10', 'NEEDS_REVIEW', null]]);
});

it('turned off, it stays off: through a look, through its disappearing, for a run too; and turned on it is looked at again', async () => {
    const [found] = of(await look(linux(MAYA(2027))), 'MAYA');
    await setToolUse(ctx, found.id, { use: false });
    expect(sent).toHaveLength(1);
    const machine = await hostLooks(linux(MAYA(2027)));
    expect(of(await getTools(ctx), 'MAYA')).toMatchObject([{ state: 'OFF' }]);
    expect(await findInstalled(on(machine), ctx.workspaceId, 'MAYA', never)).toEqual([]);
    expect(of(await look(linux()), 'MAYA')).toMatchObject([{ state: 'OFF', problem: 'NOT_THERE' }]);
    await setToolUse(ctx, found.id, { use: true });
    // Said already: nothing is written for it twice.
    await setToolUse(ctx, found.id, { use: true });
    await hostLooks(linux(MAYA(2027)));
    expect(of(await getTools(ctx), 'MAYA')).toMatchObject([{ id: found.id, state: 'FOUND', problem: null }]);
    expect(await findInstalled(on(machine), ctx.workspaceId, 'MAYA', never)).toEqual([{ tool: 'MAYA', toolVersion: '2027', executable: MAYA(2027), supported: 'UNTESTED' }]);
    expect(await trail()).toEqual(['TOOL_TURNED_OFF', 'TOOL_TURNED_ON']);
});

describe('"Choose it myself"', () => {
    const mine = '/opt/制作 ツール/bin/maya';

    it('is shown at once as not looked at, then as what the host found; the audit names no path', async () => {
        await chooseTool(ctx, { tool: 'MAYA', path: mine });
        expect(of(await getTools(ctx), 'MAYA')).toMatchObject([{ executable: mine, state: 'NOT_FOUND', lastSeenAt: null, problem: null, toolVersion: null, chosenByAuthor: true }]);
        await hostLooks(linux(mine, MAYA(2027)));
        expect(of(await getTools(ctx), 'MAYA').map((p) => [p.executable, p.state, p.foundBy, p.chosenByAuthor]).sort()).toEqual([
            [mine, 'FOUND', 'AUTHOR', true],
            [MAYA(2027), 'FOUND', 'FOLDER', false],
        ]);
        const [row] = await prisma.auditLog.findMany({ where: { workspaceId: ctx.workspaceId, action: 'TOOL_CHOSEN' } });
        expect(JSON.stringify(row)).not.toContain('maya"');
        expect(JSON.stringify(row)).not.toContain('/opt/');
    });

    it('a wrong one says why, and the next one takes its place', async () => {
        await chooseTool(ctx, { tool: 'MAYA', path: '/usr/bin/true' });
        await hostLooks(linux('/usr/bin/true', mine));
        expect(of(await getTools(ctx), 'MAYA')).toMatchObject([{ state: 'NOT_FOUND', problem: 'NOT_THAT_PROGRAM' }]);
        await chooseTool(ctx, { tool: 'MAYA', path: mine });
        await hostLooks(linux('/usr/bin/true', mine));
        expect(of(await getTools(ctx), 'MAYA')).toMatchObject([{ executable: mine, state: 'FOUND', chosenByAuthor: true }]);
    });

    it('one that is known already, or that a link leads to, is that one and no second row; one that is off is on again', async () => {
        const [found] = of(await look(linux(MAYA(2027))), 'MAYA');
        await setToolUse(ctx, found.id, { use: false });
        await chooseTool(ctx, { tool: 'MAYA', path: MAYA(2027) });
        await chooseTool(ctx, { tool: 'MAYA', path: '/home/author/bin/maya' });
        await hostLooks({ ...linux(MAYA(2027)), links: { '/home/author/bin/maya': MAYA(2027) } });
        expect(of(await getTools(ctx), 'MAYA')).toMatchObject([{ id: found.id, executable: MAYA(2027), state: 'FOUND', chosenByAuthor: true }]);
    });

    it('through a link, the row is the program it leads to: an adapter that has it makes no second one, and turning it off holds', async () => {
        await chooseTool(ctx, { tool: 'MAYA', path: '/home/author/bin/maya' });
        const machine = await hostLooks({ ...linux(mine), links: { '/home/author/bin/maya': mine } });
        const [row] = of(await getTools(ctx), 'MAYA');
        expect(row).toMatchObject({ executable: mine, state: 'FOUND', chosenByAuthor: true });
        const [installed] = await findInstalled(on(machine), ctx.workspaceId, 'MAYA', never);
        await recordToolConnection(ctx.workspaceId, { tool: 'MAYA', executable: installed.executable, toolVersion: '2027.3', adapterVersion: '1', toolListSha256: LIST, supported: true, trusted: true });
        expect(of(await getTools(ctx), 'MAYA')).toMatchObject([{ id: row.id, state: 'READY', bridge: '1' }]);
        await setToolUse(ctx, row.id, { use: false });
        expect(await findInstalled(on(machine), ctx.workspaceId, 'MAYA', never)).toEqual([]);
    });

    it.each([
        ['bin/maya', 'NOT_ABSOLUTE'],
        ['\\\\server\\maya.exe', 'NETWORK_PATH'],
        ['/opt/../bin/maya', 'DOT_SEGMENT'],
        ['   ', 'EMPTY'],
    ])('%s is refused by its text: %s', async (path, problem) => {
        await expect(chooseTool(ctx, { tool: 'MAYA', path })).rejects.toMatchObject({ details: { reason: 'PATH_INVALID', problem } });
        expect([of(await getTools(ctx), 'MAYA'), sent]).toEqual([[], []]);
    });

    it('in a linked project’s folder it is refused, by its text and by where it really is', async () => {
        const bookId = await makeGame(ctx);
        await linkGameProject(ctx, bookId, { tool: 'MAYA', rootPath: '/games/Tower' });
        sent.length = 0;
        await expect(chooseTool(ctx, { tool: 'MAYA', path: '/games/Tower/bin/maya' })).rejects.toMatchObject({ details: { reason: 'INSIDE_A_PROJECT' } });
        expect(sent).toEqual([]);
        await chooseTool(ctx, { tool: 'MAYA', path: '/home/author/maya' });
        await hostLooks({ ...linux('/games/Tower/bin/maya'), links: { '/home/author/maya': '/games/Tower/bin/maya' } });
        expect(of(await getTools(ctx), 'MAYA')).toMatchObject([{ state: 'NOT_FOUND', problem: 'INSIDE_A_PROJECT' }]);
    });
});

describe('one look at a time', () => {
    it('a page opened twice asks once; a choice made during a look is looked at after it', async () => {
        expect([await askForLook(ctx), await askForLook(ctx)]).toEqual([{ asked: true }, { asked: false }]);
        expect(sent).toHaveLength(1);
        const [first] = sent.splice(0);
        const slow = madeUpMachine(linux(MAYA(2027)));
        // The author chooses while the host is looking.
        const during: MadeUpMachine = { ...slow, searchPath: async () => (sent.length === 0 ? (await chooseTool(ctx, { tool: 'BLENDER', path: '/opt/b/blender' }), []) : []) };
        await executeToolsDiscover(first.payload, on(during));
        expect((await getTools(ctx)).look).toMatchObject({ status: 'QUEUED', open: true });
        await hostLooks(linux('/opt/b/blender', MAYA(2027)));
        expect(await getTools(ctx)).toMatchObject({ look: { status: 'DONE', open: false }, tools: expect.arrayContaining([expect.objectContaining({ tool: 'BLENDER', programs: [expect.objectContaining({ executable: '/opt/b/blender', state: 'FOUND', chosenByAuthor: true })] })]) });
    });

    it('one that is called off with the host writes nothing down: what it did not get to is not gone', async () => {
        const [found] = of(await look(linux(MAYA(2027))), 'MAYA');
        await askForLook(ctx);
        const stop = new AbortController();
        const machine: MadeUpMachine = { ...madeUpMachine(linux()), searchPath: async () => (stop.abort(), []) };
        await expect(executeToolsDiscover(sent.pop()!.payload, hostDeps('/nowhere', { signal: stop.signal, computer: () => machine }))).rejects.toThrow();
        expect(await getTools(ctx)).toMatchObject({ look: { status: 'FAILED' } });
        expect(of(await getTools(ctx), 'MAYA')).toMatchObject([{ id: found.id, state: 'FOUND' }]);
    });

    it('one that was lost is asked for again; one that cannot be sent, or breaks, is not waited for', async () => {
        await askForLook(ctx);
        await prisma.toolLook.update({ where: { workspaceId: ctx.workspaceId }, data: { askedAt: new Date(Date.now() - LOOK_STALE_MS - 1_000) } });
        expect((await getTools(ctx)).look.open).toBe(false);
        expect(await askForLook(ctx)).toEqual({ asked: true });
        const failing = hostDeps('/nowhere', { computer: () => { throw new Error('no computer'); } });
        await expect(executeToolsDiscover(sent.pop()!.payload, failing)).rejects.toThrow('no computer');
        expect((await getTools(ctx)).look).toMatchObject({ status: 'FAILED', open: false });
        queueIsDown = true;
        await expect(askForLook(ctx)).rejects.toThrow('no queue');
        expect((await getTools(ctx)).look).toMatchObject({ status: 'FAILED', open: false });
    });
});

it('what a run may drive: signed by its maker or chosen by the author, and nothing that is broken', async () => {
    const at = 'C:\\Program Files\\Autodesk\\Maya2027\\bin\\maya.exe';
    const windows = (by?: string) => madeUpMachine({ platform: 'win32', places: { programFiles: ['C:\\Program Files'] }, files: { [at]: '' }, ...(by ? { signed: { [at]: by } } : {}) });
    const usable = async (by?: string) => (await findInstalled(on(windows(by)), ctx.workspaceId, 'MAYA', never)).length;
    expect([await usable('Autodesk, Inc.'), await usable(), await usable('BROKEN')]).toEqual([1, 0, 0]);
    await chooseTool(ctx, { tool: 'MAYA', path: at });
    expect([await usable(), await usable('BROKEN')]).toEqual([1, 0]);
});

describe('who, and where', () => {
    const called = async (method: 'GET' | 'POST' | 'PUT', handler: (req: NextRequest, c: { params: Promise<never> }) => Promise<Response>, body?: unknown, connectionId = 'none') =>
        handler(new NextRequest('http://localhost/x', { method, headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.93' }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) }), { params: Promise.resolve({ workspaceSlug: ctx.workspaceSlug, connectionId }) as Promise<never> });
    const all = async (id?: string) => [
        await called('GET', toolsRoute.GET),
        await called('POST', toolsRoute.POST, { tool: 'MAYA', path: '/opt/maya' }),
        await called('POST', lookRoute.POST),
        await called('PUT', oneProgram.PUT, { use: false }, id),
    ];

    it('the routes answer in the test lane', async () => {
        const [found] = of(await look(linux(MAYA(2027))), 'MAYA');
        expect((await all(found.id)).map((r) => r.status)).toEqual([200, 202, 202, 202]);
        expect((await called('PUT', oneProgram.PUT, { use: false }, 'no-such')).status).toBe(404);
        expect((await called('PUT', oneProgram.PUT, { use: 'no' }, found.id)).status).toBe(400);
        expect((await called('POST', toolsRoute.POST, { tool: 'NOTEPAD', path: '/a' })).status).toBe(400);
    });

    it('in the hosted service each is a 404, and nothing is asked, written or sent', async () => {
        const kept = { ...process.env };
        for (const [k, v] of Object.entries(ONLINE)) if (v === undefined) delete process.env[k]; else Object.assign(process.env, { [k]: v });
        try {
            expect((await all()).map((r) => r.status)).toEqual([404, 404, 404, 404]);
        } finally {
            process.env = kept;
        }
        expect(sent).toEqual([]);
        expect([await prisma.toolLook.count({ where: { workspaceId: ctx.workspaceId } }), await prisma.toolConnection.count({ where: { workspaceId: ctx.workspaceId } })]).toEqual([0, 0]);
    });

    it('a job of somebody who may no longer run a tool looks at nothing', async () => {
        await askForLook(ctx);
        const stranger = await createAccount();
        const machine = madeUpMachine(linux(MAYA(2027)));
        const [job] = sent.splice(0);
        expect(await executeToolsDiscover({ ...job.payload, userId: stranger.userId }, on(machine))).toEqual({ ran: false, outcome: 'NOT_PERMITTED' });
        expect([of(await getTools(ctx), 'MAYA'), (await getTools(ctx)).look.status]).toEqual([[], 'FAILED']);
    });

    it('a reader is refused', async () => {
        const reader = workspaceCtx({ ...ctx }, 'READER');
        for (const ask of [() => getTools(reader), () => askForLook(reader), () => chooseTool(reader, { tool: 'MAYA', path: '/opt/maya' }), () => setToolUse(reader, 'x', { use: false })]) await expect(ask()).rejects.toMatchObject({ status: 403 });
        expect(sent).toEqual([]);
    });

    it('another workspace’s program is not there', async () => {
        const [found] = of(await look(linux(MAYA(2027))), 'MAYA');
        const other = workspaceCtx(await createAccount());
        await expect(setToolUse(other, found.id, { use: false })).rejects.toMatchObject({ status: 404 });
        expect(of(await getTools(other), 'MAYA')).toEqual([]);
    });
});
