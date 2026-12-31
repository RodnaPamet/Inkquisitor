/**
 * THE TOOL HOST'S JOBS (Phase 13.2, D77), run as the host runs them: a real database, the fake tool of 13.1, real project
 * folders and an app data folder. What each database step refuses is `tool-runs.test.ts`'s; this holds the order they are
 * taken in, and what happens when something goes away between them:
 *
 *   - a trial goes from a click to done, and asks the author once;
 *   - the checkpoint is taken after the yes was asked again, and nothing is changed for a project that moved on;
 *   - a tool that says "done" and did nothing is not done; a capability from before a restart is refused;
 *   - a host killed after the change was sent leaves UNKNOWN, the next host ends the program it had started, and "Check
 *     what happened" settles the call;
 *   - what the folder holds before and after each of the author's answers.
 */
const sent: Array<{ name: string; payload: Record<string, string> }> = [];
jest.mock('@/app-layer/jobs/queue', () => ({
    enqueue: async (name: string, payload: Record<string, string>) => void sent.push({ name, payload }),
}));

import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmod, cp, mkdir, readdir, readFile, rename, rm, stat, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import type { ToolHostDeps } from '@/app-layer/tool-host/deps';
import { executeProjectBible, executeProjectFolder } from '@/app-layer/tool-host/folder';
import { settleRunsLeftBehind } from '@/app-layer/tool-host/jobs';
import { TRIAL_FILE } from '@/app-layer/tool-host/trial-plan';
import { getEnginePage } from '@/app-layer/usecases/engine-page';
import { executeGameRun, executeToolCallCheck } from '@/app-layer/tool-host/run';
import { checkUnknownCall, decideToolCall, getAgentRun, startAgentRun, stopAgentRun, type RunView } from '@/app-layer/usecases/agent-runs';
import { createElement, deleteElement } from '@/app-layer/usecases/bible-elements';
import { linkGameProject, listGameProjects, setProjectFolder, unlinkGameProject, writeBibleToProject } from '@/app-layer/usecases/game-projects';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { prisma } from '@/lib/db';
import { sha256Of } from '@/lib/tools/command';
import { fakeCommand } from '@/lib/tools/fake';
import { newCapabilityKey } from '@/lib/tools/host/capabilities';
import { takeMachineLock } from '@/lib/tools/host/machine-lock';
import { startOf } from '@/lib/tools/host/processes';
import { PROJECT_FOLDER } from '@/lib/tools/project-folder';
import { runInLocalLane } from '../helpers/edition';
import { INK } from '../helpers/fake-tool';
import { hostDeps, hostFolders, oneByOne, type HostFolders } from '../helpers/tool-host';
import { countingCheckpoints, makeGame, silence } from '../helpers/tool-runs';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

const REPO = path.resolve(__dirname, '../..');
let account: Awaited<ReturnType<typeof createAccount>>;
let ctx: WorkspaceRequestContext;
let folders: HostFolders;
let made = 0;

runInLocalLane();
beforeAll(async () => {
    account = await createAccount();
    ctx = workspaceCtx(account);
    folders = await hostFolders();
});
beforeEach(() => void (sent.length = 0));
afterAll(async () => {
    await folders.dispose();
    await prisma.$disconnect();
});

/** A game with a linked folder of its own. */
async function linked(): Promise<{ bookId: string; linkId: string; root: string }> {
    const bookId = await makeGame(ctx);
    const root = await folders.project(`Tower ${++made}`);
    const { project } = await linkGameProject(ctx, bookId, { tool: 'BLENDER', rootPath: root });
    return { bookId, linkId: project.id, root };
}
/** Run what was sent to the host, in order, until nothing is left. */
async function hostWorks(deps: ToolHostDeps): Promise<string[]> {
    const outcomes: string[] = [];
    for (let job = sent.shift(); job; job = sent.shift()) {
        const run = { 'game-run': executeGameRun, 'tool-call-check': executeToolCallCheck, 'project-folder': executeProjectFolder, 'project-bible': executeProjectBible }[job.name]!;
        outcomes.push((await run(job.payload as never, deps)).outcome);
    }
    return outcomes;
}
async function yes(bookId: string, run: RunView): Promise<RunView> {
    const call = run.calls.at(-1)!;
    return decideToolCall(ctx, bookId, run.id, call.id, { decision: 'APPROVED', commandSha256: call.commandSha256, stateSha256: call.stateSha256, ...(call.checkpoint ? { checkpointBytes: call.checkpoint.bytes } : {}) });
}
/** Start a run of this plan, and say yes to its first change. */
async function approved(at: { bookId: string; linkId: string }, deps: ToolHostDeps): Promise<string> {
    const run = await startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId });
    expect((await hostWorks(deps)).at(-1)).toBe('WAITING_APPROVAL');
    await yes(at.bookId, await getAgentRun(ctx, at.bookId, run.id));
    return run.id;
}
const gate = (n: number) => fakeCommand('fake.place', { objects: [{ inkId: INK(1), name: 'Gate', at: [n, 0, 0] }] });
const linkOf = async (linkId: string) => prisma.gameProjectLink.findUniqueOrThrow({ where: { id: linkId } });

