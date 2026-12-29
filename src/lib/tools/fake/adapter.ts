/**
 * THE FAKE TOOL'S ADAPTER (Phase 13.1): the contract, kept whole, over a tool that starts nothing. The broker and its
 * page are built against it, and every real adapter runs the same suite it passes.
 *
 * It is offered only to a caller that passes `allowFake: true` (`offerFakeTool`): the tests here, and a test server from
 * 13.2 on. Anywhere else there is none.
 */
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { capabilityProblem, checkCommand, isCallId, sha256Of } from '../command';
import {
    adapterError,
    appliedSchema,
    dryRunSchema,
    observedSchema,
    readAnswer,
    readBackSchema,
    refusalSchema,
    refused,
    stateSchema,
    type AdapterError,
    type Applied,
    type ApplyOutcome,
    type CallOptions,
    type Capability,
    type Command,
    type CommandId,
    type EditorAdapter,
    type Installation,
    type Result,
    type Session,
    type Tool,
    type UnknownReason,
} from '../contract';
import { isExactlyRead } from '../effects';
import { FAKE_CATALOGUE } from './commands';
import { FakeProgram, ToolGone, type FakeRequest } from './program';

export const FAKE_VERSION = '0.0.0-fake';
const ADAPTER_VERSION = '1';
const ANSWER_MAX_BYTES = 1_024 * 1_024;
const LOOK_LIMIT_MS = 120_000;

export interface FakeToolOptions {
    /** Never true outside a test and a test server. */
    allowFake: boolean;
    projectRoot: string;
    /** Where the outputs of a call go, in a folder of its own: outside the project. */
    jobsRoot: string;
    /** The tool it stands in for. */
    tool?: Tool;
    /** Whether a capability was made by us: the tool host's key stays with the tool host. */
    verifyMac: (cap: Capability) => boolean;
    now?: () => Date;
}

export interface FakeTool {
    readonly adapter: EditorAdapter;
    /** The editor behind it, for a script of faults and for what a person does there. */
    readonly program: FakeProgram;
}

/** The fake tool, or null for a caller that may not have it. */
export function offerFakeTool(o: FakeToolOptions): FakeTool | null {
    if (o.allowFake !== true) return null;
    const program = new FakeProgram({ tool: o.tool ?? 'BLENDER', projectRoot: o.projectRoot, jobsRoot: o.jobsRoot });
    return { adapter: new FakeAdapter(program, o), program };
}

/** How one question to the tool ended. NOT_SENT and REFUSED promise that nothing changed. */
type Asked<T> = { how: 'VALUE'; value: T } | { how: 'REFUSED'; error: AdapterError } | { how: 'NOT_SENT'; error: AdapterError } | { how: 'LOST'; reason: UnknownReason } | { how: 'BAD'; why: 'TOO_LARGE' | 'MALFORMED' };

const partialSchema: z.ZodType<{ applied: Applied; error: AdapterError | null }> = z
    .looseObject({ error: refusalSchema.optional() })
    .transform(({ error, ...rest }, ctx) => {
        const applied = appliedSchema.safeParse(rest);
        if (applied.success) return { applied: applied.data, error: error ?? null };
        ctx.addIssue({ code: 'custom', message: 'not what was done' });
        return z.NEVER;
    });

class FakeAdapter implements EditorAdapter {
    readonly tool: Tool;
    private readonly open = new Set<string>();
    private readonly now: () => Date;

    constructor(
        private readonly program: FakeProgram,
        private readonly o: FakeToolOptions,
    ) {
        this.tool = o.tool ?? 'BLENDER';
        this.now = o.now ?? (() => new Date());
    }

    async discover(signal: AbortSignal): Promise<readonly Installation[]> {
        return signal.aborted ? [] : [{ tool: this.tool, toolVersion: FAKE_VERSION, executable: path.resolve('/fake-tool'), supported: 'YES' }];
    }

