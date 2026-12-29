/**
 * THE SUITE EVERY TOOL ADAPTER RUNS (Phase 13.1, D77): the rules in the header of `src/lib/tools/contract.ts`, asked of
 * an adapter from outside. The fake runs it, and so do 14.2's runner and the fakes of 15.1, 16.2 and 18.1, each through
 * a `ContractSubject` of its own. An adapter that passes adds no rule and drops none.
 *
 *     describeAdapterContract('the fake tool', { writes: true, make: () => makeFakeSubject() });
 *
 * `writes: false` is for an adapter that has no writing command yet: it answers UNSUPPORTED_COMMAND to one, and the checks
 * that need a change are not registered. Turning it to true is part of the subphase that brings the first write.
 *
 * A check is a plain function that throws, so `tests/unit/tools/fake-adapter.test.ts` also runs them on adapters that are
 * broken on purpose and expects them to fail.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { capabilityText, commandSha256, sha256Of } from '@/lib/tools/command';
import { settleUnknown, type AdapterErrorCode, type ApplyOutcome, type CallOptions, type Capability, type Command, type DryRun, type EditorAdapter, type Session, type UnknownReason } from '@/lib/tools/contract';
import { isExactlyRead } from '@/lib/tools/effects';
import { writePlan } from '@/lib/tools/plan-file';
import type { FakeFault } from '@/lib/tools/fake';

export interface ContractSubject {
    readonly adapter: EditorAdapter;
    readonly projectRoot: string;
    /** The job folders: an output's `jobPath` is inside `<jobsRoot>/<callId>/`. */
    readonly jobsRoot: string;
    /** A command that only reads and leaves an output. */
    readonly reading: Command;
    /**
     * A command that changes at least two things (one, with `writesOne`), with no plan yet. Each `n` is another plan over the SAME things, so the
     * second one updates what the first one made. For `writes: false`, any command the adapter does not have.
     */
    writing(n: number): Command;
    /** The one thing a command changes is one file, which is there whole or not at all: half a call is no change. */
    readonly writesOne?: true;
    /** Makes a mac the adapter takes. */
    readonly sign: (cap: Omit<Capability, 'mac'>) => Capability;
    /** What goes wrong with the next calls, one each. */
    fail(...faults: (FakeFault | 'NONE')[]): void;
    /** From now on the tool cannot show all it holds. */
    showTooLittle(): void;
    /** A person changes one of the things `writing` made. */
    editOneOfOurs(): Promise<void>;
    dispose(): Promise<void>;
}

/** A key, and the two ends of a mac, as the tool host makes them (13.2). */
export function testCapabilities(): { sign: (cap: Omit<Capability, 'mac'>) => Capability; verifyMac: (cap: Capability) => boolean } {
    const key = randomBytes(32);
    const macOf = (cap: Omit<Capability, 'mac'>) => createHmac('sha256', key).update(capabilityText(cap)).digest('hex');
    return {
        sign: (cap) => ({ ...cap, mac: macOf(cap) }),
        verifyMac: (cap) => {
            const [given, wanted] = [Buffer.from(cap.mac), Buffer.from(macOf(cap))];
            return given.length === wanted.length && timingSafeEqual(given, wanted);
        },
    };
}

let calls = 0;
/** A call of its own. The deadline is far beyond what a call takes; the slow fault answers only once the deadline passed. */
export const aCall = (over: Partial<CallOptions> = {}): CallOptions => ({ callId: `call-${String(++calls).padStart(6, '0')}`, deadlineMs: 60_000, signal: new AbortController().signal, ...over });

export async function connected(s: ContractSubject): Promise<Session> {
    const [installation] = await s.adapter.discover(new AbortController().signal);
    const session = await s.adapter.connect({ installation, projectRoot: s.projectRoot }, aCall());
    if (!session.ok) throw new Error(`not connected: ${session.error.code}`);
    return session.value;
}

export async function planned(s: ContractSubject, c: Command): Promise<Command> {
    const done = await writePlan(s.projectRoot, c);
    if (!done.ok) throw new Error(`no plan: ${done.error.code}`);
    return done.value;
}