describe('a run', () => {
    it('a trial goes from a click to done, and asks the author about its one file and its build', async () => {
        const at = await linked();
        const deps = hostDeps(folders.appData, { checkpoints: countingCheckpoints() });
        const { id } = await startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId });
        // The look at the new folder finds a run on it and leaves it alone: the run looks itself.
        expect(await hostWorks(deps)).toEqual(['RUN_IN_PROGRESS', 'WAITING_APPROVAL']);
        const waiting = await getAgentRun(ctx, at.bookId, id);
        expect(waiting).toMatchObject({ status: 'WAITING_APPROVAL', calls: [{ commandId: 'project.check', status: 'EXECUTED' }, { commandId: 'fake.write', status: 'PROPOSED', effects: ['WRITE_FILE'], checkpoint: { files: 1, bytes: 12 }, done: false }] });
        await expect(readFile(path.join(at.root, TRIAL_FILE))).rejects.toThrow('ENOENT');

        expect((await yes(at.bookId, waiting)).status).toBe('QUEUED');
        expect(await hostWorks(deps)).toEqual(['WAITING_APPROVAL']);
        const building = await getAgentRun(ctx, at.bookId, id);
        expect(building.calls.slice(1)).toMatchObject([{ status: 'EXECUTED', verdict: 'MATCHED', done: true, checkpointId: expect.stringMatching(/^checkpoint-/) }, { commandId: 'fake.build', status: 'PROPOSED', effects: ['BUILD'], checkpoint: null }]);
        expect(await readFile(path.join(at.root, TRIAL_FILE), 'utf8')).toContain('You can delete this file.');
        await yes(at.bookId, building);
        expect(await hostWorks(deps)).toEqual(['DONE']);
        const done = await getAgentRun(ctx, at.bookId, id);
        expect(done).toMatchObject({ status: 'DONE', stopReason: null, calls: [{}, {}, { status: 'EXECUTED', verdict: 'MATCHED', done: true, approval: { used: true } }] });
        // What it was driven with is shown in full, and its files are the app's, not the project's.
        const [project] = (await listGameProjects(ctx, at.bookId)).projects;
        expect(project).toMatchObject({ state: 'LINKED', looked: true, engineVersion: '0.0.0-fake', program: { executable: path.resolve('/fake-tool'), state: 'READY' } });
        expect((await readdir(path.join(folders.appData, 'projects', at.bookId, 'jobs'))).sort()).toEqual(done.calls.filter((c) => c.commandId !== 'fake.write').map((c) => c.id).sort());
        // Another job for a run that is over finds nothing to do.
        expect(await executeGameRun({ workspaceId: ctx.workspaceId, runId: id }, deps)).toEqual({ ran: false, outcome: 'NOT_QUEUED' });
    });

    it('a yes for the run lets every later build of it go on by itself', async () => {
        const at = await linked();
        const deps = hostDeps(folders.appData, { planner: oneByOne(fakeCommand('fake.build', { tests: 1 }), fakeCommand('fake.build', { tests: 2 })) });
        const { id } = await startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId });
        await hostWorks(deps);
        const call = (await getAgentRun(ctx, at.bookId, id)).calls[0];
        await decideToolCall(ctx, at.bookId, id, call.id, { decision: 'APPROVED', commandSha256: call.commandSha256, stateSha256: call.stateSha256, forRun: true });
        expect(await hostWorks(deps)).toEqual(['DONE']);
        expect((await getAgentRun(ctx, at.bookId, id)).calls.map((c) => c.done)).toEqual([true, true]);
    });

    it('a change waits for a checkpoint store, and one that keeps none, or fails, blocks it', async () => {
        const at = await linked();
        const none = await startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId });
        expect((await hostWorks(hostDeps(folders.appData, { planner: oneByOne(gate(1)) }))).at(-1)).toBe('CHECKPOINT_REQUIRED');
        expect(await getAgentRun(ctx, at.bookId, none.id)).toMatchObject({ status: 'STOPPED', stopReason: 'CHECKPOINT_FAILED' });

        const broken = hostDeps(folders.appData, { planner: oneByOne(gate(1)), checkpoints: { ...countingCheckpoints(), take: async () => Promise.reject(new Error('no room')) } });
        const run = await approved(at, broken);
        expect(await hostWorks(broken)).toEqual(['CHECKPOINT_REQUIRED']);
        expect(await getAgentRun(ctx, at.bookId, run)).toMatchObject({ stopReason: 'CHECKPOINT_FAILED', calls: [{ status: 'REFUSED' }] });
        await expect(readFile(path.join(at.root, 'Fake/scene.json'))).rejects.toThrow('ENOENT');
    });

    it('a project somebody changed after the yes is not touched: no checkpoint, no change, and the plan is offered again', async () => {
        const at = await linked();
        const checkpoints = countingCheckpoints();
        const deps = hostDeps(folders.appData, { planner: oneByOne(gate(1)), checkpoints });
        const run = await approved(at, deps);
        await writeFile(path.join(at.root, 'notes.txt'), 'mine');
        expect(await hostWorks(deps)).toEqual(['STATE_CHANGED']);
        expect(checkpoints.asked).toEqual([]);
        expect(await getAgentRun(ctx, at.bookId, run)).toMatchObject({ status: 'WAITING_APPROVAL', calls: [{ status: 'REFUSED', errorCode: 'STATE_CHANGED' }, { status: 'PROPOSED' }] });
        // Said yes to as it is now, it goes on.
        await yes(at.bookId, await getAgentRun(ctx, at.bookId, run));
        expect(await hostWorks(deps)).toEqual(['DONE']);
        expect(checkpoints.asked).toMatchObject([{ projectRoot: at.root, writes: ['Fake/scene.json'] }]);
    });

    it('another folder put where the project was, after the yes, ends it STATE_CHANGED before any checkpoint', async () => {
        const at = await linked();
        const checkpoints = countingCheckpoints();
        const deps = hostDeps(folders.appData, { planner: oneByOne(gate(1)), checkpoints });
        const run = await approved(at, deps);
        await rename(at.root, `${at.root} away`);
        await mkdir(at.root);
        expect(await hostWorks(deps)).toEqual(['STATE_CHANGED']);
        expect(checkpoints.asked).toEqual([]);
        expect(await getAgentRun(ctx, at.bookId, run)).toMatchObject({ status: 'STOPPED', stopReason: 'STATE_CHANGED', calls: [{ status: 'REFUSED' }] });
        expect((await linkOf(at.linkId)).state).toBe('MOVED');
        expect(await readdir(at.root)).toEqual([]);
        await expect(startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId })).rejects.toMatchObject({ details: { reason: 'FOLDER_MISSING', state: 'MOVED' } });
    });

    it('a tool that answers "done" and did nothing is not done, and the run stops', async () => {
        const at = await linked();
        const deps = hostDeps(folders.appData, {
            planner: oneByOne(gate(1), gate(2)),
            checkpoints: countingCheckpoints(),
            apply: async () => ({ outcome: 'EXECUTED', value: { changes: [], wrote: [], outputs: [], stateSha256: 'a'.repeat(64) as never } }),
        });
        const run = await approved(at, deps);
        expect(await hostWorks(deps)).toEqual(['READ_BACK_FAILED']);
        expect(await getAgentRun(ctx, at.bookId, run)).toMatchObject({ status: 'STOPPED', stopReason: 'READ_BACK_FAILED', calls: [{ status: 'EXECUTED', verdict: 'MISMATCHED', done: false }] });
    });

    it('a capability made before the host restarted is refused, and nothing is changed', async () => {
        const at = await linked();
        const [before, after] = [newCapabilityKey(), newCapabilityKey()];
        const deps = hostDeps(folders.appData, { planner: oneByOne(gate(1)), checkpoints: countingCheckpoints(), capabilities: { mint: before.mint, verify: after.verify } });
        const run = await approved(at, deps);
        expect(await hostWorks(deps)).toEqual(['CALL_FAILED']);
        expect(await getAgentRun(ctx, at.bookId, run)).toMatchObject({ stopReason: 'CALL_FAILED', calls: [{ status: 'FAILED', errorCode: 'CAPABILITY_REFUSED' }] });
        await expect(readFile(path.join(at.root, 'Fake/scene.json'))).rejects.toThrow('ENOENT');
    });

    it('a role changed to READER after the yes stops the job before the tool is asked for anything', async () => {
        const other = await createAccount();
        const [theirs, bookId] = [workspaceCtx(other), await makeGame(workspaceCtx(other))];
        const { project } = await linkGameProject(theirs, bookId, { tool: 'BLENDER', rootPath: await folders.project('Theirs') });
        const deps = hostDeps(folders.appData, { planner: oneByOne(gate(1)), checkpoints: countingCheckpoints() });
        const { id } = await startAgentRun(theirs, bookId, { projectLinkId: project.id });
        await hostWorks(deps);
        const call = (await getAgentRun(theirs, bookId, id)).calls[0];
        await decideToolCall(theirs, bookId, id, call.id, { decision: 'APPROVED', commandSha256: call.commandSha256, stateSha256: call.stateSha256, checkpointBytes: call.checkpoint!.bytes });
        const successor = await prisma.user.create({ data: { email: `${id}@example.test` } });
        await prisma.workspaceMembership.create({ data: { workspaceId: theirs.workspaceId, userId: successor.id, role: 'OWNER' } });
        await prisma.workspaceMembership.updateMany({ where: { workspaceId: theirs.workspaceId, userId: other.userId }, data: { role: 'READER' } });
        const offered = jest.fn(deps.offer);
        expect(await hostWorks({ ...deps, offer: offered })).toEqual(['NOT_PERMITTED']);
        expect(offered).not.toHaveBeenCalled();
        expect(await prisma.agentRun.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'STOPPED', stopReason: 'NOT_PERMITTED' });
    });

    it('two projects are worked on one after the other', async () => {
        const [a, b] = [await linked(), await linked()];
        const runs = [(await startAgentRun(ctx, a.bookId, { projectLinkId: a.linkId })).id, (await startAgentRun(ctx, b.bookId, { projectLinkId: b.linkId })).id];
        await expect(startAgentRun(ctx, a.bookId, { projectLinkId: a.linkId })).rejects.toMatchObject({ details: { reason: 'RUN_IN_PROGRESS', runId: runs[0] } });
        expect(await hostWorks(hostDeps(folders.appData, { checkpoints: countingCheckpoints() }))).toEqual(['RUN_IN_PROGRESS', 'RUN_IN_PROGRESS', 'WAITING_APPROVAL', 'WAITING_APPROVAL']);
        expect((await Promise.all([getAgentRun(ctx, a.bookId, runs[0]), getAgentRun(ctx, b.bookId, runs[1])])).map((r) => r.status)).toEqual(['WAITING_APPROVAL', 'WAITING_APPROVAL']);
    });

    it.each([
        ['the author stops it', 'AUTHOR_STOPPED'],
        ['the host goes down', 'CALL_UNKNOWN'],
    ])('while a change is under way, %s: it is called off, and what it did is UNKNOWN', async (_what, reason) => {
        const at = await linked();
        const hostGoesDown = new AbortController();
        let under: (() => void) | undefined;
        const underWay = new Promise<void>((resolve) => (under = resolve));
        const deps = hostDeps(folders.appData, {
            planner: oneByOne(gate(1)),
            checkpoints: countingCheckpoints(),
            signal: hostGoesDown.signal,
            beatMs: 50,
            apply: (_real, signal) =>
                new Promise((resolve) => {
                    under!();
                    signal.addEventListener('abort', () => resolve({ outcome: 'UNKNOWN', reason: 'CONNECTION_LOST' }), { once: true });
                }),
        });
        const run = await approved(at, deps);
        const working = hostWorks(deps);
        await underWay;
        if (reason === 'AUTHOR_STOPPED') await stopAgentRun(ctx, at.bookId, run);
        else hostGoesDown.abort();
        await working;
        expect(await getAgentRun(ctx, at.bookId, run)).toMatchObject({ status: 'STOPPED', stopReason: reason, calls: [{ status: 'UNKNOWN', needsLooking: true }] });
    });

    it('a host that goes down between two steps says so', async () => {
        const at = await linked();
        const goesDown = new AbortController();
        const { id } = await startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId });
        const planner: ToolHostDeps['planner'] = async () => {
            goesDown.abort(new Error('worker shutting down'));
            return gate(1);
        };
        await hostWorks(hostDeps(folders.appData, { signal: goesDown.signal, planner, checkpoints: countingCheckpoints() }));
        expect((await getAgentRun(ctx, at.bookId, id)).stopReason).toBe('HOST_STOPPED');
    });
});