    async connect(target: { installation: Installation; projectRoot: string }, o: CallOptions): Promise<Result<Session>> {
        const { installation: i } = target;
        if (i.tool !== this.tool) return refused('NOT_INSTALLED');
        if (i.supported === 'NO' || i.toolVersion !== FAKE_VERSION) return refused('VERSION_UNSUPPORTED');
        const asked = await this.ask({ op: 'CONNECT', projectRoot: target.projectRoot }, z.strictObject({ instanceId: z.string().max(64) }), ANSWER_MAX_BYTES, LOOK_LIMIT_MS, o);
        const answer = looked(asked);
        if (!answer.ok) return answer;
        const { instanceId } = answer.value;
        const root = await realpath(target.projectRoot).catch(() => target.projectRoot);
        const commands = Object.keys(FAKE_CATALOGUE).filter((id) => FAKE_CATALOGUE[id].args !== 'LATER') as CommandId[];
        this.open.add(instanceId);
        const close = async () => void this.open.delete(instanceId);
        return {
            ok: true,
            value: {
                instanceId,
                tool: this.tool,
                toolVersion: FAKE_VERSION,
                adapterVersion: ADAPTER_VERSION,
                toolListSha256: sha256Of(commands.join('\n')),
                projectRootSha256: sha256Of(root),
                mode: 'LIVE',
                commands,
                close,
            },
        };
    }

    async read(s: Session, q: { inkIds?: readonly string[]; limit: number }, o: CallOptions) {
        if (!this.open.has(s.instanceId)) return refused('NOT_CONNECTED');
        if (!(Number.isSafeInteger(q.limit) && q.limit > 0)) return refused('INVALID_ARGS', 'LIMIT');
        return looked(await this.ask({ op: 'READ', instance: s.instanceId, inkIds: q.inkIds ?? null, limit: q.limit }, stateSchema, ANSWER_MAX_BYTES, LOOK_LIMIT_MS, o));
    }

    async observe(s: Session, c: Command, o: CallOptions) {
        const checked = this.check(s, c, o);
        if (!checked.ok) return checked;
        const { effects, entry } = checked.value;
        if (!isExactlyRead(effects)) return refused('CAPABILITY_REFUSED', 'NOT_A_READ');
        return looked(await this.ask({ op: 'OBSERVE', instance: s.instanceId, callId: o.callId, command: c }, observedSchema, entry.answerMaxBytes, entry.timeLimitMs, o));
    }

    async dryRun(s: Session, c: Command, o: CallOptions) {
        const checked = this.check(s, c, o);
        if (!checked.ok) return checked;
        const { entry, effects } = checked.value;
        const answer = looked(await this.ask({ op: 'DRY_RUN', instance: s.instanceId, callId: o.callId, command: c }, dryRunSchema, entry.answerMaxBytes, entry.timeLimitMs, o));
        // a tool may find more than the catalogue says and never less
        if (answer.ok && effects.some((e) => !answer.value.effects.includes(e))) return refused('TOOL_ERROR', 'EFFECT_DROPPED');
        return answer;
    }

    async apply(s: Session, c: Command, cap: Capability, o: CallOptions): Promise<ApplyOutcome> {
        const failed = (error: AdapterError): ApplyOutcome => ({ outcome: 'FAILED', error });
        let request: FakeRequest;
        let limits: { answerMaxBytes: number; timeLimitMs: number };
        try {
            const checked = this.check(s, c, o);
            if (!checked.ok) return failed(checked.error);
            if (isExactlyRead(checked.value.effects)) return failed(adapterError('CAPABILITY_REFUSED', 'A_READ'));
            const problem = capabilityProblem(cap, { callId: o.callId, instanceId: s.instanceId, command: c, now: this.now(), verifyMac: this.o.verifyMac });
            if (problem) return failed(problem);
            limits = checked.value.entry;
            request = { op: 'APPLY', instance: s.instanceId, callId: o.callId, command: c, capability: cap };
        } catch {
            return failed(adapterError('TOOL_ERROR', 'BEFORE_START')); // nothing was sent
        }
        const asked = await this.ask(request, partialSchema, limits.answerMaxBytes, limits.timeLimitMs, o);
        if (asked.how === 'REFUSED' || asked.how === 'NOT_SENT') return failed(asked.error);
        if (asked.how === 'LOST') return { outcome: 'UNKNOWN', reason: asked.reason };
        if (asked.how === 'BAD') return { outcome: 'UNKNOWN', reason: 'BAD_ANSWER' };
        const { applied, error } = asked.value;
        return error ? { outcome: 'PARTIAL', value: applied, error } : { outcome: 'EXECUTED', value: applied };
    }

