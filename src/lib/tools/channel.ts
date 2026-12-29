/**
 * ONE ADAPTER OVER A CHANNEL OF TEXT (Phase 13.1; shared since 14.2). It keeps the contract, whole, for whatever stands at
 * the other end: the fake tool, or Blender's side (`adapters/blender/side.ts`). That end gets one question at a time and
 * answers in text, as a real tool does; what comes back is measured, read strictly and never believed further than that.
 *
 * WHAT IT DECIDES: whether a command may be sent at all, that a deadline or a caller who hangs up ends the wait, and what
 * an answer that did not come means. Nothing was sent, or the other end refused: FAILED. Anything less certain: UNKNOWN.
 *
 * A VERSION NOBODY HAS CHECKED (`UNTESTED`) is looked at and never written to, whatever an approval says.
 *
 * Node only, in the tool host only.
 */
import { realpath } from 'node:fs/promises';
import { z } from 'zod';
import type { CommandCatalogue } from './catalogue';
import { capabilityProblem, checkCommand, isCallId, planText, sha256Of } from './command';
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
    type ProjectPath,
    type Result,
    type Session,
    type Tool,
    type UnknownReason,
} from './contract';
import { isExactlyRead } from './effects';
import { readProjectFile } from './paths';
import { PLAN_MAX_BYTES } from './plan-file';

export type ToolRequest =
    | { op: 'CONNECT'; projectRoot: string; installation: Installation }
    | { op: 'READ'; instance: string; inkIds: readonly string[] | null; limit: number }
    | { op: 'OBSERVE'; instance: string; callId: string; command: Command }
    | { op: 'DRY_RUN'; instance: string; callId: string; command: Command }
    | { op: 'READ_BACK'; instance: string; callId: string; command: Command }
    | { op: 'APPLY'; instance: string; callId: string; command: Command; capability: Capability }
    | { op: 'RELEASE'; instance: string; paths: readonly ProjectPath[] }
    | { op: 'RELOAD'; instance: string; paths: readonly ProjectPath[] };

/** The tool did not answer. `sent` says whether it may have started. */
export class ToolGone extends Error {
    constructor(
        readonly sent: boolean,
        readonly reason: 'CONNECTION_LOST' | 'EDITOR_EXITED',
    ) {
        super(reason);
    }
}

// --- For the other end ---

/** Thrown at the other end: nothing of the call was done. */
export class ToolRefusal extends Error {
    constructor(readonly error: AdapterError) {
        super(error.code);
    }
}
export const refuse = (code: AdapterError['code'], detail?: string): never => {
    throw new ToolRefusal(adapterError(code, detail));
};
/** What the other end sends for a value, or for a refusal it threw. Anything else that was thrown is no answer at all. */
export async function answerText(work: () => Promise<unknown>): Promise<string> {
    try {
        return JSON.stringify({ value: await work() });
    } catch (err) {
        if (!(err instanceof ToolRefusal)) throw err;
        return JSON.stringify({ refused: { code: err.error.code, detail: err.error.detail } });
    }
}

/** A write that failed for certain is a refusal. One that may have landed is no answer at all. */
export const notWritten = (w: { error: AdapterError; mayHaveChanged: boolean }): never => {
    if (w.mayHaveChanged) throw new Error('a write that may have landed');
    return refuse(w.error.code, w.error.detail);
};

/** The plan's file still holds the arguments that were sent, or a refusal. */
export async function planStillHolds(projectRoot: string, c: Command): Promise<void> {
    const plan = c.plan ?? refuse('INVALID_ARGS', 'PLAN');
    const read = await readProjectFile(projectRoot, plan.path, { maxBytes: PLAN_MAX_BYTES });
    if (!read.ok) return refuse(read.error.code === 'PATH_REFUSED' ? 'PATH_REFUSED' : 'STATE_CHANGED', 'PLAN');
    if (read.value.sha256 !== plan.sha256 || read.value.bytes.toString('utf8') !== planText(c)) refuse('STATE_CHANGED', 'PLAN');
}

// --- The adapter ---

export interface ChannelTool {
    readonly tool: Tool;
    readonly catalogue: CommandCatalogue;
    readonly adapterVersion: string;
    readonly mode: Session['mode'];
    discover(signal: AbortSignal): Promise<readonly Installation[]>;
    /** Why this one cannot be driven at all, or null. */
    refusal(i: Installation): AdapterError | null;
    /** What stands beside the commands in the hash of what the tool's side offers: our add-on's own hash. */
    readonly side: string;
    /** One question. `gaveUp` is this end hanging up, `timeMaxMs` how long it will wait. */
    send(request: ToolRequest, gaveUp: AbortSignal, timeMaxMs: number): Promise<string>;
    /** Whether a capability was made by us: the tool host's key stays with the tool host. */
    verifyMac(cap: Capability): boolean;
    now?(): Date;
}

const ANSWER_MAX_BYTES = 1_024 * 1_024;
const LOOK_LIMIT_MS = 120_000;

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

