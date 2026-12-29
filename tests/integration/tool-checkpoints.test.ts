/**
 * CHECKPOINTS AND GOING BACK, AS THE HOST DOES THEM (Phase 13.3, D78): a real database, the fake tool, real project
 * folders and the real store. What the store itself holds to is `tests/unit/tools/checkpoint/`'s. This holds the rest:
 *
 *   - THE PHASE'S EXIT: a plan is shown, approved, run and taken back, and the folder is byte for byte what it was;
 *   - no copy, no change: too little room, a folder for copies that is not there, a file saved since it was copied;
 *   - what the plan did not name is named, stops the run, and is taken back too;
 *   - a file changed by hand after the change stops the rollback, and nothing is moved, until the author has chosen;
 *   - a host cut off in the middle: the next one ends it, whichever way, before anything else is done to the project;
 *   - old copies go, and what is gone offers no way back; the purges clear a folder the author chose, and only ours in it.
 */
const sent: Array<{ name: string; payload: Record<string, string> }> = [];
let queueDown = false;
jest.mock('@/app-layer/jobs/queue', () => ({
    enqueue: async (name: string, payload: Record<string, string>) => {
        if (queueDown) throw new Error('the queue is down');
        sent.push({ name, payload });
    },
}));

import { existsSync, writeFileSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { clearMarks, idlePruner, placeOf, projectCheckpoints, pruneAll, resumeAll } from '@/app-layer/tool-host/checkpoints';
import type { ToolHostDeps } from '@/app-layer/tool-host/deps';
import { executeProjectFolder } from '@/app-layer/tool-host/folder';
import { executeRunRollback } from '@/app-layer/tool-host/rollback';
import { executeGameRun } from '@/app-layer/tool-host/run';
import { trialPlan } from '@/app-layer/tool-host/trial-plan';
import { noteCheckpointBegun, noteReceiptInTx, takeRollback } from '@/app-layer/usecases/checkpoint-steps';
import { decideToolCall, getAgentRun, startAgentRun, stopAgentRun, type CheckpointView, type RunView } from '@/app-layer/usecases/agent-runs';
import { purgeDeletedBooks } from '@/app-layer/usecases/book-purge';
import { linkGameProject, listGameProjects, lookAtProjectFolder, setCheckpointFolder, setProjectFolder, unlinkGameProject } from '@/app-layer/usecases/game-projects';
import { rollBackRun } from '@/app-layer/usecases/run-rollback';
import { storeGameDocumentInTx } from '@/app-layer/usecases/game-documents';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { checkpointFolder } from '@/lib/tools/app-data';
import { CHOSEN_CHECKPOINTS } from '@/lib/tools/root-path';
import { rollBack } from '@/lib/tools/checkpoint/rollback';
import type { Project } from '@/lib/tools/checkpoint/store';
import { fakeCommand, offerFakeTool, type FakeTool } from '@/lib/tools/fake';
import { APPROVAL_LIFETIME_MS, checkpointAtMost } from '@/lib/tools/run-vocabulary';
import { PLENTY, pictureOf as pictureOfAll } from '../helpers/checkpoints';
import { runInLocalLane } from '../helpers/edition';
import { INK } from '../helpers/fake-tool';
import { gitTop, type GitTop } from '../helpers/git-project';
import { hostDeps, hostFolders, oneByOne, type HostFolders } from '../helpers/tool-host';
import { makeGame } from '../helpers/tool-runs';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

/** The project as the author has it. What we keep for ourselves in `.inkquisitor/local`, the plans, is no part of it. */
const pictureOf = async (root: string) => Object.fromEntries(Object.entries(await pictureOfAll(root)).filter(([file]) => !file.startsWith('.inkquisitor/local')));

let ctx: WorkspaceRequestContext;
let folders: HostFolders;
let made = 0;

runInLocalLane();
beforeAll(async () => {
    ctx = workspaceCtx(await createAccount());
    folders = await hostFolders();
});
beforeEach(() => {
    sent.length = 0;
    queueDown = false;
});
afterAll(async () => {
    await folders.dispose();
    await prisma.$disconnect();
});

const store = (disk: Project['disk'] = { freeBytes: async () => PLENTY }) => projectCheckpoints({ appData: folders.appData, disk });
const write = (n: number, file = 'Notes/gate.txt') => fakeCommand('fake.write', { files: [{ inkId: INK(3), file, text: `gate ${n}` }] });
const deps = (over: Parameters<typeof hostDeps>[1] = {}): ToolHostDeps => hostDeps(folders.appData, { planner: oneByOne(write(1)), checkpoints: store(), ...over });

interface At {
    bookId: string;
    linkId: string;
    root: string;
}
/** A game, and a project with files of the author's and a git folder of theirs. */
async function linked(): Promise<At> {
    const bookId = await makeGame(ctx);
    const root = await folders.project(`Tower ${++made}`);
    for (const [file, text] of Object.entries({ 'Assets/tower.blend': 'the tower\0\u0001', 'Assets/moss.png': 'moss', 'readme.md': 'mine', '.git/HEAD': 'ref: refs/heads/main\n', '.git/index': 'theirs' })) {
        await mkdir(path.dirname(path.join(root, file)), { recursive: true });
        await writeFile(path.join(root, file), text);
    }
    const { project } = await linkGameProject(ctx, bookId, { tool: 'BLENDER', rootPath: root });
    return { bookId, linkId: project.id, root };
}
async function hostWorks(d: ToolHostDeps): Promise<string[]> {
    const outcomes: string[] = [];
    for (let job = sent.shift(); job; job = sent.shift()) {
        const run = { 'game-run': executeGameRun, 'run-rollback': executeRunRollback, 'project-folder': executeProjectFolder }[job.name]!;
        outcomes.push((await run(job.payload as never, d)).outcome);
    }
    return outcomes;
}
async function yes(at: At, runId: string): Promise<void> {
    const call = (await getAgentRun(ctx, at.bookId, runId)).calls.at(-1)!;
    await decideToolCall(ctx, at.bookId, runId, call.id, { decision: 'APPROVED', commandSha256: call.commandSha256, stateSha256: call.stateSha256, ...(call.checkpoint ? { checkpointBytes: call.checkpoint.bytes } : {}) });
}
/** A run up to the author's question, and the project as it was then. */
async function asked(at: At, d: ToolHostDeps): Promise<{ runId: string; before: Record<string, string> }> {
    const { id } = await startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId });
    expect((await hostWorks(d)).at(-1)).toBe('WAITING_APPROVAL');
    return { runId: id, before: await pictureOf(at.root) };
}
/** A run with one change, carried out. */
async function carriedOut(at: At, d: ToolHostDeps = deps()): Promise<{ runId: string; before: Record<string, string>; outcome: string }> {
    const a = await asked(at, d);
    await yes(at, a.runId);
    return { ...a, outcome: (await hostWorks(d)).at(-1)! };
}
const view = (at: At, runId: string): Promise<RunView> => getAgentRun(ctx, at.bookId, runId);
async function look(at: At, runId: string, d: ToolHostDeps = deps(), checkpointId?: string): Promise<CheckpointView> {
    await rollBackRun(ctx, at.bookId, runId, { do: 'LOOK', ...(checkpointId ? { checkpointId } : {}) });
    await hostWorks(d);
    const { checkpoints } = await view(at, runId);
    return checkpoints.find((c) => (checkpointId ? c.id === checkpointId : c.rollback !== null))!;
}
const goBack = (at: At, runId: string, c: CheckpointView, over: Record<string, unknown> = {}): Promise<RunView> =>
    rollBackRun(ctx, at.bookId, runId, { do: 'GO_BACK', checkpointId: c.id, previewSha256: c.rollback!.shown!.sha256, bytes: c.rollback!.shown!.bytes, files: {}, others: null, ...over });
