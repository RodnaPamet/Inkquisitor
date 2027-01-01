/**
 * A LEVEL, BUILT IN BLENDER (14.3), from the Layout tab's button to the receipt, over a real database, a real project folder
 * and the real copies, with a runner that starts no program (what Blender makes of it is `tests/blender/`'s):
 *
 *   - the plan is asked, carried out and read back, and one receipt says what was built from which layout, and where;
 *   - twice changes nothing; one size changes one thing; another number than the newest is refused;
 *   - what was moved by hand stops it and is named; "keep mine" is a PROPOSED pin, no version of the bible and no place of the
 *     solver's until the author accepts it; what they answered for one run is told to the next;
 *   - a level with a rule that does not hold is built only when the author said so;
 *   - what was taken back was not built: the next one is compared with the one before it;
 *   - an answer that was lost, and then read back, leaves the same receipt.
 */
const session: { userId: string | null } = { userId: null };
jest.mock('@/auth', () => ({
    auth: async () => (session.userId ? { user: { id: session.userId, email: 'x@example.test', name: null }, expires: '' } : null),
}));
const sent: Array<{ name: string; payload: Record<string, string> }> = [];
jest.mock('@/app-layer/jobs/queue', () => ({ enqueue: async (name: string, payload: Record<string, string>) => void sent.push({ name, payload }) }));
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { NextRequest } from 'next/server';
import * as buildRoute from '@/app/api/w/[workspaceSlug]/books/[bookId]/elements/[elementId]/layout/builds/route';
import { projectCheckpoints } from '@/app-layer/tool-host/checkpoints';
import { offerTools, type ToolHostDeps } from '@/app-layer/tool-host/deps';
import { executeProjectFolder } from '@/app-layer/tool-host/folder';
import { executeRunRollback } from '@/app-layer/tool-host/rollback';
import { executeGameRun, executeToolCallCheck } from '@/app-layer/tool-host/run';
import { checkUnknownCall, decideToolCall, getAgentRun, stopAgentRun } from '@/app-layer/usecases/agent-runs';
import { deleteElement } from '@/app-layer/usecases/bible-elements';
import { createBook } from '@/app-layer/usecases/books';
import { decideLayoutPin, getLevelLayout, saveLevelLayout, startLevelLayout, type LevelLayoutView } from '@/app-layer/usecases/game-layouts';
import { linkGameProject } from '@/app-layer/usecases/game-projects';
import { getLevelBuilds, startLevelBuild, type LevelBuildPlace } from '@/app-layer/usecases/level-builds';
import { rollBackRun } from '@/app-layer/usecases/run-rollback';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { authorsRow, partOf, placeOf, type LevelLayout } from '@/lib/game/layout/schema';
import { solveLayout } from '@/lib/game/layout/solve';
import type { ApplyOutcome, EditorAdapter } from '@/lib/tools/contract';
import type { RecordFacts } from '@/lib/tools/records';
import { PLENTY } from '../helpers/checkpoints';
import { LOCAL_LANE, ONLINE, runInLocalLane } from '../helpers/edition';
import { factsOf, NO_RECORDS, seenToWork } from '../helpers/engine-records';
import { editScene, fakeRunner, sceneOf, type FakeRunner } from '../helpers/fake-runner';
import { seedGame, type SeededGame } from '../helpers/game-bible';
import { madeUpMachine } from '../helpers/made-up-machine';
import { piece, placed, rule } from '../helpers/random-layouts';
import { hostDeps, hostFolders, type HostFolders } from '../helpers/tool-host';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

const BLENDER = '/usr/bin/blender';
const CRATE = 'owncrate0001';
const FILE = 'Inkquisitor/levels/the-drowned-vault/level.blend';
let owner: Awaited<ReturnType<typeof createAccount>>;
let ctx: WorkspaceRequestContext;
let folders: HostFolders;
let runner: FakeRunner;
let game: SeededGame;
let root: string;
let projectLinkId: string;
let made = 0;
/**
 * The engine records the host is handed, never the repository's own folder: this Blender, 5.2.6, was seen to build a level,
 * until a case says otherwise.
 */
const CHECKED = factsOf([seenToWork('BLENDER', '5.2.6', ['level.greybox'])]);
let records: RecordFacts = CHECKED;

runInLocalLane();
beforeAll(async () => {
    owner = await createAccount();
    ctx = workspaceCtx(owner);
    folders = await hostFolders();
});
beforeEach(async () => {
    session.userId = owner.userId;
    records = CHECKED;
    runner = fakeRunner();
    game = await seedGame(ctx);
    root = await folders.project(`Vault ${++made}`);
    projectLinkId = (await linkGameProject(ctx, game.gameId, { tool: 'BLENDER', rootPath: root })).project.id;
    await hostWorks();
});
afterAll(async () => {
    await folders.dispose();
    await prisma.$disconnect();
});

