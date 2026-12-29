/** A whole batch on the fake tool, and back (Phase 13.3): what 13.2's call and its rollback will do, in their order. */
import path from 'node:path';
import type { State } from '@/lib/tools/contract';
import { openEditorOf, rollBack } from '@/lib/tools/checkpoint/rollback';
import { declaredStillHeld, finishBatch, takeCheckpoint, type Project } from '@/lib/tools/checkpoint/store';
import { aCall, allowed, connected, dryRunOf, planned } from '../../../helpers/adapter-contract';
import { pictureOf, PLENTY, valueOf } from '../../../helpers/checkpoints';
import { makeFakeSubject, type FakeSubject } from '../../../helpers/fake-tool';

let s: FakeSubject;
afterEach(() => s.dispose());

const stateOf = async (session: Awaited<ReturnType<typeof connected>>): Promise<State> => {
    const read = await s.adapter.read(session, { limit: 100 }, aCall());
    if (!read.ok) throw new Error(read.error.code);
    return read.value;
};
const withoutPlans = (p: Record<string, string>) => Object.fromEntries(Object.entries(p).filter(([at]) => !at.startsWith('.inkquisitor')));

it.each(['SCENE', 'FILES'] as const)('%s: a batch is run and taken back, and the tool then shows what it showed before', async (kind) => {
    s = await makeFakeSubject({ kind });
    const project: Project = { storeFolder: path.join(path.dirname(s.projectRoot), 'checkpoints'), projectKey: 'link-one', projectRoot: s.projectRoot, tool: 'BLENDER', disk: { freeBytes: async () => PLENTY } };
    const session = await connected(s);
    const editor = openEditorOf(s.adapter, session, aCall);
    const run = async (n: number) => {
        const c = await planned(s, s.writing(n));
        const dry = await dryRunOf(s, session, c);
        const { id } = valueOf(await takeCheckpoint(project, { writes: dry.writes, confirmedBytes: PLENTY, editor }));
        expect(valueOf(await declaredStillHeld(project, id))).toEqual({ moved: [] });
        const o = aCall();
        expect(await s.adapter.apply(session, c, allowed(s, session, c, dry, o, { checkpointId: id }), o)).toMatchObject({ outcome: 'EXECUTED' });
        expect(valueOf(await finishBatch(project, id))).toMatchObject({ stop: null });
        return id;
    };
    await run(1);
    const [before, stateBefore] = [withoutPlans(await pictureOf(s.projectRoot)), await stateOf(session)];
    const id = await run(2);
    const stateAfter = await stateOf(session);
    expect(stateAfter.stateSha256).not.toBe(stateBefore.stateSha256);

    const done = valueOf(await rollBack(project, id, { confirmedBytes: PLENTY, editor }));
    expect(done).toMatchObject({ differs: [], reload: null, leftovers: false });
    expect(withoutPlans(await pictureOf(s.projectRoot))).toEqual(before);
    expect(await stateOf(session)).toEqual(stateBefore);
    valueOf(await rollBack(project, done.undoId, { confirmedBytes: PLENTY, editor }));
    expect(await stateOf(session)).toEqual(stateAfter);
});

it('a tool with unsaved work stops the checkpoint, and one that has lost its connection stops both', async () => {
    s = await makeFakeSubject();
    const project: Project = { storeFolder: path.join(path.dirname(s.projectRoot), 'checkpoints'), projectKey: 'link-one', projectRoot: s.projectRoot, tool: 'BLENDER', disk: { freeBytes: async () => PLENTY } };
    const session = await connected(s);
    const editor = openEditorOf(s.adapter, session, aCall);
    s.fail('UNSAVED_WORK');
    expect(await takeCheckpoint(project, { writes: [], confirmedBytes: PLENTY, editor })).toMatchObject({ ok: false, error: { code: 'UNSAVED_WORK' } });
    await session.close();
    expect(await takeCheckpoint(project, { writes: [], confirmedBytes: PLENTY, editor })).toMatchObject({ ok: false, error: { code: 'NOT_CONNECTED', why: 'EDITOR' } });
});