const refusal = async (p: Promise<unknown>): Promise<Record<string, unknown>> => p.then(() => ({ passed: true }), (err: { details?: Record<string, unknown> }) => err.details ?? { err });
const trail = async (action: string, entityId: string) => (await prisma.auditLog.findMany({ where: { workspaceId: ctx.workspaceId, action, entityId } })).map((r) => r.detailsJson);

describe('a change, and the way back', () => {
    it('a plan is shown, approved, run and taken back, and the folder is byte for byte what it was; and that is taken back too', async () => {
        const at = await linked();
        const d = deps({ planner: trialPlan });
        const { runId, before } = await asked(at, d);
        const waiting = (await view(at, runId)).calls.at(-1)!;
        // The size is part of the question. The author's git folder is not copied, and the four files outside it are.
        expect(waiting).toMatchObject({ commandId: 'fake.write', status: 'PROPOSED', checkpoint: { files: expect.any(Number), bytes: expect.any(Number) } });
        expect(waiting.checkpoint!.atMost).toBe(checkpointAtMost(waiting.checkpoint!.bytes));
        await yes(at, runId);
        await hostWorks(d);
        await yes(at, runId); // the build
        expect(await hostWorks(d)).toEqual(['DONE']);
        const after = await pictureOf(at.root);
        expect(Object.keys(after).filter((f) => !(f in before))).toEqual(['inkquisitor-trial.txt']);
        const [taken, ...none] = (await view(at, runId)).checkpoints;
        expect([taken, none]).toMatchObject([{ kind: 'BATCH', state: 'READY', offered: true, rollback: null, seen: { changed: 1, undeclared: 0, changes: [{ path: 'inkquisitor-trial.txt', did: 'ADDED', declared: true }] } }, []]);

        const shown = await look(at, runId, d);
        expect(shown.rollback).toMatchObject({ state: 'SHOWN', shown: { items: [{ path: 'inkquisitor-trial.txt', does: 'TAKE_AWAY', conflict: false }], conflicts: 0, leftKnown: true, otherUndo: [], again: false } });
        expect(await pictureOf(at.root)).toEqual(after);
        await goBack(at, runId, shown);
        expect(await hostWorks(d)).toEqual(['DONE']);
        expect(await pictureOf(at.root)).toEqual(before);

        const back = await view(at, runId);
        const done = back.checkpoints.find((c) => c.id === shown.id)!;
        expect(done).toMatchObject({ state: 'ROLLED_BACK', rollback: { state: 'DONE', did: { restored: 0, takenAway: { names: ['inkquisitor-trial.txt'], more: 0 }, differs: { names: [] }, editorAsked: true, cutOff: false } } });
        // What was taken away is where the page says it is.
        expect(await readFile(path.join(done.rollback!.did!.quarantine!, 'names.json'), 'utf8')).toBe('{"0":{"path":"inkquisitor-trial.txt"}}');
        expect(await trail('PROJECT_ROLLED_BACK', shown.id)).toEqual([{ bookId: at.bookId, runId, kind: 'BATCH', restored: 0, takenAway: 1, receipts: 0, cutOff: false }]);

        const undo = back.checkpoints.find((c) => c.kind === 'UNDO')!;
        expect(undo).toMatchObject({ state: 'READY', offered: true });
        await goBack(at, runId, await look(at, runId, d, undo.id));
        expect(await hostWorks(d)).toEqual(['DONE']);
        expect(await pictureOf(at.root)).toEqual(after);
    });

    it('what the plan did not name is named first, stops the run, and is taken back with the rest; its receipts say so', async () => {
        const at = await linked();
        const d = deps({
            planner: oneByOne(write(1), write(2)),
            apply: async (real) => {
                const said = await real();
                await writeFile(path.join(at.root, 'Assets/moss.png'), 'somebody was here');
                await writeFile(path.join(at.root, 'Assets/new.meta'), 'unasked');
                return said;
            },
        });
        const { runId, before, outcome } = await carriedOut(at, d);
        expect(outcome).toBe('UNDECLARED_WRITE');
        const stopped = await view(at, runId);
        expect(stopped).toMatchObject({ status: 'STOPPED', stopReason: 'UNDECLARED_WRITE', calls: [{ status: 'EXECUTED', verdict: 'MATCHED' }] });
        const { seen, offered } = stopped.checkpoints[0];
        expect([offered, seen!.undeclared, seen!.changes.slice(0, 2)]).toEqual([true, 2, [{ path: 'Assets/moss.png', did: 'CHANGED', declared: false }, { path: 'Assets/new.meta', did: 'ADDED', declared: false }]]);

        const receipt = await runInWorkspaceContext(ctx, async (db) => {
            const { document } = await storeGameDocumentInTx(db, ctx.workspaceId, at.bookId, { kind: 'SPEC', levelElementId: null, formatVersion: 1, body: '{}', baseNumber: null });
            return noteReceiptInTx(db, ctx.workspaceId, { bookId: at.bookId, projectLinkId: at.linkId, toolCallId: stopped.calls[0].id, subject: 'SPEC', documentId: document.id, enginePath: 'Notes/gate.txt', settingsSha256: null, measured: null, verdict: 'MATCHED', stateSha256: 'a'.repeat(64) });
        });
        await goBack(at, runId, await look(at, runId));
        expect(await hostWorks(deps())).toEqual(['DONE']);
        expect(await pictureOf(at.root)).toEqual(before);
        expect((await prisma.engineReceipt.findUniqueOrThrow({ where: { id: receipt.id } })).rolledBackAt).not.toBeNull();
    });

    it('a file changed by hand since is asked about, by name; with no answer nothing is recorded and nothing moves', async () => {
        const at = await linked();
        const { runId, before } = await carriedOut(at);
        await writeFile(path.join(at.root, 'Notes/gate.txt'), 'my own words');
        const mine = await pictureOf(at.root);
        const shown = await look(at, runId);
        expect(shown.rollback!.shown).toMatchObject({ conflicts: 1, leftKnown: true });
        expect(shown.rollback!.shown!.items[0]).toMatchObject({ path: 'Notes/gate.txt', does: 'TAKE_AWAY', conflict: true });
        expect(await refusal(goBack(at, runId, shown))).toEqual({ reason: 'ROLLBACK_CONFLICT', why: 'CHANGED_SINCE', files: ['Notes/gate.txt'], more: 0 });
        expect(sent).toEqual([]);
        // Nor for a list, or a size, that was not what the page showed.
        expect(await refusal(goBack(at, runId, shown, { others: 'PUT_BACK', previewSha256: 'c'.repeat(64) }))).toMatchObject({ reason: 'PLAN_CHANGED' });
        expect(await refusal(goBack(at, runId, shown, { others: 'PUT_BACK', bytes: 1 }))).toMatchObject({ reason: 'PLAN_CHANGED' });

        // Edited again between the page and the yes: it is shown again, and nothing is moved.
        await writeFile(path.join(at.root, 'readme.md'), 'not part of it');
        await rm(path.join(at.root, 'Notes'), { recursive: true });
        await writeFile(path.join(at.root, 'Notes'), 'a file where a folder was');
        await goBack(at, runId, shown, { files: { 'Notes/gate.txt': 'PUT_BACK' } });
        const moved = await pictureOf(at.root);
        expect(await hostWorks(deps())).toEqual(['SHOWN']);
        expect(await pictureOf(at.root)).toEqual(moved);
        expect((await view(at, runId)).checkpoints[0].rollback).toMatchObject({ state: 'SHOWN', shown: { again: true } });

        await rm(path.join(at.root, 'Notes'));
        await mkdir(path.join(at.root, 'Notes'));
        await writeFile(path.join(at.root, 'Notes/gate.txt'), 'my own words');
        await writeFile(path.join(at.root, 'readme.md'), 'mine');
        expect(await pictureOf(at.root)).toEqual(mine);
        // Keep mine: nothing is left to do, and it says so. Put back: what I wrote is in the quarantine, not lost.
        await goBack(at, runId, await look(at, runId), { files: { 'Notes/gate.txt': 'PUT_BACK' } });
        expect(await hostWorks(deps())).toEqual(['DONE']);
        expect(await pictureOf(at.root)).toEqual(before);
        const { quarantine } = (await view(at, runId)).checkpoints.find((c) => c.kind === 'BATCH')!.rollback!.did!;
        const kept = (await readdir(quarantine!, { recursive: true, withFileTypes: true })).filter((f) => f.isFile());
        expect(await Promise.all(kept.map((f) => readFile(path.join(f.parentPath, f.name), 'utf8')))).toContain('my own words');
    });

    it('a file kept as it is stays, while the rest goes back', async () => {
        const at = await linked();
        const both = fakeCommand('fake.write', { files: [{ inkId: INK(3), file: 'gate.txt', text: 'gate' }, { inkId: INK(4), file: 'tower.txt', text: 'tower' }] });
        const { runId, before } = await carriedOut(at, deps({ planner: oneByOne(both) }));
        await writeFile(path.join(at.root, 'tower.txt'), 'better');
        await goBack(at, runId, await look(at, runId), { others: 'KEEP_MINE' });
        expect(await hostWorks(deps())).toEqual(['DONE']);
        expect(await pictureOf(at.root)).toEqual({ ...before, 'tower.txt': expect.stringMatching(/better$/) });
        expect((await view(at, runId)).checkpoints.find((c) => c.kind === 'BATCH')!.rollback!.did).toMatchObject({ keptMine: { names: ['tower.txt'] }, takenAway: { names: ['gate.txt'] } });
    });
});