const deps = (over: Partial<ToolHostDeps> = {}): ToolHostDeps =>
    hostDeps(folders.appData, {
        computer: () => madeUpMachine({ platform: 'linux', files: { [BLENDER]: '' }, path: ['/usr/bin'], answers: { [BLENDER]: { exitCode: 0, text: 'Blender 5.2.6 LTS' } } }),
        offer: offerTools(false, runner.start),
        checkpoints: projectCheckpoints({ appData: folders.appData, disk: { freeBytes: async () => PLENTY } }),
        records,
        ...over,
    });
async function hostWorks(d: ToolHostDeps = deps()): Promise<string | undefined> {
    let outcome: string | undefined;
    for (let job = sent.shift(); job; job = sent.shift()) {
        const run = { 'game-run': executeGameRun, 'tool-call-check': executeToolCallCheck, 'run-rollback': executeRunRollback, 'project-folder': executeProjectFolder }[job.name]!;
        outcome = (await run(job.payload as never, d)).outcome;
    }
    return outcome;
}

const read = () => getLevelLayout(ctx, game.gameId, game.levelId);
const save = (view: LevelLayoutView, change: (l: LevelLayout) => Partial<LevelLayout>) => {
    const { pieces, markers, rules, solver } = { ...view.layout!, ...change(view.layout!) };
    return saveLevelLayout(ctx, game.gameId, game.levelId, { baseNumber: view.number, seed: solver.seed, pieces: pieces.map(authorsRow), markers: markers.map(authorsRow), rules });
};
/** The level as the start makes it, and a crate the author pinned. */
const furnished = async (): Promise<LevelLayoutView> => save(await startLevelLayout(ctx, game.gameId, game.levelId, { baseNumber: 0 }), (l) => ({ pieces: [...l.pieces, piece(CRATE, [1, 1, 1], { pin: placed(2, 0, 3) })] }));
type Answers = { inkId: string; choice: 'PUT_BACK' | 'LEAVE' }[];
const ask = (view: LevelLayoutView, over: object = {}) => startLevelBuild(ctx, game.gameId, game.levelId, { projectLinkId, documentId: view.documentId, buildPartly: false, handEdits: [], ...over });
const place = async (): Promise<LevelBuildPlace> => (await getLevelBuilds(ctx, game.gameId, game.levelId)).places[0]!;
const callOf = async (runId: string) => (await getAgentRun(ctx, game.gameId, runId)).calls.at(-1)!;
const changesOf = async (runId: string) => (await callOf(runId)).dryRun!.changes.map((c) => [c.op, c.where, ...c.fields]);
async function yes(runId: string): Promise<void> {
    const call = await callOf(runId);
    await decideToolCall(ctx, game.gameId, runId, call.id, { decision: 'APPROVED', commandSha256: call.commandSha256, stateSha256: call.stateSha256, checkpointBytes: call.checkpoint!.bytes });
}
async function build(view: LevelLayoutView, handEdits: Answers = [], d: ToolHostDeps = deps()): Promise<string> {
    const { id } = await ask(view, { handEdits });
    expect(await hostWorks(d)).toBe('WAITING_APPROVAL');
    await yes(id);
    expect(await hostWorks(d)).toBe('DONE');
    expect(await callOf(id)).toMatchObject({ commandId: 'level.greybox', status: 'EXECUTED', verdict: 'MATCHED', done: true });
    return id;
}
const lies = (file = FILE) => readFile(path.join(root, file));
async function inBlender(edit: Parameters<typeof editScene>[1]): Promise<void> {
    await writeFile(path.join(root, FILE), editScene(await lies(), edit));
}
const refusal = (work: Promise<unknown>) => work.then(() => 'nothing', (e: { details?: { reason?: string } }) => e.details?.reason ?? (e as Error).constructor.name);
/** Read as a member reads them: where a file lies is encrypted. */
const receipts = () => runInWorkspaceContext(ctx, (db) => db.engineReceipt.findMany({ where: { bookId: game.gameId }, orderBy: { createdAt: 'asc' }, take: 20 }));
const bible = () => prisma.bibleEntryVersion.count({ where: { bookId: game.gameId } });