it('a host killed after the change was sent: UNKNOWN, its program is ended by the next host, and reading back settles it', async () => {
    const at = await linked();
    const checkpoints = countingCheckpoints();
    const deps = hostDeps(folders.appData, { planner: oneByOne(gate(7)), checkpoints });
    const run = await approved(at, deps);
    const [job] = sent.splice(0);
    const appData = await folders.project('app data of the killed one');
    const host = spawn(process.execPath, ['--import', 'tsx', path.join(REPO, 'tests/fixtures/tool-host/host-that-is-killed.ts'), appData, job.payload.workspaceId, run], {
        cwd: REPO,
        env: { ...process.env, NODE_ENV: 'development', LOG_LEVEL: 'silent', SKIP_ENV_VALIDATION: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    let complaint = '';
    host.stderr.on('data', (d: Buffer) => (complaint += d.toString()));
    const gone = once(host, 'exit');
    try {
        let editor = 0;
        for await (const line of createInterface({ input: host.stdout })) {
            const said = /^CHANGED (\d+)$/.exec(line);
            if (said) {
                editor = Number(said[1]);
                break;
            }
        }
        expect([editor > 0, complaint]).toEqual([true, '']);
        expect((await getAgentRun(ctx, at.bookId, run)).calls[0].status).toBe('INTENDED');
        // While it lives nobody takes its place.
        await expect(takeMachineLock(appData)).rejects.toThrow('Another tool host is running');
        host.kill('SIGKILL');
        await gone;
        expect(startOf(editor)).not.toBeNull();

        const next = await takeMachineLock(appData);
        expect([next.endedChild, startOf(editor)]).toEqual([true, null]);
        next.release();
        await silence(ctx, run, 3 * 60_000);
        expect(await settleRunsLeftBehind()).toBeGreaterThanOrEqual(1);
        const lost = await getAgentRun(ctx, at.bookId, run);
        expect(lost).toMatchObject({ status: 'STOPPED', stopReason: 'CLAIM_EXPIRED', calls: [{ status: 'UNKNOWN', verdict: null, done: false, needsLooking: true }] });
        await expect(startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId })).rejects.toMatchObject({ details: { reason: 'CALL_UNSETTLED' } });

        await checkUnknownCall(ctx, at.bookId, run, lost.calls[0].id);
        expect(await hostWorks(deps)).toEqual(['EXECUTED']);
        expect((await getAgentRun(ctx, at.bookId, run)).calls[0]).toMatchObject({ status: 'EXECUTED', verdict: 'MATCHED', needsLooking: false });
        // Settled, there is nothing more to ask.
        await checkUnknownCall(ctx, at.bookId, run, lost.calls[0].id);
        expect(sent).toEqual([]);
    } finally {
        if (host.exitCode === null && host.signalCode === null) host.kill('SIGKILL');
    }
}, 60_000);

describe('what the page reads', () => {
    it('opens on the run that is not over, else the newest; and shows a member who may not run anything only that', async () => {
        const at = await linked();
        const deps = hostDeps(folders.appData);
        expect((await getEnginePage(ctx, at.bookId)).initial).toMatchObject({ projects: { projects: [{ looked: false }] }, runs: { runs: [] }, run: null });
        const first = await startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId });
        await hostWorks(deps);
        await stopAgentRun(ctx, at.bookId, first.id);
        expect((await getEnginePage(ctx, at.bookId)).initial!.run).toMatchObject({ id: first.id, status: 'STOPPED' });
        const second = await startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId });
        const page = await getEnginePage(ctx, at.bookId);
        expect([page.initial!.run!.id, page.canRun, page.limitedProtection]).toEqual([second.id, true, process.platform !== 'linux']);
        await stopAgentRun(ctx, at.bookId, second.id);
        const reader = await getEnginePage(workspaceCtx(account, 'READER'), at.bookId);
        expect(reader).toEqual({ book: { id: at.bookId, title: page.book.title }, initial: null, canRun: false, limitedProtection: page.limitedProtection });
        const novel = await prisma.book.create({ data: { workspaceId: ctx.workspaceId, title: 'A novel' } });
        await expect(getEnginePage(ctx, novel.id)).rejects.toMatchObject({ status: 404 });
        const edition = process.env.INKQUISITOR_EDITION;
        process.env.INKQUISITOR_EDITION = 'online';
        await expect(getEnginePage(ctx, at.bookId)).rejects.toMatchObject({ status: 404 });
        process.env.INKQUISITOR_EDITION = edition;
    });
});