describe('no copy, no change', () => {
    it('too little room: refused before the author is asked, with both numbers, and the project is untouched', async () => {
        const at = await linked();
        const d = deps({ checkpoints: store({ freeBytes: async () => 5_000 }) });
        const { id } = await startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId });
        expect((await hostWorks(d)).at(-1)).toBe('CHECKPOINT_NO_SPACE');
        const run = await view(at, id);
        expect(run).toMatchObject({ status: 'STOPPED', stopReason: 'CHECKPOINT_FAILED', checkpoints: [], calls: [{ status: 'REFUSED', errorCode: 'CHECKPOINT_NO_SPACE', result: { checkpoint: { space: { freeBytes: 5_000, neededBytes: expect.any(Number), disk: 'STORE' } } } }] });
        expect(existsSync(path.join(at.root, 'Notes'))).toBe(false);
        // The room went between the yes and the copy.
        let free = PLENTY;
        const later = deps({ checkpoints: store({ freeBytes: async () => free }) });
        const again = await asked(at, later);
        await yes(at, again.runId);
        free = 5_000;
        expect(await hostWorks(later)).toEqual(['CHECKPOINT_NO_SPACE']);
        expect(await pictureOf(at.root)).toEqual(again.before);
        expect((await view(at, again.runId)).checkpoints).toMatchObject([{ state: 'INCOMPLETE', why: 'NO_SPACE', offered: false }]);
        expect(await refusal(rollBackRun(ctx, at.bookId, again.runId, { do: 'LOOK' }))).toEqual({ reason: 'NOTHING_TO_ROLL_BACK' });
    });

    it('a file of the plan saved after it was copied: nothing is sent, and the author’s file stands', async () => {
        const at = await linked();
        await mkdir(path.join(at.root, 'Notes'));
        const first = await carriedOut(at); // the file is ours now
        expect(first.outcome).toBe('DONE');
        const base = deps({ planner: oneByOne(write(2)) });
        const d: ToolHostDeps = {
            ...base,
            capabilities: {
                ...base.capabilities,
                mint: (c) => {
                    writeFileSync(path.join(at.root, 'Notes/gate.txt'), 'saved just now');
                    return base.capabilities.mint(c);
                },
            },
        };
        const { runId, outcome } = await carriedOut(at, d);
        expect(outcome).toBe('STATE_CHANGED');
        expect(await readFile(path.join(at.root, 'Notes/gate.txt'), 'utf8')).toBe('saved just now');
        expect(await view(at, runId)).toMatchObject({ stopReason: 'STATE_CHANGED', calls: [{ status: 'FAILED', errorCode: 'STATE_CHANGED' }] });
        // Going back from here would only undo what the author saved, and would not even ask: it is not offered, nor done.
        const [copy] = (await view(at, runId)).checkpoints;
        expect(copy).toMatchObject({ state: 'READY', offered: false, seen: { changed: 1, sent: false } });
        for (const checkpointId of [undefined, copy.id]) expect(await refusal(rollBackRun(ctx, at.bookId, runId, { do: 'LOOK', ...(checkpointId ? { checkpointId } : {}) }))).toMatchObject({ reason: 'NOTHING_TO_ROLL_BACK' });
    });

    it('a step called off after its copy was made was never sent either, so what the author saved meanwhile is not offered for undoing', async () => {
        const at = await linked();
        const { runId } = await asked(at, deps());
        await yes(at, runId);
        const real = store();
        const checkpoints: NonNullable<ToolHostDeps['checkpoints']> = {
            ...real,
            take: async (request, signal) => {
                const taken = await real.take(request, signal);
                await writeFile(path.join(at.root, 'readme.md'), 'saved just now');
                await stopAgentRun(ctx, at.bookId, runId);
                return taken;
            },
        };
        await hostWorks(deps({ checkpoints }));
        const after = await view(at, runId);
        expect(after).toMatchObject({ status: 'STOPPED', checkpoints: [{ offered: false, seen: { sent: false } }] });
        expect(after.calls[0].status).not.toBe('EXECUTED');
        expect(existsSync(path.join(at.root, 'Notes/gate.txt'))).toBe(false);
        expect(await readFile(path.join(at.root, 'readme.md'), 'utf8')).toBe('saved just now');
    });

    it('unsaved work in the open editor stops the copy, and the way back', async () => {
        const at = await linked();
        let script: (t: FakeTool) => void = () => undefined;
        const offer: ToolHostDeps['offer'] = (o) => {
            const tool = offerFakeTool({ allowFake: true, ...o })!;
            const { read } = tool.adapter;
            // Only the question before a copy or a rollback reads one thing.
            tool.adapter.read = (s, q, c) => {
                if (q.limit === 1) script(tool);
                return read.call(tool.adapter, s, q, c);
            };
            return { adapter: tool.adapter, fake: true, ours: true };
        };
        const d = deps({ offer });
        const { runId } = await carriedOut(at, d);
        const shown = await look(at, runId, d);
        const now = await pictureOf(at.root);
        script = (t) => t.program.script('UNSAVED_WORK');
        await goBack(at, runId, shown);
        expect(await hostWorks(d)).toEqual(['EDITOR']);
        expect(await pictureOf(at.root)).toEqual(now);
        expect((await view(at, runId)).checkpoints.find((c) => c.id === shown.id)!.rollback).toMatchObject({ state: 'REFUSED', refused: { code: 'UNSAVED_WORK', why: 'EDITOR' } });
        const again = await carriedOut(at, { ...d, planner: oneByOne(write(3)) });
        expect(again.outcome).toBe('CHECKPOINT_REQUIRED');
        expect((await view(at, again.runId)).calls[0]).toMatchObject({ status: 'REFUSED', result: { checkpoint: { code: 'UNSAVED_WORK' } } });
        expect(await pictureOf(at.root)).toMatchObject({ 'Notes/gate.txt': now['Notes/gate.txt'] });
    });
});