it('a layout is planned, approved, built and read back, and its receipt says what stands where', async () => {
    const view = await furnished();
    expect(await place()).toEqual({ projectLinkId, rootPath: root, state: 'LINKED', last: null, run: null, handEdits: [], answered: [] });
    const { id } = await ask(view);
    expect(await place()).toMatchObject({ last: null, run: { id, status: 'QUEUED' } });
    expect(await hostWorks()).toBe('WAITING_APPROVAL');
    expect(await readdir(root)).not.toContain('Inkquisitor');
    const planned = await callOf(id);
    expect(planned).toMatchObject({ effects: ['WRITE_FILE'], args: { documentId: view.documentId, buildPartly: false, handEdits: [] }, dryRun: { writes: [FILE, FILE.replace('.blend', '.glb')] } });
    expect(planned.dryRun!.changes).toHaveLength(view.layout!.pieces.length + view.layout!.markers.length + 2);
    await yes(id);
    const before = await bible();
    expect(await hostWorks()).toBe('DONE');

    const [receipt, ...more] = await receipts();
    expect(more).toEqual([]);
    expect(receipt).toMatchObject({ subject: 'LAYOUT', documentId: view.documentId, projectLinkId, toolCallId: planned.id, enginePath: FILE, verdict: 'MATCHED', rolledBackAt: null });
    const measured = receipt!.measured as Record<string, number[]>;
    expect(Object.keys(measured)).toHaveLength(view.layout!.pieces.length + view.layout!.markers.length);
    expect(measured[CRATE]!.map((n) => Math.round(n * 1e4) / 1e4 + 0)).toEqual([2, 0, 3, 0, 0, 0, 1, 1, 1, 1]);
    expect(await place()).toMatchObject({ last: { number: 2, verdict: 'MATCHED', file: FILE }, run: { id, status: 'DONE', errorCode: null }, handEdits: [] });
    // The bible and the layout are what they were.
    expect([await bible(), (await read()).number]).toEqual([before, 2]);
});

it('built again nothing is changed; one size is one thing changed', async () => {
    const view = await furnished();
    await build(view);
    const [first, glb] = [await lies(), await lies(FILE.replace('.blend', '.glb'))];
    const again = await build(view);
    expect(await changesOf(again)).toEqual([]);
    expect((await lies()).equals(first) && (await lies(FILE.replace('.blend', '.glb'))).equals(glb)).toBe(true);

    const wider = await save(view, (l) => ({ pieces: l.pieces.map((p) => (p.id === CRATE ? { ...p, size: [1.5, 1, 1] } : p)) }));
    const id = await build(wider);
    const things = (await changesOf(id)).filter(([, where]) => where!.includes(': '));
    expect(things).toEqual([['UPDATE', expect.stringContaining(`BOX_${CRATE.slice(-6)}`), 'size']]);
    expect((await receipts()).map((r) => r.documentId)).toEqual([view.documentId, view.documentId, wider.documentId]);
});

it('a level keeps the file it was first built in when it is renamed, and another level under its old name gets a folder of its own', async () => {
    const view = await furnished();
    await build(view);
    for (const [id, slug] of [[game.levelId, 'the-deep-vault'], [game.beyondId, 'the-drowned-vault']] as const) await prisma.bibleElement.update({ where: { id }, data: { slug } });
    await build(view);
    expect((await receipts()).map((r) => r.enginePath)).toEqual([FILE, FILE]);
    const other = await startLevelLayout(ctx, game.gameId, game.beyondId, { baseNumber: 0, size: { width: 9, length: 9, height: 3 } });
    const { id } = await startLevelBuild(ctx, game.gameId, game.beyondId, { projectLinkId, documentId: other.documentId, buildPartly: false, handEdits: [] });
    expect(await hostWorks()).toBe('WAITING_APPROVAL');
    expect((await callOf(id)).dryRun!.writes[0]).toBe(`Inkquisitor/levels/the-drowned-vault-${game.beyondId.slice(-6)}/level.blend`);
});