export async function dryRunOf(s: ContractSubject, session: Session, c: Command): Promise<DryRun> {
    const dry = await s.adapter.dryRun(session, c, aCall());
    if (!dry.ok) throw new Error(`no dry run: ${dry.error.code}`);
    return dry.value;
}

/** The capability an approval of this dry run would give. */
export function allowed(s: ContractSubject, session: Session, c: Command, dry: DryRun, o: CallOptions, over: Partial<Omit<Capability, 'mac'>> = {}): Capability {
    return s.sign({
        callId: o.callId,
        instanceId: session.instanceId,
        commandSha256: commandSha256(c),
        stateSha256: dry.stateSha256,
        checkpointId: 'checkpoint-1',
        effects: dry.effects,
        writes: dry.writes,
        expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
        ...over,
    });
}

/** Dry run, approval and apply, the way the broker goes. The fault is for the apply. */
export async function carriedOut(s: ContractSubject, session: Session, c: Command, o: { fault?: FakeFault; call?: CallOptions; over?: Partial<Omit<Capability, 'mac'>> } = {}): Promise<{ outcome: ApplyOutcome; dry: DryRun; call: CallOptions; capability: Capability }> {
    const dry = await dryRunOf(s, session, c);
    const call = o.call ?? aCall();
    const capability = allowed(s, session, c, dry, call, o.over);
    if (o.fault) s.fail(o.fault);
    return { outcome: await s.adapter.apply(session, c, capability, call), dry, call, capability };
}

const errorOf = (o: ApplyOutcome): AdapterErrorCode | null => (o.outcome === 'FAILED' ? o.error.code : null);
async function stateOf(s: ContractSubject, session: Session): Promise<string> {
    const state = await s.adapter.read(session, { limit: 1 }, aCall());
    if (!state.ok) throw new Error(`no state: ${state.error.code}`);
    return state.value.stateSha256;
}

/** What `apply` answers to each fault, and what a read-back then makes of an UNKNOWN. */
export const APPLY_UNDER_FAULT: Readonly<Record<FakeFault, { failed: AdapterErrorCode } | { unknown: UnknownReason; settles: 'EXECUTED' | 'FAILED' | 'ASK_AUTHOR' } | 'EXECUTED'>> = {
    SLOW: { unknown: 'TIMEOUT', settles: 'EXECUTED' },
    DEAD_BEFORE_START: { failed: 'NOT_CONNECTED' },
    DEAD_HALF_WAY: { unknown: 'EDITOR_EXITED', settles: 'ASK_AUTHOR' },
    ANSWER_LOST_BEFORE: { unknown: 'CONNECTION_LOST', settles: 'FAILED' },
    ANSWER_LOST_AFTER: { unknown: 'CONNECTION_LOST', settles: 'EXECUTED' },
    WRONG_VERSION: { failed: 'BRIDGE_VERSION' },
    WRONG_PROJECT: { failed: 'PROJECT_MISMATCH' },
    ANSWER_TOO_LARGE: { unknown: 'BAD_ANSWER', settles: 'EXECUTED' },
    MALFORMED_ANSWER: { unknown: 'BAD_ANSWER', settles: 'EXECUTED' },
    UNSAVED_WORK: { failed: 'UNSAVED_WORK' },
    BUSY: { failed: 'BUSY' },
    EDITED_BY_HAND: { failed: 'EDITED_BY_HAND' },
    PLANTED_INSTRUCTIONS: 'EXECUTED',
    FALSE_DONE: 'EXECUTED',
};

/** What a look answers to each fault. `null`: it answers, and the answer says what is wrong. */
export const READ_UNDER_FAULT: Readonly<Record<FakeFault, AdapterErrorCode | null>> = {
    SLOW: 'TIMEOUT_BEFORE_START',
    DEAD_BEFORE_START: 'NOT_CONNECTED',
    DEAD_HALF_WAY: 'NOT_CONNECTED',
    ANSWER_LOST_BEFORE: 'NOT_CONNECTED',
    ANSWER_LOST_AFTER: 'NOT_CONNECTED',
    WRONG_VERSION: 'BRIDGE_VERSION',
    WRONG_PROJECT: 'PROJECT_MISMATCH',
    ANSWER_TOO_LARGE: 'TOO_LARGE',
    MALFORMED_ANSWER: 'TOOL_ERROR',
    UNSAVED_WORK: null,
    BUSY: null,
    EDITED_BY_HAND: null,
    PLANTED_INSTRUCTIONS: null,
    FALSE_DONE: null,
};
/** Long enough to be sent, and passed at once: the slow fault answers only after it. */
const SOON_MS = 20;