describe('one thing at a time', () => {
    it('no rollback beside a run, no run beside a rollback, and one rollback a project', async () => {
        const at = await linked();
        const { runId } = await carriedOut(at);
        const shown = await look(at, runId);
        const { id } = await startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId });
        for (const body of [goBack(at, runId, shown), rollBackRun(ctx, at.bookId, runId, { do: 'LOOK' })]) expect(await refusal(body)).toMatchObject({ reason: 'RUN_IN_PROGRESS', runId: id });
        await hostWorks(deps({ planner: async () => null }));
        const both = await Promise.all([refusal(goBack(at, runId, shown)), refusal(goBack(at, runId, shown))]);
        expect(both.filter((r) => r.passed)).toHaveLength(1);
        expect(both.find((r) => !r.passed)).toMatchObject({ reason: 'ROLLBACK_PENDING' });
        const pending = { reason: 'ROLLBACK_PENDING', runId, checkpointId: shown.id };
        expect(await refusal(startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId }))).toEqual(pending);
        expect(await refusal(unlinkGameProject(ctx, at.bookId, at.linkId))).toEqual(pending);
        expect(await refusal(setCheckpointFolder(ctx, at.bookId, at.linkId, { folder: null }))).toEqual(pending);
        expect(await refusal(setProjectFolder(ctx, at.bookId, at.linkId, { filesAllowed: true, bibleAllowed: false }))).toEqual(pending);
        expect((await listGameProjects(ctx, at.bookId)).projects[0].rollback).toEqual({ runId, checkpointId: shown.id, state: 'APPROVED' });

        // A yes nobody used in time is over, for a reader of the page and for the host.
        const age = () => prisma.projectCheckpoint.update({ where: { id: shown.id }, data: { rollbackAt: new Date(Date.now() - APPROVAL_LIFETIME_MS - 1_000) } });
        await age();
        expect((await view(at, runId)).checkpoints.find((c) => c.id === shown.id)!.rollback).toMatchObject({ state: 'REFUSED', refused: { code: 'APPROVAL_EXPIRED' } });
        expect(await hostWorks(deps())).toEqual(['NOT_OPEN']);
        await goBack(at, runId, await look(at, runId));
        await age();
        const now = await pictureOf(at.root);
        expect(await hostWorks(deps())).toEqual(['APPROVAL_EXPIRED']);
        expect(await pictureOf(at.root)).toEqual(now);
        // And one the host could not be told of says that.
        const once = await look(at, runId);
        queueDown = true;
        await expect(goBack(at, runId, once)).rejects.toThrow('the queue is down');
        expect((await view(at, runId)).checkpoints.find((c) => c.id === shown.id)!.rollback).toMatchObject({ state: 'REFUSED', refused: { code: 'HOST_STOPPED' } });
    });

    it('a member who may not run anything any more is not acted for', async () => {
        const at = await linked();
        const { runId } = await carriedOut(at);
        await goBack(at, runId, await look(at, runId));
        const now = await pictureOf(at.root);
        const other = await prisma.user.create({ data: { email: `${runId}@example.test` } });
        await prisma.workspaceMembership.create({ data: { workspaceId: ctx.workspaceId, userId: other.id, role: 'OWNER' } });
        await prisma.workspaceMembership.updateMany({ where: { workspaceId: ctx.workspaceId, userId: ctx.userId }, data: { role: 'READER' } });
        try {
            expect(await hostWorks(deps())).toEqual(['NOT_PERMITTED']);
        } finally {
            await prisma.workspaceMembership.updateMany({ where: { workspaceId: ctx.workspaceId, userId: ctx.userId }, data: { role: 'OWNER' } });
        }
        expect(await pictureOf(at.root)).toEqual(now);
    });
});