describe('moved by hand', () => {
    it('it stops, and names each thing; "keep mine" proposes a pin, which no solver reads and no version of the bible knows', async () => {
        const view = await furnished();
        await build(view);
        const before = await bible();
        await inBlender((scene, thing) => {
            thing(CRATE).base = [5, -4, 0];
            scene.things.push({ name: 'My statue', inkId: null, copyOf: null, kind: null, base: [1, 1, 0], rotation: { x: 0, y: 0, z: 0, w: 1 }, size: [1, 1, 2] });
        });
        const statue = sceneOf(await lies()).things.at(-1);
        const stopped = await ask(view);
        expect(await hostWorks()).toBe('EDITED_BY_HAND');
        expect(await place()).toMatchObject({ run: { id: stopped.id, status: 'STOPPED', errorCode: 'EDITED_BY_HAND' }, handEdits: [{ op: 'UPDATE', inkId: CRATE, fields: ['position'] }], answered: [] });

        const id = await build(view, [{ inkId: CRATE, choice: 'LEAVE' }]);
        expect((await changesOf(id)).filter(([, where]) => where!.includes(': '))).toEqual([]);
        const scene = sceneOf(await lies());
        expect(scene.things.find((t) => t.inkId === CRATE)!.base).toEqual([5, -4, 0]);
        expect(scene.things.find((t) => t.name === 'My statue')).toEqual(statue);

        const now = await read();
        const crate = now.layout!.pieces.find((p) => p.id === CRATE)!;
        const compared = (await receipts())[0]!.id;
        expect(now).toMatchObject({ number: 3, layout: { layoutNumber: 3, solver: view.layout!.solver } });
        expect(crate).toMatchObject({ pin: placed(2, 0, 3), proposedPin: { position: [5, 0, 4], rotation: [0, 0, 0, 1], receiptId: compared } });
        expect({ ...now.layout!, layoutNumber: 2, pieces: now.layout!.pieces.map((p) => ({ ...p, proposedPin: null })) }).toEqual(view.layout);
        expect(solveLayout(partOf(now.layout!)).pieces.find((p) => p.id === CRATE)).toMatchObject({ pin: placed(2, 0, 3) });
        expect(now.outOfDate).toBe(false);
        expect(await bible()).toBe(before);
        const trail = await prisma.auditLog.findMany({ where: { workspaceId: ctx.workspaceId, action: 'GAME_LAYOUT_SAVED', entityId: now.documentId! } });
        expect(trail).toMatchObject([{ actorType: 'SYSTEM', detailsJson: { number: 3, proposed: 1 } }]);

        // While it waits it is not asked about again, nor put back.
        expect((await changesOf(await build(now))).filter(([, where]) => where!.includes(': '))).toEqual([]);
        // Accepted, it is where the layout has it; and nothing is left to change there.
        const accepted = await decideLayoutPin(ctx, game.gameId, game.levelId, { baseNumber: 3, id: CRATE, decision: 'ACCEPT' });
        expect(placeOf(accepted.layout!.pieces.find((p) => p.id === CRATE)!)!.position).toEqual([5, 0, 4]);
        // The crate is not touched. Solving again with its new pin may move another thing out of its way: where that
        // goes is the seed's taste over ids made afresh for each run, so a build of what moved is all that may change.
        const wasSolved = new Map([...now.layout!.pieces, ...now.layout!.markers].map((t) => [t.id, JSON.stringify(t.solved)]));
        const moved = [...accepted.layout!.pieces, ...accepted.layout!.markers].filter((t) => t.id !== CRATE && JSON.stringify(t.solved) !== wasSolved.get(t.id)).map((t) => `_${t.id.slice(-6)}`);
        const changed = (await changesOf(await build(accepted))).filter(([, where]) => where!.includes(': '));
        expect(changed.filter(([, where]) => !moved.some((tail) => where!.endsWith(tail)))).toEqual([]);
        expect(await bible()).toBe(before);
    });

    it('"take the layout" puts it back; and what was answered for one run is told to the next one', async () => {
        const view = await furnished();
        await build(view);
        const key = view.layout!.markers.find((m) => m.type === 'PICKUP')!.id;
        await inBlender((_scene, thing) => (thing(CRATE).base = [5, -4, 0]));
        await ask(view);
        await hostWorks();
        // The author answers for the crate, and moves the key before the plan is made.
        await inBlender((_scene, thing) => (thing(key).base = [-5, -4, 0]));
        const handEdits: Answers = [{ inkId: CRATE, choice: 'PUT_BACK' }];
        await ask(view, { handEdits });
        expect(await hostWorks()).toBe('EDITED_BY_HAND');
        expect(await place()).toMatchObject({ handEdits: [{ inkId: key }], answered: handEdits });
        await build(view, [...handEdits, { inkId: key, choice: 'PUT_BACK' }]);
        expect(sceneOf(await lies()).things.find((t) => t.inkId === CRATE)!.base).toEqual([2, -3, 0]);
        expect((await read()).number).toBe(2);
    });

    it('a level whose layout was saved meanwhile gets the proposed place on the newest one', async () => {
        const view = await furnished();
        await build(view);
        await inBlender((_scene, thing) => (thing(CRATE).base = [5, -4, 0]));
        const { id } = await ask(view, { handEdits: [{ inkId: CRATE, choice: 'LEAVE' }] });
        await hostWorks();
        await save(view, (l) => ({ pieces: [...l.pieces, piece('latebox00001', [1, 1, 1], { pin: placed(-3, 0, -3) })] }));
        await yes(id);
        expect(await hostWorks()).toBe('DONE');
        const { layout, number } = await read();
        expect(number).toBe(4);
        expect(layout!.pieces.map((p) => p.id)).toContain('latebox00001');
        expect(layout!.pieces.find((p) => p.id === CRATE)!.proposedPin).toMatchObject({ position: [5, 0, 4] });
    });
});

it('a level with a rule that must hold and does not is built only when the author said so', async () => {
    const view = await save(await furnished(), (l) => ({ rules: [...l.rules, rule('farrule0001', 'FAR_FROM', CRATE, l.markers[0]!.id, 199)] }));
    expect(view.layout!.solver.state).toBe('PARTLY_SOLVED');
    expect(await refusal(ask(view))).toBe('LAYOUT_PARTLY_SOLVED');
    expect(await prisma.agentRun.count({ where: { bookId: game.gameId } })).toBe(0);
    const { id } = await ask(view, { buildPartly: true });
    expect(await hostWorks()).toBe('WAITING_APPROVAL');
    await yes(id);
    expect(await hostWorks()).toBe('DONE');
    const there = view.layout!.pieces.concat(view.layout!.markers as never[]).filter(placeOf).map((t) => t.id);
    expect(sceneOf(await lies()).things.map((t) => t.inkId).sort()).toEqual(there.sort());
});