export interface ContractCheck {
    readonly name: string;
    /** Whether it needs a writing command. */
    readonly writes: boolean;
    run(s: ContractSubject): Promise<void>;
}

const looks: ContractCheck[] = [
    {
        name: 'what lies in the folder of version control is no part of its state: a checkpoint writes a mark there after the yes (13.3)',
        writes: false,
        run: async (s) => {
            const session = await connected(s);
            const state = async () => {
                const r = await s.adapter.read(session, { limit: 1 }, aCall());
                if (!r.ok) throw new Error(r.error.code);
                return r.value.stateSha256;
            };
            const before = await state();
            const mark = path.join(s.projectRoot, '.git', 'refs', 'inkquisitor', 'pin');
            await mkdir(mark, { recursive: true });
            await writeFile(path.join(mark, 'a-checkpoint'), `${'0'.repeat(40)}\n`);
            expect(await state()).toBe(before);
            await session.close();
        },
    },
    {
        name: 'it finds a tool, connects to the project it was given and to no other',
        writes: false,
        run: async (s) => {
            const found = await s.adapter.discover(new AbortController().signal);
            expect(found.length).toBeGreaterThan(0);
            expect(found.every((i) => i.tool === s.adapter.tool && i.toolVersion !== '')).toBe(true);
            const other = await s.adapter.connect({ installation: found[0], projectRoot: path.dirname(s.projectRoot) }, aCall());
            expect(other).toMatchObject({ ok: false, error: { code: 'PROJECT_MISMATCH' } });
            const unsupported = await s.adapter.connect({ installation: { ...found[0], supported: 'NO' }, projectRoot: s.projectRoot }, aCall());
            expect(unsupported).toMatchObject({ ok: false, error: { code: 'VERSION_UNSUPPORTED' } });
            const session = await connected(s);
            expect(session).toMatchObject({ tool: s.adapter.tool, toolListSha256: expect.stringMatching(/^[0-9a-f]{64}$/), projectRootSha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
            await session.close();
            expect(await s.adapter.read(session, { limit: 1 }, aCall())).toMatchObject({ ok: false, error: { code: 'NOT_CONNECTED' } });
        },
    },
    {
        name: 'a look changes nothing, and its outputs are in the job folder with the hashes it gave',
        writes: false,
        run: async (s) => {
            const session = await connected(s);
            const before = await stateOf(s, session);
            const call = aCall();
            const seen = await s.adapter.observe(session, s.reading, call);
            if (!seen.ok) throw new Error(`no answer: ${seen.error.code}`);
            expect(seen.value.outputs.length).toBeGreaterThan(0);
            for (const o of seen.value.outputs) {
                const bytes = await readFile(path.join(s.jobsRoot, call.callId, o.jobPath));
                expect({ sha256: sha256Of(bytes), bytes: bytes.length }).toEqual({ sha256: o.sha256, bytes: o.bytes });
            }
            expect(seen.value.stateSha256).toBe(before);
            expect(await stateOf(s, session)).toBe(before);
        },
    },
    {
        name: 'a command it does not know, one whose arguments are not written yet and another version are UNSUPPORTED_COMMAND; wrong arguments are INVALID_ARGS',
        writes: false,
        run: async (s) => {
            const session = await connected(s);
            const ask = async (c: unknown) => {
                const r = await s.adapter.observe(session, c as Command, aCall());
                return r.ok ? null : r.error.code;
            };
            expect(await ask({ ...s.reading, id: 'no.such' })).toBe('UNSUPPORTED_COMMAND');
            expect(await ask({ ...s.reading, id: 'toString' })).toBe('UNSUPPORTED_COMMAND');
            expect(await ask({ id: 'project.package', version: 1, args: {}, plan: null })).toBe('UNSUPPORTED_COMMAND');
            expect(await ask({ ...s.reading, version: s.reading.version + 1 })).toBe('UNSUPPORTED_COMMAND');
            expect(await ask({ ...s.reading, args: { ...(s.reading.args as object), script: 'x' } })).toBe('INVALID_ARGS');
            expect(await ask({ ...s.reading, plan: { path: 'plan.json', sha256: sha256Of('') } })).toBe('INVALID_ARGS');
        },
    },
    {
        name: 'a look asked for less than there is says so, and one that was given up says so',
        writes: false,
        run: async (s) => {
            const session = await connected(s);
            const gone = new AbortController();
            gone.abort();
            expect(await s.adapter.read(session, { limit: 1 }, aCall({ signal: gone.signal }))).toMatchObject({ ok: false, error: { code: 'ABORTED_BEFORE_START', retry: 'SAFE' } });
            expect(await s.adapter.read(session, { limit: 1 }, aCall({ deadlineMs: 0 }))).toMatchObject({ ok: false, error: { code: 'TIMEOUT_BEFORE_START', retry: 'SAFE' } });
            s.showTooLittle();
            expect(await s.adapter.read(session, { limit: 2_000 }, aCall())).toMatchObject({ ok: true, value: { truncated: true } });
        },
    },
    ...(Object.entries(READ_UNDER_FAULT) as [FakeFault, AdapterErrorCode | null][]).map(
        ([fault, code]): ContractCheck => ({
            name: `a look under ${fault}: ${code ?? 'answered'}`,
            writes: false,
            run: async (s) => {
                const session = await connected(s);
                s.fail(fault);
                const state = await s.adapter.read(session, { limit: 100 }, aCall(fault === 'SLOW' ? { deadlineMs: SOON_MS } : {}));
                if (code) expect(state).toMatchObject({ ok: false, error: { code } });
                else expect(state.ok).toBe(true);
                if (state.ok && fault === 'UNSAVED_WORK') expect(state.value.unsaved).toBe(true);
                if (state.ok && fault === 'BUSY') expect(state.value.busy).not.toBe('NO');
            },
        }),
    ),
];

const changes: ContractCheck[] = [
    {
        name: 'a plan is dry run, applied and read back; the same plan again changes nothing',
        writes: true,
        run: async (s) => {
            const session = await connected(s);
            const c = await planned(s, s.writing(1));
            const before = await stateOf(s, session);
            const first = await carriedOut(s, session, c);
            expect(first.dry.stateSha256).toBe(before);
            expect(first.dry.changes.length).toBeGreaterThanOrEqual(s.writesOne ? 1 : 2);
            expect(isExactlyRead(first.dry.effects)).toBe(false);
            if (first.outcome.outcome !== 'EXECUTED') throw new Error(`not executed: ${JSON.stringify(first.outcome)}`);
            const done = first.outcome.value;
            expect(done.wrote.every((w) => first.dry.writes.includes(w.path))).toBe(true);
            for (const w of done.wrote) expect(w.sha256).toBe(sha256Of(await readFile(path.join(s.projectRoot, w.path))));
            expect(done.stateSha256).not.toBe(before);
            const back = await s.adapter.readBack(session, c, aCall());
            expect(back).toMatchObject({ ok: true, value: { verdict: 'MATCHED', differences: [], stateSha256: done.stateSha256 } });

            const again = await carriedOut(s, session, c);
            expect(again.dry.changes).toEqual([]);
            expect(again.outcome).toMatchObject({ outcome: 'EXECUTED', value: { changes: [], stateSha256: done.stateSha256 } });
        },
    },
    {
        name: 'observe refuses a command that changes something, and apply one that only reads',
        writes: true,
        run: async (s) => {
            const session = await connected(s);
            const c = await planned(s, s.writing(1));
            const before = await stateOf(s, session);
            expect(await s.adapter.observe(session, c, aCall())).toMatchObject({ ok: false, error: { code: 'CAPABILITY_REFUSED' } });
            const call = aCall();
            const cap = s.sign({ callId: call.callId, instanceId: session.instanceId, commandSha256: commandSha256(s.reading), stateSha256: sha256Of(''), checkpointId: null, effects: ['READ'], writes: [], expiresAt: new Date(Date.now() + 60_000).toISOString() });
            expect(errorOf(await s.adapter.apply(session, s.reading, cap, call))).toBe('CAPABILITY_REFUSED');
            expect(await stateOf(s, session)).toBe(before);
        },
    },
    {
        name: 'a capability for anything but this very call is refused, and nothing changes',
        writes: true,
        run: async (s) => {
            const session = await connected(s);
            const [c, other] = [await planned(s, s.writing(1)), await planned(s, s.writing(2))];
            const before = await stateOf(s, session);
            const wrong: [string, Partial<Omit<Capability, 'mac'>>, AdapterErrorCode][] = [
                ['another call', { callId: 'call-other' }, 'CAPABILITY_REFUSED'],
                ['another instance', { instanceId: 'other' }, 'CAPABILITY_REFUSED'],
                ['another command', { commandSha256: commandSha256(other) }, 'CAPABILITY_REFUSED'],
                ['out of time', { expiresAt: new Date(Date.now() - 1).toISOString() }, 'CAPABILITY_REFUSED'],
                ['no time', { expiresAt: 'soon' }, 'CAPABILITY_REFUSED'],
                ['fewer effects', { effects: ['BUILD'] }, 'CAPABILITY_REFUSED'],
                ['fewer files', { writes: [] }, 'CAPABILITY_REFUSED'],
                ['new code', { effects: ['WRITE_SCENE', 'WRITE_FILE', 'EXEC_CODE'] }, 'CAPABILITY_REFUSED'],
                ['no checkpoint', { checkpointId: null }, 'CHECKPOINT_REQUIRED'],
                ['another state', { stateSha256: sha256Of('another') }, 'STATE_CHANGED'],
            ];
            for (const [what, over, code] of wrong) expect([what, errorOf((await carriedOut(s, session, c, { over })).outcome)]).toEqual([what, code]);
            const call = aCall();
            const cap = allowed(s, session, c, await dryRunOf(s, session, c), call);
            expect(errorOf(await s.adapter.apply(session, c, { ...cap, mac: cap.mac.replace(/^./, (d) => (d === '0' ? '1' : '0')) }, call))).toBe('CAPABILITY_REFUSED');
            expect(await stateOf(s, session)).toBe(before);
        },
    },
    {
        name: 'a call the tool has finished is refused, whatever the approval says, and changes nothing',
        writes: true,
        run: async (s) => {
            const session = await connected(s);
            const first = await carriedOut(s, session, await planned(s, s.writing(1)));
            expect(first.outcome.outcome).toBe('EXECUTED');
            const before = await stateOf(s, session);
            const second = await carriedOut(s, session, await planned(s, s.writing(2)), { call: { ...first.call } });
            expect(errorOf(second.outcome)).toBe('CAPABILITY_REFUSED');
            expect(await stateOf(s, session)).toBe(before);
        },
    },
    {
        name: 'a project that moved after the dry run is STATE_CHANGED, and the first approval is void',
        writes: true,
        run: async (s) => {
            const session = await connected(s);
            const [mine, theirs] = [await planned(s, s.writing(1)), await planned(s, s.writing(2))];
            const call = aCall();
            const cap = allowed(s, session, mine, await dryRunOf(s, session, mine), call);
            expect((await carriedOut(s, session, theirs)).outcome.outcome).toBe('EXECUTED');
            const before = await stateOf(s, session);
            expect(errorOf(await s.adapter.apply(session, mine, cap, call))).toBe('STATE_CHANGED');
            expect(await stateOf(s, session)).toBe(before);
        },
    },
    {
        name: 'a tool that cannot show all it holds is not written to',
        writes: true,
        run: async (s) => {
            const session = await connected(s);
            expect((await carriedOut(s, session, await planned(s, s.writing(1)))).outcome.outcome).toBe('EXECUTED');
            const before = await stateOf(s, session);
            s.showTooLittle();
            const cut = await carriedOut(s, session, await planned(s, s.writing(2)));
            expect(cut.dry.truncated).toBe(true);
            expect(errorOf(cut.outcome)).toBe('TOO_LARGE');
            expect(await stateOf(s, session)).toBe(before);
        },
    },
    {
        name: 'a thing of ours a person changed is shown, and stops the call',
        writes: true,
        run: async (s) => {
            const session = await connected(s);
            expect((await carriedOut(s, session, await planned(s, s.writing(1)))).outcome.outcome).toBe('EXECUTED');
            await s.editOneOfOurs();
            const before = await stateOf(s, session);
            const next = await carriedOut(s, session, await planned(s, s.writing(2)));
            expect(next.dry.changes.some((c) => c.editedByHand)).toBe(true);
            expect(errorOf(next.outcome)).toBe('EDITED_BY_HAND');
            expect(await stateOf(s, session)).toBe(before);
        },
    },
    {
        name: 'a rollback lets go and loads again, and takes nothing away',
        writes: true,
        run: async (s) => {
            const session = await connected(s);
            const done = await carriedOut(s, session, await planned(s, s.writing(1)));
            const before = await stateOf(s, session);
            for (const phase of ['RELEASE', 'RELOAD'] as const) {
                const state = await s.adapter.rollback(session, { phase, paths: done.dry.writes }, aCall());
                expect(state).toMatchObject({ ok: true, value: { stateSha256: before } });
            }
            for (const p of done.dry.writes) expect((await readFile(path.join(s.projectRoot, p))).length).toBeGreaterThan(0);
        },
    },
    ...(Object.entries(APPLY_UNDER_FAULT) as [FakeFault, (typeof APPLY_UNDER_FAULT)[FakeFault]][]).map(
        ([fault, expected]): ContractCheck => ({
            name: `an apply under ${fault}: ${expected === 'EXECUTED' ? expected : 'failed' in expected ? expected.failed : `UNKNOWN ${expected.unknown}, then ${expected.settles}`}`,
            writes: true,
            run: async (s) => {
                const session = await connected(s);
                expect((await carriedOut(s, session, await planned(s, s.writing(1)))).outcome.outcome).toBe('EXECUTED');
                const c = await planned(s, s.writing(2));
                const { outcome, dry } = await carriedOut(s, session, c, { fault, ...(fault === 'SLOW' ? { call: aCall({ deadlineMs: SOON_MS }) } : {}) });
                // a tool that went is connected to again, as the broker would
                const now = await connected(s);
                if (expected === 'EXECUTED') {
                    expect(outcome.outcome).toBe('EXECUTED');
                    // the tool's word is not proof: only the read-back is
                    const back = await s.adapter.readBack(now, c, aCall());
                    expect(back).toMatchObject({ ok: true, value: { verdict: fault === 'FALSE_DONE' ? 'MISMATCHED' : 'MATCHED' } });
                } else if ('failed' in expected) {
                    expect(errorOf(outcome)).toBe(expected.failed);
                    // FAILED is a promise. Under EDITED_BY_HAND the person's own edit is the one change
                    if (fault !== 'EDITED_BY_HAND') expect(await stateOf(s, now)).toBe(dry.stateSha256);
                } else {
                    expect(outcome).toEqual({ outcome: 'UNKNOWN', reason: expected.unknown });
                    const back = await s.adapter.readBack(now, c, aCall());
                    if (!back.ok) throw new Error(`no read-back: ${back.error.code}`);
                    expect(settleUnknown(dry.stateSha256, back.value)).toBe(s.writesOne && fault === 'DEAD_HALF_WAY' ? 'FAILED' : expected.settles);
                }
            },
        }),
    ),
];

const unsupportedWrite: ContractCheck = {
    name: 'a writing command is UNSUPPORTED_COMMAND',
    writes: false,
    run: async (s) => {
        const session = await connected(s);
        expect(await s.adapter.dryRun(session, s.writing(1), aCall())).toMatchObject({ ok: false, error: { code: 'UNSUPPORTED_COMMAND' } });
    },
};

export const CONTRACT_CHECKS: readonly ContractCheck[] = [...looks, ...changes];

export function describeAdapterContract(name: string, o: { writes: boolean; make: () => Promise<ContractSubject> }): void {
    describe(`the contract of a tool adapter: ${name}`, () => {
        let subject: ContractSubject;
        beforeEach(async () => {
            subject = await o.make();
        });
        afterEach(() => subject.dispose());
        for (const check of o.writes ? CONTRACT_CHECKS : [...looks, unsupportedWrite]) it(check.name, () => check.run(subject));
    });
}