describe('version control', () => {
    const git = (root: string, ...args: string[]) => execFileSync('git', args, { cwd: root, env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@example.com', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@example.com' }, stdio: 'pipe' });
    const seen = async (bookId: string) => (await listGameProjects(ctx, bookId)).projects[0].versionControl;

    it('Git is only named until the author trusts the files, and is asked what changed after it', async () => {
        const at = await linked();
        const deps = hostDeps(folders.appData);
        const marker = path.join(folders.top, 'ran');
        git(at.root, 'init', '-q', '-b', 'main');
        await writeFile(path.join(at.root, 'level.txt'), 'one\n');
        git(at.root, 'add', 'level.txt');
        git(at.root, 'commit', '-q', '-m', 'one');
        git(at.root, 'config', 'core.fsmonitor', `touch '${marker}'`);
        await writeFile(path.join(at.root, 'level.txt'), 'two\n');
        expect(await hostWorks(deps)).toEqual(['LINKED']);
        expect(await seen(at.bookId)).toEqual({ kind: 'GIT', perforce: false, git: { state: 'NOT_TRUSTED' }, readAt: expect.any(String) });

        await setProjectFolder(ctx, at.bookId, at.linkId, { filesAllowed: false, bibleAllowed: false, filesTrusted: true });
        expect(await hostWorks(deps)).toEqual(['LINKED']);
        expect(await seen(at.bookId)).toMatchObject({ git: { state: 'READ', branch: 'main', changed: { count: 1, shown: ['level.txt'] }, untracked: { count: expect.any(Number) } } });
        expect(await readdir(folders.top)).not.toContain('ran');
        // An answer that says nothing of it leaves it as it is; a no takes back what was known.
        await setProjectFolder(ctx, at.bookId, at.linkId, { filesAllowed: false, bibleAllowed: false });
        expect((await linkOf(at.linkId)).filesTrusted).toBe(true);
        await setProjectFolder(ctx, at.bookId, at.linkId, { filesAllowed: false, bibleAllowed: false, filesTrusted: false });
        // At once: the host may not be there to look again.
        expect(await seen(at.bookId)).toMatchObject({ git: { state: 'NOT_TRUSTED' } });
        await hostWorks(deps);
        expect(await seen(at.bookId)).toMatchObject({ git: { state: 'NOT_TRUSTED' } });
        const answers = await prisma.auditLog.findMany({ where: { workspaceId: ctx.workspaceId, action: 'GAME_PROJECT_TRUST_SET', entityId: at.linkId }, orderBy: { createdAt: 'asc' } });
        expect(answers.map((a) => a.detailsJson)).toEqual([true, false].map((trusted) => ({ bookId: at.bookId, trusted })));
    });

    it('a project that cannot be read through says so, and one whose host closes keeps what was known', async () => {
        const at = await linked();
        git(at.root, 'init', '-q');
        const closing = new AbortController();
        await setProjectFolder(ctx, at.bookId, at.linkId, { filesAllowed: false, bibleAllowed: false, filesTrusted: true });
        await hostWorks(hostDeps(folders.appData));
        const before = await seen(at.bookId);
        closing.abort();
        await executeProjectFolder({ workspaceId: ctx.workspaceId, projectLinkId: at.linkId, userId: ctx.userId }, hostDeps(folders.appData, { signal: closing.signal }));
        expect(await seen(at.bookId)).toEqual(before);
        await writeFile(Buffer.concat([Buffer.from(`${at.root}/`), Buffer.from([0xff, 0xfe])]), 'a name that is no text');
        await executeProjectFolder({ workspaceId: ctx.workspaceId, projectLinkId: at.linkId, userId: ctx.userId }, hostDeps(folders.appData));
        expect(await seen(at.bookId)).toMatchObject({ kind: 'GIT', git: { state: 'FAILED', why: 'PROJECT_NOT_READ' } });
    });

    it.each([
        ['.p4config', 'NOT_CHECKED_OUT'],
        ['readme.txt', 'READ_ONLY'],
    ])('a read-only file is never written, and its flag stays (%s)', async (mark, code) => {
        const at = await linked();
        await hostWorks(hostDeps(folders.appData));
        const file = path.join(at.root, 'Spec', 'towers.txt');
        const deps = hostDeps(folders.appData, { checkpoints: countingCheckpoints(), planner: oneByOne(fakeCommand('fake.write', { files: [{ inkId: INK(5), file: 'Spec/towers.txt', text: '{"n":1}' }] })) });
        await writeFile(path.join(at.root, mark), '');
        await mkdir(path.dirname(file));
        // As the stand-in writes one of its own: a file somebody else wrote is refused for that (14.3).
        const own = `ink ${INK(5)} ${sha256Of('{"n":0}')}\n{"n":0}`;
        await writeFile(file, own);
        await chmod(file, 0o444);
        const { id } = await startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId });
        // Before the author is asked.
        expect(await hostWorks(deps)).toEqual([code]);
        expect((await getAgentRun(ctx, at.bookId, id)).calls.map((c) => [c.status, c.errorCode])).toEqual([['REFUSED', code]]);
        // And again after their yes, when it was put back meanwhile.
        await chmod(file, 0o644);
        const second = await approved(at, deps);
        await chmod(file, 0o444);
        expect(await hostWorks(deps)).toEqual([code]);
        expect((await getAgentRun(ctx, at.bookId, second)).calls.at(-1)).toMatchObject({ status: 'REFUSED', errorCode: code });
        expect([await readFile(file, 'utf8'), (await stat(file)).mode & 0o777]).toEqual([own, 0o444]);
    });
});