it('what was taken back was not built: the next one is compared with the one before it', async () => {
    const view = await furnished();
    await build(view);
    const wider = await save(view, (l) => ({ pieces: l.pieces.map((p) => (p.id === CRATE ? { ...p, size: [1.5, 1, 1] } : p)) }));
    const id = await build(wider);
    expect((await place()).last!.number).toBe(3);
    const back = async (body: object) => {
        await rollBackRun(ctx, game.gameId, id, body);
        await hostWorks();
        return (await getAgentRun(ctx, game.gameId, id)).checkpoints.find((c) => c.rollback !== null)!;
    };
    const { id: checkpointId, rollback } = await back({ do: 'LOOK' });
    expect((await back({ do: 'GO_BACK', checkpointId, previewSha256: rollback!.shown!.sha256, bytes: rollback!.shown!.bytes, files: {}, others: null })).rollback).toMatchObject({ state: 'DONE' });
    expect((await place()).last!.number).toBe(2);
    // Compared with build 2, not the build taken back: the crate's size changes, and nothing else but what the wider crate
    // moved (the solver's seed hashes ids made new each run, so another thing may land elsewhere).
    const wasSolved = new Map([...view.layout!.pieces, ...view.layout!.markers].map((t) => [t.id, JSON.stringify(t.solved)]));
    const moved = [...wider.layout!.pieces, ...wider.layout!.markers].filter((t) => t.id !== CRATE && JSON.stringify(t.solved) !== wasSolved.get(t.id)).map((t) => `_${t.id.slice(-6)}`);
    const changed = (await changesOf(await build(wider))).filter(([, where]) => where!.includes(': '));
    expect(changed.filter(([, where]) => where!.endsWith(`_${CRATE.slice(-6)}`))).toHaveLength(1);
    expect(changed.filter(([, where]) => !where!.endsWith(`_${CRATE.slice(-6)}`) && !moved.some((tail) => where!.endsWith(tail)))).toEqual([]);
});

it('an answer that was lost leaves no receipt, and the same one once the project was read back', async () => {
    const view = await furnished();
    const lost: ToolHostDeps['offer'] = (asked) => {
        const { adapter, ...rest } = offerTools(false, runner.start)(asked)!;
        const apply = async (...args: Parameters<EditorAdapter['apply']>): Promise<ApplyOutcome> => (await adapter.apply(...args), { outcome: 'UNKNOWN', reason: 'CONNECTION_LOST' });
        return { ...rest, adapter: new Proxy(adapter, { get: (target, name) => (name === 'apply' ? apply : (Reflect.get(target, name) as unknown)) }) };
    };
    const { id } = await ask(view);
    const d = deps({ offer: lost });
    await hostWorks(d);
    await yes(id);
    await hostWorks(d);
    const call = await callOf(id);
    expect([call, await receipts()]).toMatchObject([{ status: 'UNKNOWN', needsLooking: true }, []]);
    expect(await refusal(ask(view))).toBe('CALL_UNSETTLED');
    await checkUnknownCall(ctx, game.gameId, id, call.id);
    expect(await hostWorks()).toBe('EXECUTED');
    expect(await receipts()).toMatchObject([{ documentId: view.documentId, toolCallId: call.id, verdict: 'MATCHED' }]);
    expect((await place()).last).toMatchObject({ number: 2 });
});

it('it says why it was not built: a Blender nobody has checked, and a scene that uses other files', async () => {
    const view = await furnished();
    // Nobody checked any Blender; somebody checked the one before this; somebody checked this one, and never building a level.
    for (const known of [NO_RECORDS, factsOf([seenToWork('BLENDER', '5.2.5', ['level.greybox'])]), factsOf([seenToWork('BLENDER', '5.2.6', ['asset.export'])])]) {
        records = known;
        await ask(view);
        expect(await hostWorks()).toBe('ENGINE_NOT_CHECKED');
        expect((await place()).run).toMatchObject({ errorCode: 'ENGINE_NOT_CHECKED', detail: null });
    }
    records = CHECKED;
    await build(view);
    await inBlender((scene) => scene.things.pop());
    runner.next = (_folder, said) => {
        said.exitCode = 4;
        Object.assign(said.result, { status: 'REFUSED', commands: [], outputs: [], error: { code: 'OPENS_OTHER_FILES', detail: 'it links another file' } });
    };
    await ask(view);
    await hostWorks();
    expect((await place()).run).toMatchObject({ status: 'STOPPED', errorCode: 'INVALID_ARGS', detail: 'OPENS_OTHER_FILES' });
});