describe('a host that was cut off', () => {
    /** The rows and the disk as a host leaves them that dies in the middle of a rollback, at this point of it. */
    async function diesAt(at: At, runId: string, point: string | null): Promise<string> {
        const shown = await look(at, runId);
        await goBack(at, runId, shown);
        sent.length = 0;
        const undoId = `undo${runId}`;
        const errand = await takeRollback({ workspaceId: ctx.workspaceId, checkpointId: shown.id }, undoId);
        if (!errand.ok) throw new Error(errand.why);
        if (point === null) return shown.id;
        const place = placeOf(ctx.workspaceId, errand.link, at.root);
        await noteCheckpointBegun(place, { id: undoId, runId, kind: 'UNDO', vcs: null });
        let dead = false;
        const step = async (name: string) => {
            dead ||= name === point;
            if (dead) throw new Error('killed');
        };
        const project: Project = { storeFolder: checkpointFolder(folders.appData, place), projectKey: at.linkId, projectRoot: at.root, tool: 'BLENDER', disk: { freeBytes: async () => PLENTY, step } };
        await rollBack(project, shown.id, { undoId, confirmedBytes: PLENTY });
        return shown.id;
    }

    it.each([
        ['before anything was copied', null, 'REFUSED'],
        ['once its plan was written, with nothing moved', 'plan written', 'REFUSED'],
        ['with files on the way', 'taken', 'DONE'],
        ['with everything moved, before that was written down', 'undo noted', 'DONE'],
    ])('%s: the next host ends it before it takes a job, and the project is whole', async (_when, point, state) => {
        const at = await linked();
        const { runId, before } = await carriedOut(at);
        const after = await pictureOf(at.root);
        const id = await diesAt(at, runId, point);
        expect((await view(at, runId)).checkpoints.find((c) => c.id === id)!.rollback!.state).toBe('RUNNING');
        expect(await refusal(startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId }))).toMatchObject({ reason: 'ROLLBACK_PENDING' });

        await resumeAll(store());
        const { rollback } = (await view(at, runId)).checkpoints.find((c) => c.id === id)!;
        expect(rollback).toMatchObject({ state, ...(state === 'DONE' ? { did: { cutOff: true } } : { refused: { why: 'CUT_OFF' } }) });
        expect(await pictureOf(at.root)).toEqual(state === 'DONE' ? before : after);
        // No copy is left half made, and the project is free again.
        expect((await view(at, runId)).checkpoints.map((c) => c.state)).not.toContain('WRITING');
        await expect(startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId })).resolves.toMatchObject({ status: 'QUEUED' });
    });

    it('with the project’s disk away, it waits: the project may only be looked at, and that ends it once it is back', async () => {
        const at = await linked();
        const { runId, before } = await carriedOut(at);
        const id = await diesAt(at, runId, 'taken');
        const away = `${at.root} away`;
        const { rename } = jest.requireActual<typeof import('node:fs/promises')>('node:fs/promises');
        await rename(at.root, away);
        await resumeAll(store());
        expect((await view(at, runId)).checkpoints.find((c) => c.id === id)!.rollback!.state).toBe('RUNNING');
        await rename(away, at.root);
        await lookAtProjectFolder(ctx, at.bookId, at.linkId);
        expect(await hostWorks(deps())).toEqual(['LINKED']);
        expect(await pictureOf(at.root)).toEqual(before);
        expect((await view(at, runId)).checkpoints.find((c) => c.id === id)!.rollback).toMatchObject({ state: 'DONE' });
    });

    // A disk that is not connected may leave an empty folder where it was: that is not a store in which nothing happened.
    it.each([['gone', false], ['empty', true]])('with the folder of the copies %s, a project half way is not set free; once they are back it is ended', async (_what, empty) => {
        const { rename } = jest.requireActual<typeof import('node:fs/promises')>('node:fs/promises');
        const at = await linked();
        const disk = await folders.project(`disk of ${made}`);
        await setCheckpointFolder(ctx, at.bookId, at.linkId, { folder: disk });
        const { runId, before } = await carriedOut(at);
        const id = await diesAt(at, runId, 'taken');
        const halfWay = await pictureOf(at.root);
        await rename(disk, `${disk} away`);
        if (empty) await mkdir(disk);

        for (const again of [1, 2]) {
            await resumeAll(store());
            const { checkpoints } = await view(at, runId);
            expect([again, checkpoints.find((c) => c.id === id)!.rollback]).toMatchObject([again, { state: 'UNFINISHED', refused: { why: 'STORE_MISSING' } }]);
            expect(checkpoints.find((c) => c.kind === 'UNDO')!.state).not.toBe('INCOMPLETE');
        }
        expect(await refusal(startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId }))).toMatchObject({ reason: 'ROLLBACK_PENDING' });
        await lookAtProjectFolder(ctx, at.bookId, at.linkId);
        expect(await hostWorks(deps())).toEqual(['ROLLBACK_PENDING']);
        expect(await pictureOf(at.root)).toEqual(halfWay);

        if (empty) await rm(disk, { recursive: true });
        await rename(`${disk} away`, disk);
        await lookAtProjectFolder(ctx, at.bookId, at.linkId);
        expect(await hostWorks(deps())).toEqual(['LINKED']);
        expect(await pictureOf(at.root)).toEqual(before);
        const { checkpoints } = await view(at, runId);
        expect(checkpoints.find((c) => c.id === id)!.rollback).toMatchObject({ state: 'DONE', did: { cutOff: true } });
        // And that can be taken back too.
        expect(checkpoints.find((c) => c.kind === 'UNDO')).toMatchObject({ state: 'READY', offered: true });
    });

    it('with its copies lost for good, the project is not closed for ever: under another name it can be let go, and linked again', async () => {
        const { rename } = jest.requireActual<typeof import('node:fs/promises')>('node:fs/promises');
        const at = await linked();
        const { runId } = await carriedOut(at);
        await diesAt(at, runId, 'taken');
        await rm(path.join(folders.appData, 'projects', at.bookId, 'checkpoints'), { recursive: true });
        await resumeAll(store());
        expect(await refusal(unlinkGameProject(ctx, at.bookId, at.linkId))).toMatchObject({ reason: 'ROLLBACK_PENDING' });
        const renamed = `${at.root} renamed`;
        await rename(at.root, renamed);
        await lookAtProjectFolder(ctx, at.bookId, at.linkId);
        expect(await hostWorks(deps())).toEqual(['MISSING']);
        await unlinkGameProject(ctx, at.bookId, at.linkId);
        const { project } = await linkGameProject(ctx, at.bookId, { tool: 'BLENDER', rootPath: renamed });
        expect((await carriedOut({ ...at, linkId: project.id, root: renamed }, deps({ planner: oneByOne(write(4)) }))).outcome).toBe('DONE');
    });

    /** Half put back, its folder away, let go. Then the folder is there again, under this name, and linked. */
    async function letGoMidway(name: (root: string) => string) {
        const { rename } = jest.requireActual<typeof import('node:fs/promises')>('node:fs/promises');
        const at = await linked();
        const { runId, before } = await carriedOut(at);
        await diesAt(at, runId, 'taken');
        await rename(at.root, `${at.root} away`);
        await lookAtProjectFolder(ctx, at.bookId, at.linkId);
        expect(await hostWorks(deps())).toEqual(['MISSING']);
        await unlinkGameProject(ctx, at.bookId, at.linkId);
        const root = name(at.root);
        await rename(`${at.root} away`, root);
        expect(await pictureOf(root)).not.toEqual(before);
        const { project } = await linkGameProject(ctx, at.bookId, { tool: 'BLENDER', rootPath: root });
        const again: At = { ...at, linkId: project.id, root };
        const rollback = async () => (await prisma.projectCheckpoint.findFirstOrThrow({ where: { projectLinkId: at.linkId, kind: 'BATCH' } })).rollbackState;
        expect(await rollback()).toBe('RUNNING');
        return { again, before, rollback };
    }
    const names: Array<[string, (root: string) => string]> = [['under its old name', (root) => root], ['under another name', (root) => `${root} two`]];

    it.each(names)('let go in the middle of a rollback, and linked again %s: the next host ends the rollback before it takes a job', async (_as, name) => {
        const { again, before, rollback } = await letGoMidway(name);
        await resumeAll(store());
        expect([await rollback(), await pictureOf(again.root)]).toEqual(['DONE', before]);
        // The author starts on a whole project, and what they do then is not taken back by anything older.
        expect((await carriedOut(again, deps({ planner: oneByOne(write(7)) }))).outcome).toBe('DONE');
        const theirs = await pictureOf(again.root);
        await resumeAll(store());
        expect(await pictureOf(again.root)).toEqual(theirs);
    });

    it.each(names)('and with a host that is still running, the first look at it does (%s)', async (_as, name) => {
        const { again, before, rollback } = await letGoMidway(name);
        expect(await hostWorks(deps())).toEqual(['LINKED']);
        // Our own note of the folder may name the new link by then.
        const theirs = (all: Record<string, string>) => Object.fromEntries(Object.entries(all).filter(([file]) => file !== '.inkquisitor/project.json'));
        expect([await rollback(), theirs(await pictureOf(again.root))]).toEqual(['DONE', theirs(before)]);
    });

    it('a folder that was let go in the middle of a rollback, and is not linked, is left alone', async () => {
        const { rename } = jest.requireActual<typeof import('node:fs/promises')>('node:fs/promises');
        const at = await linked();
        await diesAt(at, (await carriedOut(at)).runId, 'taken');
        const halfWay = await pictureOf(at.root);
        await rename(at.root, `${at.root} away`);
        await lookAtProjectFolder(ctx, at.bookId, at.linkId);
        await hostWorks(deps());
        await unlinkGameProject(ctx, at.bookId, at.linkId);
        await rename(`${at.root} away`, at.root);
        await resumeAll(store());
        expect(await pictureOf(at.root)).toEqual(halfWay);
    });
});

