/**
 * BLENDER THROUGH THE TOOL HOST (Phase 14.2, D77), with a made-up computer and a runner that starts no program. What the
 * adapter does is `tests/unit/tools/blender/`'s, and what Blender does is `tests/blender/`'s; this holds what the host
 * makes of it: which version is taken, that a program nobody signed is not started, that a change waits for an engine
 * record, and that nothing of a call stays in the app data.
 */
const sent: Array<{ name: string; payload: Record<string, string> }> = [];
jest.mock('@/app-layer/jobs/queue', () => ({ enqueue: async (name: string, payload: Record<string, string>) => void sent.push({ name, payload }) }));
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { offerTools, type ToolHostDeps } from '@/app-layer/tool-host/deps';
import { mayStartHere } from '@/app-layer/tool-host/discover';
import { executeProjectFolder } from '@/app-layer/tool-host/folder';
import { executeGameRun, executeToolCallCheck } from '@/app-layer/tool-host/run';
import { decideToolCall, getAgentRun, startAgentRun } from '@/app-layer/usecases/agent-runs';
import { linkGameProject, listGameProjects } from '@/app-layer/usecases/game-projects';
import { chooseTool } from '@/app-layer/usecases/tools';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { prisma } from '@/lib/db';
import { boxGlb } from '@/lib/tools/adapters/blender/check-box';
import { sha256Of } from '@/lib/tools/command';
import type { Command, ProjectPath } from '@/lib/tools/contract';
import { systemHere } from '@/lib/tools/records';
import { runInLocalLane } from '../helpers/edition';
import { contractNow, factsOf, NO_RECORDS, seenToWork } from '../helpers/engine-records';
import { fakeRunner, type FakeRunner } from '../helpers/fake-runner';
import { madeUpMachine, type MadeUp } from '../helpers/made-up-machine';
import { hostDeps, hostFolders, oneByOne, type HostFolders } from '../helpers/tool-host';
import { countingCheckpoints, makeGame } from '../helpers/tool-runs';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

const BLENDER = '/usr/bin/blender';
let ctx: WorkspaceRequestContext;
let folders: HostFolders;
let runner: FakeRunner;
let made = 0;

runInLocalLane();
beforeAll(async () => {
    folders = await hostFolders();
});
beforeEach(async () => {
    ctx = workspaceCtx(await createAccount());
    sent.length = 0;
    runner = fakeRunner();
});
afterAll(async () => {
    await folders.dispose();
    await prisma.$disconnect();
});

const says = (version: string): MadeUp => ({ platform: 'linux', files: { [BLENDER]: '' }, path: ['/usr/bin'], answers: { [BLENDER]: { exitCode: 0, text: `Blender ${version}` } } });
const on = (machine: MadeUp, over: Partial<ToolHostDeps> = {}): ToolHostDeps => hostDeps(folders.appData, { computer: () => madeUpMachine(machine), offer: offerTools(false, runner.start), ...over });

async function linked(): Promise<{ bookId: string; linkId: string; root: string }> {
    const bookId = await makeGame(ctx);
    const root = await folders.project(`Models ${++made}`);
    await writeFile(path.join(root, 'gate.glb'), boxGlb([1, 1, 1]));
    return { bookId, root, linkId: (await linkGameProject(ctx, bookId, { tool: 'BLENDER', rootPath: root })).project.id };
}
async function hostWorks(deps: ToolHostDeps): Promise<string[]> {
    const outcomes: string[] = [];
    for (let job = sent.shift(); job; job = sent.shift()) {
        const run = { 'game-run': executeGameRun, 'tool-call-check': executeToolCallCheck, 'project-folder': executeProjectFolder }[job.name]!;
        outcomes.push((await run(job.payload as never, deps)).outcome);
    }
    return outcomes;
}
const jobsOf = (bookId: string) => path.join(folders.appData, 'projects', bookId, 'jobs');
const programOf = async (bookId: string) => (await listGameProjects(ctx, bookId)).projects[0].program;
const exporting: Command = { id: 'asset.export', version: 2, args: { file: 'gate.glb' as ProjectPath, asset: null, engine: null, to: 'Export/gate.glb' as ProjectPath }, plan: null };
const looking: Command = { id: 'views.capture', version: 1, args: { file: 'gate.glb' as ProjectPath, views: ['FRONT'], width: 64, height: 64 }, plan: null };

it('a trial of a real Blender is one look: it needs no engine record, asks nobody, and leaves nothing behind', async () => {
    const at = await linked();
    await mkdir(path.join(jobsOf(at.bookId), 'left-by-a-killed-host'), { recursive: true });
    const { id } = await startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId });
    expect((await hostWorks(on(says('5.2.6 LTS')))).at(-1)).toBe('DONE');
    expect(await getAgentRun(ctx, at.bookId, id)).toMatchObject({ status: 'DONE', calls: [{ commandId: 'project.check', status: 'EXECUTED', effects: ['READ'] }] });
    expect(await programOf(at.bookId)).toMatchObject({ executable: BLENDER, state: 'READY' });
    expect(runner.jobs).toHaveLength(1);
    expect(await readdir(jobsOf(at.bookId))).toEqual([]);
});

it('an older Blender is refused by name, and no job is started', async () => {
    const at = await linked();
    const { id } = await startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId });
    await hostWorks(on(says('4.5.1 LTS')));
    expect(await getAgentRun(ctx, at.bookId, id)).toMatchObject({ status: 'STOPPED', stopReason: 'CALL_FAILED', calls: [] });
    expect(await prisma.toolConnection.findMany({ where: { workspaceId: ctx.workspaceId }, select: { toolVersion: true, state: true } })).toEqual([{ toolVersion: '4.5.1', state: 'UNSUPPORTED' }]);
    expect(runner.jobs).toEqual([]);
});