describe('who may, and for what', () => {
    const at = (over: object = {}) => ({ params: Promise.resolve({ workspaceSlug: ctx.workspaceSlug, bookId: game.gameId, elementId: game.levelId, ...over }) }) as never;
    const get = (over?: object) => buildRoute.GET(new NextRequest('http://localhost/api'), at(over));
    const post = (body: unknown, over?: object) => buildRoute.POST(new NextRequest('http://localhost/api', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), at(over));

    it('the routes answer for a level of a game, and refuse what is not the newest layout', async () => {
        const first = await furnished();
        const body = { projectLinkId, documentId: first.documentId, buildPartly: false, handEdits: [] };
        const second = await save(first, (l) => ({ pieces: l.pieces.filter((p) => p.id !== CRATE) }));
        const old = await post(body);
        expect([old.status, (await old.json()).error.details]).toMatchObject([409, { reason: 'VERSION_CONFLICT', currentNumber: 3 }]);
        const yesPlease = await post({ ...body, documentId: second.documentId });
        expect([yesPlease.status, (await yesPlease.json()).run.status]).toEqual([201, 'QUEUED']);
        const shown = await get();
        expect([shown.status, (await shown.json()).places]).toMatchObject([200, [{ projectLinkId, run: { status: 'QUEUED' } }]]);
        expect((await post({ ...body, documentId: second.documentId })).status).toBe(409);
        for (const wrong of [{ ...body, documentId: '../secret' }, { ...body, more: 1 }, { ...body, handEdits: [{ inkId: CRATE, choice: 'BOTH' }] }]) expect((await post(wrong)).status).toBe(400);
    });

    it('a 404 for a novel, for no level, for another level’s layout, for a folder of another tool or game, and where the tools are not offered', async () => {
        const view = await furnished();
        const other = await seedGame(ctx, 'Another');
        const theirs = (await linkGameProject(ctx, other.gameId, { tool: 'BLENDER', rootPath: await folders.project(`Theirs ${made}`) })).project.id;
        const unity = (await linkGameProject(ctx, game.gameId, { tool: 'UNITY', rootPath: await folders.project(`Unity ${made}`) })).project.id;
        const novel = await createBook(ctx, { title: 'A novel' });
        const body = { projectLinkId, documentId: view.documentId, buildPartly: false, handEdits: [] };
        for (const over of [{ bookId: novel.id }, { elementId: game.itemId }, { elementId: other.levelId }]) expect([(await get(over)).status, (await post(body, over)).status]).toEqual([404, 404]);
        expect((await post(body, { elementId: game.beyondId })).status).toBe(404);
        for (const id of [theirs, unity, 'nosuchfolder']) expect((await post({ ...body, projectLinkId: id })).status).toBe(404);
        expect((await getLevelBuilds(ctx, game.gameId, game.levelId)).places.map((p) => p.projectLinkId)).toEqual([projectLinkId]);
        const kept = { ...process.env };
        for (const e of [{ ...ONLINE }, { ...LOCAL_LANE, GAME: 'off' }] as Array<Record<string, string | undefined>>) {
            for (const [k, v] of Object.entries(e)) {
                if (v === undefined) delete process.env[k];
                else Object.assign(process.env, { [k]: v });
            }
            expect([(await get()).status, (await post(body)).status]).toEqual([404, 404]);
            for (const k of Object.keys(e)) {
                if (kept[k] === undefined) delete process.env[k];
                else Object.assign(process.env, { [k]: kept[k] });
            }
        }
        expect(await prisma.agentRun.count({ where: { bookId: game.gameId } })).toBe(0);
    });
});