describe('a project in Git', () => {
    let t: GitTop;
    beforeAll(() => {
        t = gitTop();
    });
    afterAll(() => t.remove());
    const gitDeps = () => ({ appData: folders.appData, disk: { freeBytes: async () => PLENTY }, git: { environment: t.environment } });
    /** `also`: what somebody else does while the step is made. */
    const inGit = (also: () => Promise<void> = async () => undefined): ToolHostDeps =>
        deps({
            checkpoints: projectCheckpoints(gitDeps()),
            apply: async (real) => {
                const done = await real();
                await also();
                return done;
            },
        });
    const marks = (root: string): string[] => t.git(root, 'for-each-ref', '--format=%(refname:lstrip=2)', 'refs/inkquisitor').split('\n').filter(Boolean);
    /** A linked project, everything committed, and the author's answer. */
    async function committed(trusted = true): Promise<At> {
        const at = await linked();
        await rm(path.join(at.root, '.git'), { recursive: true });
        expect(await hostWorks(inGit())).toEqual(['LINKED']);
        t.git(at.root, 'init', '-q');
        t.git(at.root, 'add', '-A');
        t.git(at.root, 'commit', '-q', '-m', 'mine');
        if (trusted) await setProjectFolder(ctx, at.bookId, at.linkId, { filesAllowed: false, bibleAllowed: false, filesTrusted: true });
        expect(await hostWorks(inGit())).toEqual(trusted ? ['LINKED'] : []);
        return at;
    }
    const row = (id: string) => prisma.projectCheckpoint.findUniqueOrThrow({ where: { id } });

    it('what the last commit holds stays there under a mark, and comes back all the same; with a no all of it is copied', async () => {
        const at = await committed();
        const { runId, before } = await carriedOut(at, inGit(() => writeFile(path.join(at.root, 'Assets/tower.blend'), 'not in the plan')));
        const [copy] = (await view(at, runId)).checkpoints;
        expect(copy).toMatchObject({ inGit: true, seen: { undeclared: 1, changes: expect.arrayContaining([expect.objectContaining({ path: 'Assets/tower.blend' })]) } });
        expect(copy.seen!.lost).toBeUndefined();
        const { vcsKind, vcsBase } = await row(copy.id);
        expect([vcsKind, vcsBase, marks(at.root)]).toEqual(['GIT', t.git(at.root, 'rev-parse', 'HEAD').trim(), [`pin/${copy.id}`]]);
        const shown = await look(at, runId, inGit());
        expect(shown.rollback!.shown!.lost).toBeUndefined();
        await goBack(at, runId, shown);
        expect(await hostWorks(inGit())).toEqual(['DONE']);
        expect((await view(at, runId)).checkpoints.find((c) => c.id === copy.id)!.rollback!.did!.lost).toBeUndefined();
        expect(t.git(at.root, 'status', '--porcelain')).toBe('');

        const other = await committed(false);
        const plain = (await view(other, (await carriedOut(other, inGit())).runId)).checkpoints[0];
        expect([plain.inGit, await row(plain.id), marks(other.root)]).toMatchObject([false, { vcsKind: 'GIT', vcsBase: null }, []]);
        expect(plain.files).toBeGreaterThan(copy.files);
        expect(Object.keys(before)).toContain('Assets/tower.blend');
    });

    it('its `.git` moved away in the middle: what cannot come back is named three times, the rest goes back, and all of it once it is there again', async () => {
        const { rename } = jest.requireActual<typeof import('node:fs/promises')>('node:fs/promises');
        const at = await committed();
        const { runId, before } = await carriedOut(at, inGit(async () => {
            await writeFile(path.join(at.root, 'Assets/tower.blend'), 'not in the plan');
            await rename(path.join(at.root, '.git'), `${at.root} git`);
        }));
        expect((await view(at, runId)).checkpoints[0].seen).toMatchObject({ lost: { names: ['Assets/tower.blend'], more: 0 } });
        const shown = await look(at, runId, inGit());
        expect(shown.rollback!.shown).toMatchObject({ lost: { names: ['.git', 'Assets/tower.blend'], more: 0 }, blocked: { names: [], more: 0 } });
        await goBack(at, runId, shown);
        expect(await hostWorks(inGit())).toEqual(['DONE']);
        const after = (await view(at, runId)).checkpoints.find((c) => c.id === shown.id)!;
        expect(after.rollback!.did).toMatchObject({ lost: { names: ['.git', 'Assets/tower.blend'], more: 0 }, keptMine: { names: [], more: 0 } });
        expect(existsSync(path.join(at.root, 'Notes/gate.txt'))).toBe(false);
        expect(await readFile(path.join(at.root, 'Assets/tower.blend'), 'utf8')).toBe('not in the plan');

        await rename(`${at.root} git`, path.join(at.root, '.git'));
        await goBack(at, runId, await look(at, runId, inGit(), shown.id));
        expect(await hostWorks(inGit())).toEqual(['DONE']);
        expect(before['Assets/tower.blend']).toBe((await pictureOf(at.root))['Assets/tower.blend']);
    });

    it('the mark goes with a no, once what it held was brought in; and the way back is still there', async () => {
        const at = await committed();
        const { runId } = await carriedOut(at, inGit());
        const id = (await view(at, runId)).checkpoints[0].id;
        expect(marks(at.root)).toEqual([`pin/${id}`]);
        await setProjectFolder(ctx, at.bookId, at.linkId, { filesAllowed: false, bibleAllowed: false, filesTrusted: false });
        expect(await hostWorks(inGit())).toEqual(['LINKED']);
        expect(marks(at.root)).toEqual([]);
        await goBack(at, runId, await look(at, runId, inGit()));
        expect(await hostWorks(inGit())).toEqual(['DONE']);
        expect(t.git(at.root, 'status', '--porcelain')).toBe('');
        expect(marks(at.root)).toEqual([]);
    });

    it('a mark whose folder was let go, or whose game was purged, is taken away by the host; one that is still needed is not', async () => {
        const [stays, letGo, purged] = [await committed(), await committed(), await committed()];
        for (const at of [stays, letGo, purged]) {
            await carriedOut(at, inGit());
            expect(marks(at.root)).toHaveLength(1);
        }
        await unlinkGameProject(ctx, letGo.bookId, letGo.linkId);
        await prisma.book.update({ where: { id: purged.bookId }, data: { deletedAt: new Date(Date.now() - 40 * 24 * 60 * 60_000) } });
        expect(await purgeDeletedBooks({ workspaceIds: [ctx.workspaceId], cursorName: `purge-${purged.bookId}`, appData: folders.appData })).toMatchObject({ purged: 1 });
        // The purge runs where no Git is ever started, so it is the host's next idle turn that does it.
        expect(marks(purged.root)).toHaveLength(1);
        await idlePruner(gitDeps())();
        expect([stays, letGo, purged].map((at) => marks(at.root).length)).toEqual([1, 0, 0]);
        expect((await clearMarks(gitDeps())).taken).toBe(0);
    });

    it('a yes given before its words named the mark is asked for again', async () => {
        const [yes, no] = [await committed(), await committed(false)];
        await prisma.$executeRawUnsafe(await readFile('prisma/migrations/20261230180000_trust_covers_the_mark/migration.sql', 'utf8'));
        const links = await Promise.all([yes, no].map(async (at) => (await listGameProjects(ctx, at.bookId)).projects[0]));
        // The question is on the page, unanswered, and nothing Git said under the old yes is.
        expect(links[0]).toMatchObject({ filesTrusted: false, state: 'LINKED', versionControl: { kind: 'GIT', git: { state: 'NOT_TRUSTED' } } });
        expect(links[1]).toMatchObject({ filesTrusted: false, state: 'LINKED' });
        const copy = (await view(yes, (await carriedOut(yes, inGit())).runId)).checkpoints[0];
        expect([copy.inGit, marks(yes.root)]).toEqual([false, []]);
    });
});