export class ChannelAdapter implements EditorAdapter {
    readonly tool: Tool;
    /** The sessions that are open, and whether each may write. */
    private readonly open = new Map<string, { writes: boolean }>();

    constructor(private readonly at: ChannelTool) {
        this.tool = at.tool;
    }

    async discover(signal: AbortSignal): Promise<readonly Installation[]> {
        return signal.aborted ? [] : this.at.discover(signal);
    }

    async connect(target: { installation: Installation; projectRoot: string }, o: CallOptions): Promise<Result<Session>> {
        const { installation } = target;
        if (installation.tool !== this.tool) return refused('NOT_INSTALLED');
        if (installation.supported === 'NO') return refused('VERSION_UNSUPPORTED');
        const no = this.at.refusal(installation);
        if (no) return { ok: false, error: no };
        const asked = await this.ask({ op: 'CONNECT', projectRoot: target.projectRoot, installation }, z.strictObject({ instanceId: z.string().max(64) }), ANSWER_MAX_BYTES, LOOK_LIMIT_MS, o);
        const answer = looked(asked);
        if (!answer.ok) return answer;
        const { instanceId } = answer.value;
        const root = await realpath(target.projectRoot).catch(() => target.projectRoot);
        const commands = Object.keys(this.at.catalogue).filter((id) => this.at.catalogue[id].args !== 'LATER') as CommandId[];
        this.open.set(instanceId, { writes: installation.supported === 'YES' });
        const close = async () => void this.open.delete(instanceId);
        return {
            ok: true,
            value: {
                instanceId,
                tool: this.tool,
                toolVersion: installation.toolVersion,
                adapterVersion: this.at.adapterVersion,
                toolListSha256: sha256Of([...commands, ...(this.at.side ? [this.at.side] : [])].join('\n')),
                projectRootSha256: sha256Of(root),
                mode: this.at.mode,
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
        if (!isExactlyRead(effects) && !this.mayWrite(s)) return refused('VERSION_UNSUPPORTED', 'UNTESTED');
        const answer = looked(await this.ask({ op: 'DRY_RUN', instance: s.instanceId, callId: o.callId, command: c }, dryRunSchema, entry.answerMaxBytes, entry.timeLimitMs, o));
        // a tool may find more than the catalogue says and never less
        if (answer.ok && effects.some((e) => !answer.value.effects.includes(e))) return refused('TOOL_ERROR', 'EFFECT_DROPPED');
        return answer;
    }

    async apply(s: Session, c: Command, cap: Capability, o: CallOptions): Promise<ApplyOutcome> {
        const failed = (error: AdapterError): ApplyOutcome => ({ outcome: 'FAILED', error });
        let request: ToolRequest;
        let limits: { answerMaxBytes: number; timeLimitMs: number };
        try {
            const checked = this.check(s, c, o);
            if (!checked.ok) return failed(checked.error);
            if (isExactlyRead(checked.value.effects)) return failed(adapterError('CAPABILITY_REFUSED', 'A_READ'));
            if (!this.mayWrite(s)) return failed(adapterError('VERSION_UNSUPPORTED', 'UNTESTED'));
            const now = this.at.now?.() ?? new Date();
            const problem = capabilityProblem(cap, { callId: o.callId, instanceId: s.instanceId, command: c, now, verifyMac: (given) => this.at.verifyMac(given) });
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

    private mayWrite(s: Session): boolean {
        return this.open.get(s.instanceId)?.writes === true;
    }

    private check(s: Session, c: Command, o: CallOptions) {
        if (!this.open.has(s.instanceId)) return refused('NOT_CONNECTED');
        if (!isCallId(o.callId)) return refused('INVALID_ARGS', 'CALL_ID');
        return checkCommand(this.at.catalogue, this.tool, c);
    }

    /** Sends one question and waits for the answer, the deadline or the caller. Never throws, never asks twice. */
    private async ask<T>(request: ToolRequest, schema: z.ZodType<T>, maxBytes: number, limitMs: number, o: CallOptions): Promise<Asked<T>> {
        if (o.signal.aborted) return { how: 'NOT_SENT', error: adapterError('ABORTED_BEFORE_START') };
        if (!(o.deadlineMs > 0)) return { how: 'NOT_SENT', error: adapterError('TIMEOUT_BEFORE_START') };
        const hangUp = new AbortController();
        const waits = Math.min(o.deadlineMs, limitMs);
        let timer: NodeJS.Timeout | undefined;
        let onAbort: (() => void) | undefined;
        const ended = new Promise<Asked<T>>((resolve) => {
            timer = setTimeout(() => resolve({ how: 'LOST', reason: 'TIMEOUT' }), waits);
            onAbort = () => resolve({ how: 'LOST', reason: 'CONNECTION_LOST' });
            o.signal.addEventListener('abort', onAbort, { once: true });
        });
        const answered = this.at.send(request, hangUp.signal, waits).then(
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