    async readBack(s: Session, c: Command, o: CallOptions) {
        const checked = this.check(s, c, o);
        if (!checked.ok) return checked;
        const { entry } = checked.value;
        return looked(await this.ask({ op: 'READ_BACK', instance: s.instanceId, callId: o.callId, command: c }, readBackSchema, entry.answerMaxBytes, entry.timeLimitMs, o));
    }

    async rollback(s: Session, step: Parameters<EditorAdapter['rollback']>[1], o: CallOptions) {
        if (!this.open.has(s.instanceId)) return refused('NOT_CONNECTED');
        return looked(await this.ask({ op: step.phase, instance: s.instanceId, paths: step.paths }, stateSchema, ANSWER_MAX_BYTES, LOOK_LIMIT_MS, o));
    }

    private check(s: Session, c: Command, o: CallOptions) {
        if (!this.open.has(s.instanceId)) return refused('NOT_CONNECTED');
        if (!isCallId(o.callId)) return refused('INVALID_ARGS', 'CALL_ID');
        return checkCommand(FAKE_CATALOGUE, this.tool, c);
    }

    /** Sends one question and waits for the answer, the deadline or the caller. Never throws, never asks twice. */
    private async ask<T>(request: FakeRequest, schema: z.ZodType<T>, maxBytes: number, limitMs: number, o: CallOptions): Promise<Asked<T>> {
        if (o.signal.aborted) return { how: 'NOT_SENT', error: adapterError('ABORTED_BEFORE_START') };
        if (!(o.deadlineMs > 0)) return { how: 'NOT_SENT', error: adapterError('TIMEOUT_BEFORE_START') };
        const hangUp = new AbortController();
        let timer: NodeJS.Timeout | undefined;
        let onAbort: (() => void) | undefined;
        const ended = new Promise<Asked<T>>((resolve) => {
            timer = setTimeout(() => resolve({ how: 'LOST', reason: 'TIMEOUT' }), Math.min(o.deadlineMs, limitMs));
            onAbort = () => resolve({ how: 'LOST', reason: 'CONNECTION_LOST' });
            o.signal.addEventListener('abort', onAbort, { once: true });
        });
        const answered = this.program.send(request, hangUp.signal).then(
            (text): Asked<T> => {
                const read = readAnswer(text, z.union([z.strictObject({ value: schema }), z.strictObject({ refused: refusalSchema })]), maxBytes);
                if (!read.ok) return { how: 'BAD', why: read.why };
                return 'refused' in read.value ? { how: 'REFUSED', error: read.value.refused } : { how: 'VALUE', value: read.value.value };
            },
            (err: unknown): Asked<T> => {
                if (!(err instanceof ToolGone)) return { how: 'LOST', reason: 'BAD_ANSWER' };
                return err.sent ? { how: 'LOST', reason: err.reason } : { how: 'NOT_SENT', error: adapterError('NOT_CONNECTED') };
            },
        );
        try {
            return await Promise.race([answered, ended]);
        } finally {
            clearTimeout(timer);
            if (onAbort) o.signal.removeEventListener('abort', onAbort);
            hangUp.abort();
        }
    }
}

/** The end of a question that changes nothing: whatever was lost may be asked again. */
function looked<T>(asked: Asked<T>): Result<T> {
    if (asked.how === 'VALUE') return { ok: true, value: asked.value };
    if (asked.how === 'REFUSED' || asked.how === 'NOT_SENT') return { ok: false, error: asked.error };
    if (asked.how === 'BAD') return refused(asked.why === 'TOO_LARGE' ? 'TOO_LARGE' : 'TOOL_ERROR', asked.why);
    return asked.reason === 'TIMEOUT' ? refused('TIMEOUT_BEFORE_START') : refused(asked.reason === 'BAD_ANSWER' ? 'TOOL_ERROR' : 'NOT_CONNECTED', asked.reason);
}