describe('how long, and where', () => {
    it('old copies go while the host is idle; one that is gone offers no way back, and names no file', async () => {
        const at = await linked();
        const runs: string[] = [];
        for (let n = 1; n <= 6; n++) runs.push((await carriedOut(at, deps({ planner: oneByOne(write(n)) }))).runId);
        await look(at, runs[0]);
        const ids = await Promise.all(runs.map(async (r) => (await view(at, r)).checkpoints[0].id));
        const inFifteenDays = { freeBytes: async () => PLENTY, now: () => new Date(Date.now() + 15 * 24 * 60 * 60_000) };
        expect(await pruneAll({ appData: folders.appData, disk: { freeBytes: async () => PLENTY } })).toBe(0);
        await pruneAll({ appData: folders.appData, disk: inFifteenDays });
        // The newest five stay, however old.
        expect(await Promise.all(runs.map(async (r) => (await view(at, r)).checkpoints[0].state))).toEqual(['PRUNED', 'READY', 'READY', 'READY', 'READY', 'READY']);
        expect((await view(at, runs[0])).checkpoints[0]).toMatchObject({ offered: false, seen: null, rollback: null, files: 0, bytes: 0 });
        expect(await prisma.projectCheckpoint.findUniqueOrThrow({ where: { id: ids[0] } })).toMatchObject({ manifest: null, rollback: null, rollbackState: null });
        for (const checkpointId of [undefined, ids[0]]) expect(await refusal(rollBackRun(ctx, at.bookId, runs[0], { do: 'LOOK', ...(checkpointId ? { checkpointId } : {}) }))).toMatchObject({ reason: 'NOTHING_TO_ROLL_BACK' });
        expect(await trail('PROJECT_CHECKPOINTS_PRUNED', at.linkId)).toEqual([{ bookId: at.bookId, count: 1 }]);
    });

    it('is asked at most once an hour, and a failure is no harm', async () => {
        let now = 0;
        const prune = idlePruner({ appData: 'not a full path' }, () => now);
        await prune();
        const queries = jest.spyOn(prisma, '$transaction');
        now = 59 * 60_000;
        await prune();
        expect(queries).not.toHaveBeenCalled();
        queries.mockRestore();
    });

    it('in a folder the author chose: ours in it, and nothing else there; an older copy is still found where it was put', async () => {
        const at = await linked();
        const old = await carriedOut(at);
        const disk = await folders.project(`disk ${made}`);
        await writeFile(path.join(disk, 'theirs.txt'), 'theirs');
        for (const [folder, problem] of [['relative', 'NOT_ABSOLUTE'], [at.root, 'IN_A_PROJECT'], [path.join(at.root, 'Assets'), 'IN_A_PROJECT']]) expect(await refusal(setCheckpointFolder(ctx, at.bookId, at.linkId, { folder }))).toEqual({ reason: 'PATH_INVALID', problem });
        await setCheckpointFolder(ctx, at.bookId, at.linkId, { folder: `${disk}/` });
        expect((await listGameProjects(ctx, at.bookId)).projects[0].checkpointRoot).toBe(disk);
        // Nobody links the folder of copies as a project.
        expect(await refusal(linkGameProject(ctx, at.bookId, { tool: 'BLENDER', rootPath: path.join(disk, CHOSEN_CHECKPOINTS) }))).toMatchObject({ reason: 'FOLDER_LINKED_ELSEWHERE' });
        const next = await carriedOut(at, deps({ planner: oneByOne(write(2)) }));
        const [copy] = (await view(at, next.runId)).checkpoints;
        expect(await readdir(path.join(disk, CHOSEN_CHECKPOINTS, at.linkId))).toEqual([copy.id]);

        await goBack(at, next.runId, await look(at, next.runId));
        await hostWorks(deps());
        expect(await pictureOf(at.root)).toEqual(next.before);
        await goBack(at, old.runId, await look(at, old.runId));
        expect(await hostWorks(deps())).toEqual(['DONE']);
        expect(await pictureOf(at.root)).toEqual(old.before);

        // With that disk away nothing is changed, and nothing is made in its place.
        const { rename } = jest.requireActual<typeof import('node:fs/promises')>('node:fs/promises');
        await rename(disk, `${disk} away`);
        const { id } = await startAgentRun(ctx, at.bookId, { projectLinkId: at.linkId });
        expect((await hostWorks(deps())).at(-1)).toBe('CHECKPOINT_REQUIRED');
        expect((await view(at, id)).calls[0]).toMatchObject({ result: { checkpoint: { why: 'STORE_MISSING' } } });
        expect(existsSync(disk)).toBe(false);
        await rename(`${disk} away`, disk);

        // The purge of the game clears both places, and leaves theirs.
        const inAppData = path.join(folders.appData, 'projects', at.bookId);
        expect(existsSync(inAppData)).toBe(true);
        await prisma.book.update({ where: { id: at.bookId }, data: { deletedAt: new Date(Date.now() - 40 * 24 * 60 * 60_000) } });
        expect(await purgeDeletedBooks({ workspaceIds: [ctx.workspaceId], cursorName: `purge-${at.bookId}`, appData: folders.appData })).toMatchObject({ purged: 1, failed: 0 });
        expect([existsSync(inAppData), await readdir(disk)]).toEqual([false, ['theirs.txt']]);
    });
});