it('a newer one, which nobody has checked, may look and may not plan a change', async () => {
    runner = fakeRunner({ blender: '5.3.0' });
    const at = await linked();
    const { id } = await startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId });
    await hostWorks(on(says('5.3.0'), { planner: oneByOne(looking, exporting), checkpoints: countingCheckpoints() }));
    expect(await getAgentRun(ctx, at.bookId, id)).toMatchObject({ status: 'STOPPED', stopReason: 'CALL_FAILED', calls: [{ commandId: 'views.capture', status: 'EXECUTED' }, { commandId: 'asset.export', status: 'REFUSED', errorCode: 'VERSION_UNSUPPORTED', approval: null }] });
    expect(runner.jobs).toHaveLength(1);
});

it('a change waits for an engine record of this very version; with one it is asked, copied, written and proved', async () => {
    const at = await linked();
    // The records are the test's own (`ToolHostDeps.records`), so this holds whatever `docs/engine-records` holds.
    const knowing = (...records: Parameters<typeof factsOf>[0]) => on(says('5.2.6 LTS'), { planner: oneByOne(exporting), checkpoints: countingCheckpoints(), records: factsOf(records) });
    const here = systemHere()!;
    const notThisOne = {
        'no record at all': on(says('5.2.6 LTS'), { planner: oneByOne(exporting), checkpoints: countingCheckpoints(), records: NO_RECORDS }),
        'a record of the version before': knowing(seenToWork('BLENDER', '5.2.5', ['asset.export'])),
        'a record of another command': knowing(seenToWork('BLENDER', '5.2.6', ['views.capture'])),
        'a record of another tool': knowing(seenToWork('MAYA', '5.2.6', ['asset.export'])),
        'a record made on another system': knowing(seenToWork('BLENDER', '5.2.6', ['asset.export'], { os: { system: here.system === 'LINUX' ? 'WINDOWS' : 'LINUX', arch: here.arch, release: '1.0' } })),
        'a record made on another processor': knowing(seenToWork('BLENDER', '5.2.6', ['asset.export'], { os: { system: here.system, arch: here.arch === 'X64' ? 'ARM64' : 'X64', release: '1.0' } })),
        'a record made with an older add-on': knowing(seenToWork('BLENDER', '5.2.6', ['asset.export'], { bridgeSha256: sha256Of('the bridge as it was') })),
        'a record that says it failed': knowing(seenToWork('BLENDER', '5.2.6', ['asset.export'], { commands: { 'asset.export': { result: 'FAIL', contractSha256: contractNow('asset.export') } } })),
    };
    for (const [why, unchecked] of Object.entries(notThisOne)) {
        const first = await startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId });
        expect([why, (await hostWorks(unchecked)).at(-1)]).toEqual([why, 'ENGINE_NOT_CHECKED']);
        expect(await getAgentRun(ctx, at.bookId, first.id)).toMatchObject({ status: 'STOPPED', calls: [{ commandId: 'asset.export', approval: null }] });
        expect(await readdir(at.root)).not.toContain('Export');
    }

    const deps = knowing(seenToWork('BLENDER', '5.2.6', ['asset.export']));
    const { id } = await startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId });
    expect((await hostWorks(deps)).at(-1)).toBe('WAITING_APPROVAL');
    const call = (await getAgentRun(ctx, at.bookId, id)).calls[0];
    expect(call).toMatchObject({ commandId: 'asset.export', effects: ['WRITE_FILE'], checkpoint: { files: 1 } });
    expect(await readdir(at.root)).not.toContain('Export');
    await decideToolCall(ctx, at.bookId, id, call.id, { decision: 'APPROVED', commandSha256: call.commandSha256, stateSha256: call.stateSha256, checkpointBytes: call.checkpoint!.bytes });
    expect(await hostWorks(deps)).toEqual(['DONE']);
    expect((await getAgentRun(ctx, at.bookId, id)).calls).toMatchObject([{ status: 'EXECUTED', verdict: 'MATCHED', done: true }]);
    expect((await readFile(path.join(at.root, 'Export', 'gate.glb'))).subarray(0, 4).toString()).toBe('glTF');
    expect(await readdir(jobsOf(at.bookId))).toEqual([]);
});

it('without one on this computer the run says so', async () => {
    const at = await linked();
    const { id } = await startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId });
    await hostWorks(on({ platform: 'linux', files: {} }));
    expect(await getAgentRun(ctx, at.bookId, id)).toMatchObject({ status: 'STOPPED', stopReason: 'CALL_FAILED', calls: [] });
});

it('right before a start the maker is asked again: one that nobody signed any more, or that the author no longer names, is not started', async () => {
    const at = 'C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe';
    const may = (by?: string) => mayStartHere(on({ platform: 'win32', files: { [at]: '' }, ...(by ? { signed: { [at]: by } } : {}) }), ctx.workspaceId, 'BLENDER', at, new AbortController().signal);
    expect([await may('Blender Foundation'), await may('Somebody Else'), await may(), await may('BROKEN')]).toEqual([true, false, false, false]);
    await chooseTool(ctx, { tool: 'BLENDER', path: at });
    expect([await may(), await may('BROKEN')]).toEqual([true, false]);
});