describe('an approval for one grey level (14.H, item 4, H5)', () => {
    const approve = (runId: string, callId: string, h: { commandSha256: string; stateSha256: string; bytes: number }) =>
        refusal(decideToolCall(ctx, game.gameId, runId, callId, { decision: 'APPROVED', commandSha256: h.commandSha256, stateSha256: h.stateSha256, checkpointBytes: h.bytes }));
    const hashes = async (runId: string) => {
        const c = await callOf(runId);
        return { id: c.id, commandSha256: c.commandSha256!, stateSha256: c.stateSha256!, bytes: c.checkpoint!.bytes };
    };

    it('cannot build another layout, nor in another project: its hashes fit its own call alone, once', async () => {
        const view = await furnished();
        // a build of this layout in this project, and of the next layout in this project, asked and stopped: one run of a project at a time
        const first = await ask(view);
        expect(await hostWorks()).toBe('WAITING_APPROVAL');
        const a = await hashes(first.id);
        await stopAgentRun(ctx, game.gameId, first.id);
        const next = await save(view, (l) => ({ pieces: [...l.pieces, piece('otherbox0001', [1, 1, 1])] }));
        const here = await ask(next);
        expect(await hostWorks()).toBe('WAITING_APPROVAL');
        const b = await hashes(here.id);
        await stopAgentRun(ctx, game.gameId, here.id);
        // the one that is asked: the next layout, in another project
        const elsewhere = (await linkGameProject(ctx, game.gameId, { tool: 'BLENDER', rootPath: await folders.project(`Elsewhere ${made}`) })).project.id;
        const there = await ask(next, { projectLinkId: elsewhere });
        expect(await hostWorks()).toBe('WAITING_APPROVAL');
        const c = await hashes(there.id);

        // Another layout is another command. The same layout in another project is the same command (it names no
        // folder), so what holds a yes to its project is the call it is given for: one call of a run on one project, whose
        // capability names that call and the session it was opened on (`capabilityProblem`).
        expect(a.commandSha256).not.toBe(c.commandSha256);
        expect(b.commandSha256).toBe(c.commandSha256);
        for (const [runId, borrowed] of [[first.id, a], [here.id, b]] as const) {
            if (borrowed.commandSha256 !== c.commandSha256) expect(await approve(there.id, c.id, { ...c, commandSha256: borrowed.commandSha256 })).not.toBe('nothing');
            if (borrowed.stateSha256 !== c.stateSha256) expect(await approve(there.id, c.id, { ...c, stateSha256: borrowed.stateSha256 })).not.toBe('nothing');
            // nor a stopped call, with its own hashes
            expect(await approve(runId, borrowed.id, borrowed)).not.toBe('nothing');
        }
        expect(await approve(there.id, c.id, { ...c, stateSha256: '0'.repeat(64) })).not.toBe('nothing');
        expect(await approve(there.id, c.id, c)).toBe('nothing');
        // used once: a second yes to the same call is refused, and it is built once, there
        expect(await approve(there.id, c.id, c)).not.toBe('nothing');
        expect(await hostWorks()).toBe('DONE');
        expect((await receipts()).map((r) => [r.projectLinkId, r.documentId])).toEqual([[elsewhere, next.documentId]]);
    });

    it('cannot build the same layout once its scene moved after the yes', async () => {
        const view = await furnished();
        await build(view);
        const wider = await save(view, (l) => ({ pieces: l.pieces.map((p) => (p.id === CRATE ? { ...p, size: [1.5, 1, 1] } : p)) }));
        const { id } = await ask(wider);
        expect(await hostWorks()).toBe('WAITING_APPROVAL');
        await yes(id);
        const before = await lies();
        await inBlender((scene) => scene.things.push({ name: 'Moved in the meantime', inkId: null, copyOf: null, kind: null, base: [3, 3, 0], rotation: { x: 0, y: 0, z: 0, w: 1 }, size: [1, 1, 1] }));
        const moved = await lies();
        expect(await hostWorks()).not.toBe('DONE');
        expect(await callOf(id)).toMatchObject({ done: false });
        expect((await lies()).equals(moved) && !moved.equals(before)).toBe(true);
        expect((await receipts()).map((r) => r.documentId)).toEqual([view.documentId]);
    });
});

