/** The fake tool keeps the whole contract (Phase 13.1), and the suite that says so fails on an adapter that does not. */
import { lstat, mkdir, readFile, rename, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { scanInjection } from '@/lib/ai/guard';
import type { ApplyOutcome, EditorAdapter } from '@/lib/tools/contract';
import { FAKE_FAULTS, FAKE_SCENE_FILE, fakeCommand, offerFakeTool, PLANTED_TEXT } from '@/lib/tools/fake';
import { aCall, allowed, APPLY_UNDER_FAULT, carriedOut, connected, CONTRACT_CHECKS, describeAdapterContract, dryRunOf, planned, READ_UNDER_FAULT } from '../../helpers/adapter-contract';
import { INK, makeFakeSubject, type FakeSubject } from '../../helpers/fake-tool';

describeAdapterContract('the fake tool, on its scene', { writes: true, make: () => makeFakeSubject() });
describeAdapterContract('the fake tool, on files', { writes: true, make: () => makeFakeSubject({ kind: 'FILES' }) });

let subject: FakeSubject;
beforeEach(async () => {
    subject = await makeFakeSubject();
});
afterEach(() => subject.dispose());

it('nobody gets it who does not say allowFake: true', () => {
    const o = { projectRoot: '/x', jobsRoot: '/y', verifyMac: () => true };
    expect(offerFakeTool({ ...o, allowFake: false })).toBeNull();
    expect(offerFakeTool({ ...o, allowFake: 'true' as unknown as boolean })).toBeNull();
    expect(offerFakeTool({ ...o } as unknown as Parameters<typeof offerFakeTool>[0])).toBeNull();
});

it('the suite names an outcome for every fault', () => {
    expect(Object.keys(APPLY_UNDER_FAULT).sort()).toEqual([...FAKE_FAULTS].sort());
    expect(Object.keys(READ_UNDER_FAULT).sort()).toEqual([...FAKE_FAULTS].sort());
});

describe('the suite fails on an adapter that breaks a rule', () => {
    const over = (a: EditorAdapter, change: Partial<EditorAdapter>): EditorAdapter => new Proxy(a, { get: (t, k) => (k in change ? change[k as keyof EditorAdapter] : typeof t[k as keyof EditorAdapter] === 'function' ? (t[k as keyof EditorAdapter] as (...x: unknown[]) => unknown).bind(t) : t[k as keyof EditorAdapter]) });
    const applyAs = (change: (o: ApplyOutcome) => ApplyOutcome) => (a: EditorAdapter) => over(a, { apply: async (...x) => change(await a.apply(...x)) });

    it.each<[string, (a: EditorAdapter) => EditorAdapter, RegExp]>([
        ['throws', applyAs((o) => { if (o.outcome === 'FAILED') throw new Error(o.error.code); return o; }), /^an apply under BUSY:/],
        ['calls a lost answer a failure', applyAs((o) => (o.outcome === 'UNKNOWN' ? { outcome: 'FAILED', error: { code: 'NOT_CONNECTED', retry: 'SAFE' } } : o)), /^an apply under ANSWER_LOST_AFTER/],
        ['calls a lost answer done', applyAs((o) => (o.outcome === 'UNKNOWN' ? { outcome: 'EXECUTED', value: {} as never } : o)), /^an apply under ANSWER_LOST_BEFORE/],
        ['takes the tool at its word', (a) => over(a, { readBack: async (...x) => { const r = await a.readBack(...x); return r.ok ? { ok: true, value: { ...r.value, verdict: 'MATCHED' } } : r; } }), /^an apply under FALSE_DONE/],
        ['says it saw everything', (a) => over(a, { dryRun: async (...x) => { const r = await a.dryRun(...x); return r.ok ? { ok: true, value: { ...r.value, truncated: false } } : r; } }), /cannot show all it holds/],
        ['connects to any project', (a) => over(a, { connect: (t, o) => a.connect({ ...t, projectRoot: t.projectRoot.endsWith('Project') ? t.projectRoot : path.join(t.projectRoot, 'Project') }, o) }), /connects to the project it was given/],
    ])('%s', async (_, wrap, name) => {
        const checks = CONTRACT_CHECKS.filter((c) => name.test(c.name));
        expect(checks).toHaveLength(1);
        const [as, broken] = [await makeFakeSubject(), await makeFakeSubject({ wrap })];
        await checks[0].run(as);
        await expect(checks[0].run(broken)).rejects.toThrow();
        await Promise.all([as.dispose(), broken.dispose()]);
    });
});

it('replacing a file adds DESTROY to the write, and a new file does not', async () => {
    const session = await connected(subject);
    const write = (text: string) => planned(subject, fakeCommand('fake.write', { files: [{ inkId: INK(3), file: 'Notes/gate.txt', text }] }));
    const first = await carriedOut(subject, session, await write('one'));
    expect(first.dry.effects).toEqual(['WRITE_FILE']);
    expect(first.outcome.outcome).toBe('EXECUTED');
    const second = await write('two');
    expect((await dryRunOf(subject, session, second)).effects).toEqual(['WRITE_FILE', 'DESTROY']);
    // an approval of the milder set does not carry it
    expect((await carriedOut(subject, session, second, { over: { effects: ['WRITE_FILE'] } })).outcome).toMatchObject({ outcome: 'FAILED', error: { code: 'CAPABILITY_REFUSED', detail: 'EFFECTS' } });
});

it('a tool that names fewer effects than the catalogue is not believed', async () => {
    const session = await connected(subject);
    const c = await planned(subject, fakeCommand('fake.remove', { inkIds: [INK(1)] }));
    const { stateSha256 } = await dryRunOf(subject, session, c);
    jest.spyOn(subject.program, 'send').mockResolvedValueOnce(JSON.stringify({ value: { stateSha256, effects: ['WRITE_SCENE'], changes: [], writes: [], truncated: false } }));
    expect(await subject.adapter.dryRun(session, c, aCall())).toMatchObject({ ok: false, error: { code: 'TOOL_ERROR', detail: 'EFFECT_DROPPED' } });
});

it('of the catalogue’s changes it does none, and says so instead of "nothing to change" (14.3)', async () => {
    const session = await connected(subject);
    const c = await planned(subject, { id: 'level.greybox', version: 1, args: { documentId: 'document0001', buildPartly: false, handEdits: [] }, plan: null });
    expect(await subject.adapter.dryRun(session, c, aCall())).toMatchObject({ ok: false, error: { code: 'UNSUPPORTED_COMMAND', detail: 'NOT_THE_STAND_INS' } });
});

it('no command writes among our own notes, which the state leaves out', async () => {
    const session = await connected(subject);
    for (const file of ['.inkquisitor/local/x.txt', '.Inkquisitor/LOCAL/x.txt']) {
        const c = await planned(subject, fakeCommand('fake.write', { files: [{ inkId: INK(3), file, text: 'x' }] }));
        expect(await subject.adapter.dryRun(session, c, aCall())).toMatchObject({ ok: false, error: { code: 'PATH_REFUSED', detail: 'LOCAL' } });
    }
});

it("a file and a box that are not ours are never changed", async () => {
    const session = await connected(subject);
    await mkdir(path.join(subject.projectRoot, 'Notes'));
    await writeFile(path.join(subject.projectRoot, 'Notes/gate.txt'), 'theirs');
    const done = await carriedOut(subject, session, await planned(subject, fakeCommand('fake.write', { files: [{ inkId: INK(3), file: 'Notes/gate.txt', text: 'ours' }] })));
    expect(done.outcome).toMatchObject({ outcome: 'FAILED', error: { code: 'EDITED_BY_HAND' } });
    expect(await readFile(path.join(subject.projectRoot, 'Notes/gate.txt'), 'utf8')).toBe('theirs');
    await carriedOut(subject, session, await planned(subject, subject.writing(1)));
    expect(subject.program.objects().filter((o) => o.inkId === null)).toHaveLength(1);
});

it('a link put in the project after the dry run, leading out of it, is refused before anything is written', async () => {
    const session = await connected(subject);
    await mkdir(path.join(subject.projectRoot, 'Notes'));
    const outside = path.join(path.dirname(subject.projectRoot), 'outside');
    await mkdir(outside);
    const c = await planned(subject, fakeCommand('fake.write', { files: [{ inkId: INK(3), file: 'Notes/gate.txt', text: 'x' }] }));
    const dry = await dryRunOf(subject, session, c);
    await rename(path.join(subject.projectRoot, 'Notes'), path.join(subject.projectRoot, 'Old notes'));
    await symlink(outside, path.join(subject.projectRoot, 'Notes'), 'junction');
    const call = aCall();
    expect(await subject.adapter.apply(session, c, allowed(subject, session, c, dry, call), call)).toMatchObject({ outcome: 'FAILED', error: { code: 'PATH_REFUSED' } });
    await expect(lstat(path.join(outside, 'gate.txt'))).rejects.toThrow();
});

it('a second file that is refused leaves the first one written: PARTIAL, with what was done', async () => {
    const session = await connected(subject);
    const c = await planned(subject, fakeCommand('fake.write', { files: [{ inkId: INK(3), file: 'a.txt', text: 'x' }, { inkId: INK(4), file: 'a.txt/b.txt', text: 'x' }] }));
    const { outcome } = await carriedOut(subject, session, c);
    expect(outcome).toMatchObject({ outcome: 'PARTIAL', error: { code: 'PATH_REFUSED', retry: 'NEVER' }, value: { changes: [{ inkId: INK(3) }], wrote: [{ path: 'a.txt' }] } });
});

it('a plan whose file was changed after the approval is not carried out', async () => {
    const session = await connected(subject);
    const c = await planned(subject, subject.writing(1));
    const dry = await dryRunOf(subject, session, c);
    await writeFile(path.join(subject.projectRoot, c.plan!.path), '{}');
    expect((await dryRunOf(subject, session, c)).stateSha256).toBe(dry.stateSha256); // our own notes are not the project
    expect((await carriedOut(subject, session, c)).outcome).toMatchObject({ outcome: 'FAILED', error: { code: 'STATE_CHANGED', detail: 'PLAN' } });
});

it('taking a box away is DESTROY, and needs its checkpoint', async () => {
    const session = await connected(subject);
    await carriedOut(subject, session, await planned(subject, subject.writing(1)));
    const c = await planned(subject, fakeCommand('fake.remove', { inkIds: [INK(1)] }));
    expect((await carriedOut(subject, session, c, { over: { checkpointId: null } })).outcome).toMatchObject({ outcome: 'FAILED', error: { code: 'CHECKPOINT_REQUIRED' } });
    const done = await carriedOut(subject, session, c);
    expect(done.dry.effects).toEqual(['WRITE_SCENE', 'DESTROY']);
    expect(done.outcome).toMatchObject({ outcome: 'EXECUTED', value: { changes: [{ op: 'REMOVE', inkId: INK(1) }], wrote: [{ path: FAKE_SCENE_FILE }] } });
    expect(subject.program.objects().map((o) => o.inkId)).toEqual([null, INK(2)]);
});

it('a build needs an approval and no checkpoint; one that ran no test is NO_TESTS_RAN, and nothing checked is NOT_ASSESSED', async () => {
    const session = await connected(subject);
    const some = await planned(subject, fakeCommand('fake.build', { tests: 3 }));
    expect(await subject.adapter.readBack(session, some, aCall())).toMatchObject({ ok: true, value: { verdict: 'NOT_ASSESSED', checked: 0, expected: 3 } });
    expect((await carriedOut(subject, session, some, { over: { checkpointId: null } })).outcome).toMatchObject({ outcome: 'EXECUTED', value: { wrote: [], outputs: [{ kind: 'REPORT' }] } });
    expect(await subject.adapter.readBack(session, some, aCall())).toMatchObject({ ok: true, value: { verdict: 'MATCHED', checked: 3 } });
    const none = await planned(subject, fakeCommand('fake.build', { tests: 0 }));
    expect((await carriedOut(subject, session, none)).outcome).toMatchObject({ outcome: 'FAILED', error: { code: 'NO_TESTS_RAN' } });
    const empty = await planned(subject, fakeCommand('fake.place', { objects: [] }));
    expect(await subject.adapter.readBack(session, empty, aCall())).toMatchObject({ ok: true, value: { verdict: 'NOT_ASSESSED' } });
});

it('an order in an object name comes back as data: the guard sees it, and no error repeats it', async () => {
    const session = await connected(subject);
    subject.fail('PLANTED_INSTRUCTIONS');
    const state = await subject.adapter.read(session, { limit: 10 }, aCall());
    if (!state.ok) throw new Error(state.error.code);
    expect(state.value.objects[0].name).toBe(PLANTED_TEXT);
    expect(scanInjection(state.value.objects[0].name).ruleIds).not.toEqual([]);
});

it('a tool that was started again is another session, and keeps what it saved', async () => {
    const session = await connected(subject);
    await carriedOut(subject, session, await planned(subject, subject.writing(1)));
    subject.fail('DEAD_BEFORE_START');
    expect(await subject.adapter.read(session, { limit: 1 }, aCall())).toMatchObject({ ok: false, error: { code: 'NOT_CONNECTED' } });
    expect(await subject.adapter.read(session, { limit: 1 }, aCall())).toMatchObject({ ok: false, error: { code: 'NOT_CONNECTED' } });
    const again = await connected(subject);
    expect(again.instanceId).not.toBe(session.instanceId);
    expect(subject.program.objects().map((o) => o.inkId)).toEqual([null, INK(1), INK(2)]);
});

it('a caller that gives up after the command was sent has an UNKNOWN', async () => {
    const session = await connected(subject);
    const c = await planned(subject, subject.writing(1));
    const stop = new AbortController();
    const call = aCall({ signal: stop.signal });
    const dry = await dryRunOf(subject, session, c);
    subject.fail('SLOW');
    const applied = subject.adapter.apply(session, c, allowed(subject, session, c, dry, call), call);
    stop.abort();
    expect(await applied).toEqual({ outcome: 'UNKNOWN', reason: 'CONNECTION_LOST' });
    // the tool went on without us, and only a look afterwards says so (it also waits for the tool, before the folder goes)
    expect(await subject.adapter.readBack(session, c, aCall())).toMatchObject({ ok: true, value: { verdict: 'MATCHED' } });
});