describe('the project folder', () => {
    const inside = async (root: string): Promise<string[]> => (await readdir(path.join(root, PROJECT_FOLDER), { recursive: true })).sort();

    it('while the author has allowed nothing it holds two ids and a number, and no name', async () => {
        const at = await linked();
        expect(await hostWorks(hostDeps(folders.appData))).toEqual(['LINKED']);
        expect(await inside(at.root)).toEqual(['.gitignore', 'local', 'project.json']);
        const text = await readFile(path.join(at.root, PROJECT_FOLDER, 'project.json'), 'utf8');
        expect(JSON.parse(text)).toEqual({ formatVersion: 1, projectFileId: (await linkOf(at.linkId)).projectFileId, bookId: at.bookId });
        expect(text).not.toMatch(/Drowned|Tower|tmp/);
        expect(await readFile(path.join(at.root, PROJECT_FOLDER, '.gitignore'), 'utf8')).toBe('local/\n');
    });

    it('the first yes makes the folders for what holds names, and the second writes the bible, one way', async () => {
        const at = await linked();
        const deps = hostDeps(folders.appData);
        const keep = await createElement(ctx, at.bookId, { kind: 'CHARACTER', name: 'Mira Vale' });
        const goes = await createElement(ctx, at.bookId, { kind: 'CHARACTER', name: 'Ostrik' });
        const edited = await createElement(ctx, at.bookId, { kind: 'CHARACTER', name: 'Con' });
        await setProjectFolder(ctx, at.bookId, at.linkId, { filesAllowed: true, bibleAllowed: false });
        await expect(writeBibleToProject(ctx, at.bookId, at.linkId)).rejects.toMatchObject({ details: { reason: 'BIBLE_NOT_ALLOWED' } });
        await hostWorks(deps);
        expect(await inside(at.root)).toEqual(['.gitignore', 'assets', 'layouts', 'local', 'locks', 'project.json', 'spec']);

        await setProjectFolder(ctx, at.bookId, at.linkId, { filesAllowed: true, bibleAllowed: true });
        await writeBibleToProject(ctx, at.bookId, at.linkId);
        expect(await hostWorks(deps)).toEqual(['LINKED', 'WRITTEN']);
        const characters = path.join(at.root, PROJECT_FOLDER, 'bible/character');
        // `con.md` is a device on Windows.
        expect((await readdir(characters)).sort()).toEqual(['_index.md', 'con_.md', 'mira-vale.md', 'ostrik.md']);
        expect(await readFile(path.join(characters, 'mira-vale.md'), 'utf8')).toContain('Mira Vale');
        const first = (await linkOf(at.linkId)).bibleWrittenAt!;

        // Written again: what we wrote and is gone from the bible goes, what somebody changed since stays, and an edit
        // of a file that is still ours to write is written over.
        await deleteElement(ctx, at.bookId, goes.id);
        await deleteElement(ctx, at.bookId, edited.id);
        await writeFile(path.join(characters, 'con_.md'), 'a note of mine');
        await writeFile(path.join(characters, 'mira-vale.md'), 'scribbled over');
        await writeBibleToProject(ctx, at.bookId, at.linkId);
        expect(await hostWorks(deps)).toEqual(['WRITTEN']);
        expect((await readdir(characters)).sort()).toEqual(['_index.md', 'con_.md', 'mira-vale.md']);
        expect(await readFile(path.join(characters, 'con_.md'), 'utf8')).toBe('a note of mine');
        expect(await readFile(path.join(characters, 'mira-vale.md'), 'utf8')).toContain('Mira Vale');
        expect((await linkOf(at.linkId)).bibleWrittenAt!.getTime()).toBeGreaterThan(first.getTime());
        // Nothing came back into the bible.
        expect(await prisma.bibleEntryVersion.count({ where: { elementId: keep.id } })).toBe(1);

        // The yes taken back after the click, before the host gets to it.
        await writeBibleToProject(ctx, at.bookId, at.linkId);
        const [late] = sent.splice(0);
        await setProjectFolder(ctx, at.bookId, at.linkId, { filesAllowed: false, bibleAllowed: false });
        expect(await executeProjectBible(late.payload as never, deps)).toEqual({ ran: false, outcome: 'NOT_ALLOWED' });
        await expect(setProjectFolder(ctx, at.bookId, at.linkId, { filesAllowed: false, bibleAllowed: true })).rejects.toMatchObject({ details: { reason: 'BIBLE_NEEDS_FILES' } });
    });

    it('a folder that is gone, and then back, is found again; a strange one in its place is not', async () => {
        const at = await linked();
        const deps = hostDeps(folders.appData);
        await hostWorks(deps);
        const look = async () => (await executeProjectFolder({ workspaceId: ctx.workspaceId, projectLinkId: at.linkId, userId: ctx.userId }, deps)).outcome;
        await rename(at.root, `${at.root} away`);
        expect([await look(), (await linkOf(at.linkId)).state]).toEqual(['MISSING', 'MISSING']);
        await writeFile(at.root, 'a file, not a folder');
        expect(await look()).toBe('MISSING');
        await rm(at.root);
        await mkdir(at.root);
        expect(await look()).toBe('MOVED');
        expect(await readdir(at.root)).toEqual([]);
        await rm(at.root, { recursive: true });
        await cp(`${at.root} away`, at.root, { recursive: true });
        expect([await look(), (await linkOf(at.linkId)).state]).toEqual(['LINKED', 'LINKED']);
    });

    it('a link that leads into another game’s folder is told by where it leads, and so is one that lies in it by its text', async () => {
        const at = await linked();
        const other = await makeGame(ctx, 'Another');
        for (const rootPath of [path.join(at.root, 'Assets'), folders.top]) {
            await expect(linkGameProject(ctx, other, { tool: 'BLENDER', rootPath })).rejects.toMatchObject({ details: { reason: 'FOLDER_LINKED_ELSEWHERE' } });
        }
        await mkdir(path.join(at.root, 'Assets'));
        const alias = path.join(folders.top, `alias ${made}`);
        await symlink(path.join(at.root, 'Assets'), alias);
        sent.length = 0;
        const { project } = await linkGameProject(ctx, other, { tool: 'BLENDER', rootPath: alias });
        expect(await hostWorks(hostDeps(folders.appData))).toEqual(['MOVED']);
        expect((await linkOf(project.id)).state).toBe('MOVED');
        expect(await readdir(path.join(at.root, 'Assets'))).toEqual([]);
    });

    it('let go and linked to another game, the folder is that game’s; its old game keeps no claim', async () => {
        const at = await linked();
        const deps = hostDeps(folders.appData);
        await hostWorks(deps);
        const before = (await linkOf(at.linkId)).projectFileId;
        await unlinkGameProject(ctx, at.bookId, at.linkId);
        const next = await makeGame(ctx, 'The next one');
        const { project } = await linkGameProject(ctx, next, { tool: 'BLENDER', rootPath: at.root });
        expect(await hostWorks(deps)).toEqual(['LINKED']);
        const file = JSON.parse(await readFile(path.join(at.root, PROJECT_FOLDER, 'project.json'), 'utf8')) as { bookId: string; projectFileId: string };
        expect(file.bookId).toBe(next);
        expect(file.projectFileId).toBe((await linkOf(project.id)).projectFileId);
        expect(file.projectFileId).not.toBe(before);
    });

    it('the app’s own folder is nobody’s project', async () => {
        const kept = process.env.FILE_STORAGE_ROOT;
        process.env.FILE_STORAGE_ROOT = folders.appData;
        try {
            for (const rootPath of [folders.appData, path.join(folders.appData, 'projects')]) {
                await expect(linkGameProject(ctx, await makeGame(ctx), { tool: 'BLENDER', rootPath })).rejects.toMatchObject({ details: { reason: 'PATH_INVALID', problem: 'OWN_FOLDER' } });
            }
        } finally {
            if (kept === undefined) delete process.env.FILE_STORAGE_ROOT;
            else process.env.FILE_STORAGE_ROOT = kept;
        }
    });
});