describe('Blender, the runner or the tool host killed at each file a build writes (14.H, item 5, H6): a level is one command, which writes three', () => {
    const project = async (): Promise<string[]> => {
        const files = (await readdir(root, { recursive: true, withFileTypes: true })).filter((e) => e.isFile() && !path.relative(root, e.parentPath).startsWith('.inkquisitor'));
        return Promise.all(files.map(async (e) => `${path.relative(root, path.join(e.parentPath, e.name))} ${(await readFile(path.join(e.parentPath, e.name))).length}:${(await readFile(path.join(e.parentPath, e.name))).toString('base64').slice(0, 64)}`)).then((l) => l.sort());
    };
    it.each(['BLENDER', 'RUNNER'] as const)('%s killed: the project is as it was before, or as it is after, and the next try builds it', async (death) => {
        const view = await furnished();
        await build(view);
        const wider = await save(view, (l) => ({ pieces: l.pieces.map((p) => (p.id === CRATE ? { ...p, size: [1.5, 1, 1] } : p)) }));
        const before = await project();
        const seen = { files: 0 };
        for (let at = 0; at < 3; at++) {
            const real = runner.start;
            const start: typeof real = async (executable, place, o) => {
                const builds = (JSON.parse(await readFile(path.join(place.jobFolder, 'job.json'), 'utf8')) as { commands: { name: string }[] }).commands.some((c) => c.name === 'blockout.build');
                // the looks before and after go as they would: the build is the one that dies
                if (!builds) return real(executable, place, o);
                runner.next = async (folder, said) => {
                    seen.files = Math.max(seen.files, said.result.outputs.length);
                    for (const [made, out] of said.result.outputs.entries()) {
                        if (made > at) await writeFile(path.join(folder, out.file), '');
                        else if (made === at) await writeFile(path.join(folder, out.file), (await readFile(path.join(folder, out.file))).subarray(0, Math.floor(out.bytes / 2)));
                    }
                    await writeFile(path.join(folder, 'result.json'), '{"schema":"blender-res');
                    said.asLeft = true;
                    said.exitCode = death === 'RUNNER' ? 3 : 0;
                };
                const ended = await real(executable, place, o);
                return death === 'BLENDER' ? { end: 'STOPPED', exitCode: null, gone: true } : ended;
            };
            const { id } = await ask(wider);
            expect(await hostWorks()).toBe('WAITING_APPROVAL');
            await yes(id);
            const dyingDeps = deps({ offer: offerTools(false, start) });
            const outcome = await hostWorks(dyingDeps);
            expect([at, outcome]).toEqual([at, expect.not.stringMatching(/^DONE$/)]);
            expect(await callOf(id)).toMatchObject({ done: false });
            expect(['EXECUTED', 'INTENDED']).not.toContain((await callOf(id)).status);
            expect(await project()).toEqual(before);
            expect((await receipts()).map((r) => r.documentId)).toEqual([view.documentId]);
        }
        expect(seen.files).toBe(3);
        expect(new Set(runner.jobs).size).toBe(runner.jobs.length);
        await build(wider);
        expect(await project()).not.toEqual(before);
        expect((await receipts()).map((r) => r.documentId)).toEqual([view.documentId, wider.documentId]);
    });
    it('the tool host stopped at each file, between the intent and the answer: UNKNOWN, nothing copied in, and read back it is settled', async () => {
        const view = await furnished();
        await build(view);
        const wider = await save(view, (l) => ({ pieces: l.pieces.map((p) => (p.id === CRATE ? { ...p, size: [1.5, 1, 1] } : p)) }));
        const before = await project();
        for (let at = 0; at < 3; at++) {
            const host = new AbortController();
            const real = runner.start;
            const start: typeof real = async (executable, place, o) => {
                const builds = (JSON.parse(await readFile(path.join(place.jobFolder, 'job.json'), 'utf8')) as { commands: { name: string }[] }).commands.some((c) => c.name === 'blockout.build');
                if (!builds) return real(executable, place, o);
                runner.next = async (folder, said) => {
                    for (const [made, out] of said.result.outputs.entries()) {
                        if (made > at) await writeFile(path.join(folder, out.file), '');
                        else if (made === at) await writeFile(path.join(folder, out.file), (await readFile(path.join(folder, out.file))).subarray(0, Math.floor(out.bytes / 2)));
                    }
                    await writeFile(path.join(folder, 'result.json'), '{"schema":"blender-res');
                    said.asLeft = true;
                    host.abort();
                };
                return real(executable, place, o);
            };
            const { id } = await ask(wider);
            expect(await hostWorks()).toBe('WAITING_APPROVAL');
            await yes(id);
            await hostWorks(deps({ offer: offerTools(false, start), signal: host.signal }));
            // The change was sent and its answer never came: UNKNOWN, never done, and nothing of the job was copied in.
            expect([at, await callOf(id)]).toMatchObject([at, { status: 'UNKNOWN', done: false, needsLooking: true }]);
            expect(await project()).toEqual(before);
            expect((await receipts()).map((r) => r.documentId)).toEqual([view.documentId]);
            // Nothing else is built on the project until it is settled; read back, it is settled, and still not done.
            expect(await refusal(ask(wider))).toBe('CALL_UNSETTLED');
            await checkUnknownCall(ctx, game.gameId, id, (await callOf(id)).id);
            await hostWorks();
            expect([at, await callOf(id)]).toMatchObject([at, { done: false, needsLooking: false }]);
            expect(await project()).toEqual(before);
        }
        expect(new Set(runner.jobs).size).toBe(runner.jobs.length);
        await build(wider);
        expect(await project()).not.toEqual(before);
        expect((await receipts()).map((r) => r.documentId)).toEqual([view.documentId, wider.documentId]);
    });
});

describe('a level deleted after it was built (14.H, item 11)', () => {
    it('leaves its receipts, its layouts and the files it built: what stands in the project is still known to be ours', async () => {
        const view = await furnished();
        const { id } = await ask(view);
        await hostWorks();
        await yes(id);
        expect(await hostWorks()).toBe('DONE');
        const [before, file] = [await receipts(), await lies()];
        const documents = () => runInWorkspaceContext(ctx, (db) => db.gameDocument.count({ where: { bookId: game.gameId, levelElementId: game.levelId } }));
        const layouts = await documents();
        expect([before.length, layouts > 0]).toEqual([1, true]);

        await deleteElement(ctx, game.gameId, game.levelId);
        // The receipt says what was built in the author's project, which deleting an entry of the bible did not touch.
        expect(await receipts()).toEqual(before);
        expect(await documents()).toBe(layouts);
        expect(await lies()).toEqual(file);
        expect(await callOf(id)).toMatchObject({ status: 'EXECUTED' });
        // and nothing more is built for it: the entry is gone
        expect(await refusal(ask(view))).not.toBe('nothing');
    });
});
