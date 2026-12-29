/**
 * THE CONTRACT OF A TOOL ADAPTER (Phase 13.1, D77). One interface for Blender, Maya, Unity and Unreal, and for the fake
 * tool that is built first (`fake/`). An adapter implements this and adds nothing to it. The types are section 6 of
 * `docs/game/research/game-spec-and-bridge-contract.md`, names unchanged.
 *
 * THE RULES, held by one suite that every adapter runs (`tests/helpers/adapter-contract.ts`):
 *
 *   1. `apply` never throws and never tries again. FAILED is a promise that nothing changed. When that is not certain
 *      the answer is UNKNOWN: once a command was sent, a lost, late, broken or oversized answer is UNKNOWN.
 *   2. Only `readBack` settles UNKNOWN (`settleUnknown`). MATCHED is EXECUTED. MISMATCHED with the state hash of before
 *      the call is FAILED. Anything else goes to the author.
 *   3. The state hash is checked again INSIDE the tool, right before the change. Another hash is STATE_CHANGED, and the
 *      approval is void.
 *   4. A read-back that checked nothing is NOT_ASSESSED, never MATCHED.
 *   5. `truncated: true` blocks EVERY write, not only a deletion: a tool that could not show all it holds cannot say what
 *      a change would touch. The code is TOO_LARGE.
 *   6. An adapter changes only things that carry our `inkId`. One that is not as our last receipt left it stops the call
 *      with EDITED_BY_HAND. The author picks: keep theirs, take ours, or make a pin. The answer comes back as arguments of
 *      a new plan, never as a flag here.
 *   7. The same plan twice changes nothing the second time. A `callId` the tool has seen is refused CAPABILITY_REFUSED.
 *   8. `rollback` never deletes. It asks the open editor to let go of files and to load them again. The checkpoint store
 *      swaps them (13.3).
 *   9. `observe` runs only a command whose effects are exactly READ. `apply` runs only one whose effects are not.
 *  10. All that comes back from a tool is untrusted: bounded, read through the schemas below, fenced before a model sees
 *      it, and never logged. An `AdapterError`'s `detail` too.
 *
 * Pure: TypeScript and Zod, no Node-only import, so a page may read the types. A change here stales every engine record
 * (`records.ts`).
 */
import { z } from 'zod';
import type { CommandArgs, CommandId } from './catalogue';
import { EFFECT_IDS, type Effect } from './effects';
import { inkIdSchema, SCENE_OBJECTS_MAX } from './ink-id';
import { PROJECT_PATH_MAX_CHARS, projectPathProblem } from './path-text';

export const TOOLS = ['BLENDER', 'MAYA', 'UNITY', 'UNREAL'] as const;
export type Tool = (typeof TOOLS)[number];
export type { CommandArgs, CommandId, Effect };

/** 64 small hexadecimal digits. */
export type Sha256 = string & { readonly __brand: 'sha256' };
/** A path inside the linked project, `/` between its parts. Its text was checked; where it leads is asked on the disk, before use. */
export type ProjectPath = string & { readonly __brand: 'project-path' };

export interface Installation {
    tool: Tool;
    /** The exact version, as the tool says it. */
    toolVersion: string;
    /** The full path of the program, as it is shown to the author. */
    executable: string;
    supported: 'YES' | 'UNTESTED' | 'NO';
}

/** One connection to one running tool on one project. A tool that started again is another session. */
export interface Session {
    readonly instanceId: string;
    readonly tool: Tool;
    readonly toolVersion: string;
    readonly adapterVersion: string;
    /** The hash of what the tool's side offers. Another one is TOOL_LIST_CHANGED and a new look by the author. */
    readonly toolListSha256: Sha256;
    readonly projectRootSha256: Sha256;
    /** LIVE: the editor the author has open. BATCH: a process of ours with no window. */
    readonly mode: 'LIVE' | 'BATCH';
    readonly commands: readonly CommandId[];
    close(): Promise<void>;
}

export interface Command<C extends CommandId = CommandId> {
    id: C;
    version: number;
    args: CommandArgs[C];
    /** The plan's file, whose text is `planText` (`command.ts`). Null only for a READ. */
    plan: { path: ProjectPath; sha256: Sha256 } | null;
}

export interface CallOptions {
    /** One call, one id. The tool keeps those it has seen and refuses a second use. */
    callId: string;
    /** How long the call may take, in milliseconds from now. */
    deadlineMs: number;
    signal: AbortSignal;
}

/** One thing a tool says is in the scene. The words are the tool's. */
export interface SeenObject {
    /** Our id, when the thing carries one. */
    inkId: string | null;
    name: string;
    kind: string;
    /** Where the tool keeps it, in the tool's own words. */
    where: string;
    /** Ours, and not as our last receipt left it. */
    editedByHand: boolean;
}

export interface State {
    /**
     * Over everything the tool holds, whatever was asked for and however little was listed. Our own `.inkquisitor/local`
     * is left out, so no command may write there: a half-done one would read as FAILED. So are the folders of version
     * control (`.git`): a checkpoint writes a mark there between the author's yes and the change (13.3).
     */
    stateSha256: Sha256;
    unsaved: boolean;
    busy: 'NO' | 'COMPILING' | 'PLAYING' | 'DIALOG_OPEN';
    objects: readonly SeenObject[];
    truncated: boolean;
}

export interface Change {
    op: 'CREATE' | 'UPDATE' | 'REMOVE';
    inkId: string;
    where: string;
    fields: readonly string[];
    editedByHand: boolean;
}

export interface DryRun {
    stateSha256: Sha256;
    /** What the catalogue says, and what this look added. Never less. */
    effects: readonly Effect[];
    changes: readonly Change[];
    /** Every project file the change would write. The file an open scene is saved in is one of them, so that the checkpoint holds it. */
    writes: readonly ProjectPath[];
    truncated: boolean;
}

/** One use. The broker makes it from an approval; the adapter refuses any mismatch (`capabilityProblem`). */
export interface Capability {
    callId: string;
    instanceId: string;
    commandSha256: Sha256;
    stateSha256: Sha256;
    checkpointId: string | null;
    effects: readonly Effect[];
    writes: readonly ProjectPath[];
    /** ISO-8601, UTC. */
    expiresAt: string;
    mac: string;
}

export type Retry = 'SAFE' | 'AFTER_FIX' | 'NEVER';

/**
 * Every way a tool call can be refused, and what to do about it. SAFE: the same call may be sent again. AFTER_FIX: a
 * person, or a new plan, has to change something first. NEVER: the same call would fail the same way.
 */
export const ADAPTER_ERRORS = {
    NOT_INSTALLED: 'AFTER_FIX',
    VERSION_UNSUPPORTED: 'AFTER_FIX',
    BRIDGE_MISSING: 'AFTER_FIX',
    BRIDGE_VERSION: 'AFTER_FIX',
    TOOL_LIST_CHANGED: 'AFTER_FIX',
    AUTH_REFUSED: 'AFTER_FIX',
    NOT_CONNECTED: 'SAFE',
    PROJECT_MISMATCH: 'AFTER_FIX',
    BUSY: 'SAFE',
    UNSAVED_WORK: 'AFTER_FIX',
    STATE_CHANGED: 'AFTER_FIX',
    EDITED_BY_HAND: 'AFTER_FIX',
    INVALID_ARGS: 'NEVER',
    PATH_REFUSED: 'NEVER',
    CAPABILITY_REFUSED: 'NEVER',
    CHECKPOINT_REQUIRED: 'AFTER_FIX',
    UNSUPPORTED_COMMAND: 'NEVER',
    TOO_LARGE: 'NEVER',
    TOOL_ERROR: 'NEVER',
    COMPILE_FAILED: 'AFTER_FIX',
    TIMEOUT_BEFORE_START: 'SAFE',
    ABORTED_BEFORE_START: 'SAFE',
    NO_TESTS_RAN: 'AFTER_FIX',
    ROLLBACK_CONFLICT: 'AFTER_FIX',
} as const satisfies Readonly<Record<string, Retry>>;
export type AdapterErrorCode = keyof typeof ADAPTER_ERRORS;

export interface AdapterError {
    code: AdapterErrorCode;
    /** Untrusted and bounded. */
    detail?: string;
    retry: Retry;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: AdapterError };

/** Pictures, reports and measurements in our own job folder, never in the project. Untrusted. */
export interface Output {
    kind: 'PICTURE' | 'REPORT' | 'LOG' | 'MODEL';
    /** Its path inside the call's job folder. */
    jobPath: string;
    sha256: Sha256;
    bytes: number;
}

export interface Applied {
    changes: readonly Change[];
    /** Each project file written, with its hash now, or null for one that is gone. */
    wrote: readonly { path: ProjectPath; sha256: Sha256 | null }[];
    outputs: readonly Output[];
    stateSha256: Sha256;
}

export interface Observed {
    outputs: readonly Output[];
    stateSha256: Sha256;
    truncated: boolean;
}

export const UNKNOWN_REASONS = ['CONNECTION_LOST', 'TIMEOUT', 'EDITOR_EXITED', 'APP_RESTARTED', 'BAD_ANSWER'] as const;
export type UnknownReason = (typeof UNKNOWN_REASONS)[number];

export type ApplyOutcome =
    | { outcome: 'EXECUTED'; value: Applied }
    | { outcome: 'PARTIAL'; value: Applied; error: AdapterError }
    | { outcome: 'FAILED'; error: AdapterError }
    | { outcome: 'UNKNOWN'; reason: UnknownReason };

export interface ReadBack {
    verdict: 'MATCHED' | 'MISMATCHED' | 'NOT_ASSESSED';
    checked: number;
    expected: number;
    differences: readonly Change[];
    stateSha256: Sha256;
}

export interface EditorAdapter {
    readonly tool: Tool;
    discover(signal: AbortSignal): Promise<readonly Installation[]>;
    connect(target: { installation: Installation; projectRoot: string }, o: CallOptions): Promise<Result<Session>>;
    read(s: Session, q: { inkIds?: readonly string[]; limit: number }, o: CallOptions): Promise<Result<State>>;
    /** Runs a command whose effects are exactly READ: no plan, no approval, no checkpoint. Any other is CAPABILITY_REFUSED. */
    observe(s: Session, c: Command, o: CallOptions): Promise<Result<Observed>>;
    dryRun(s: Session, c: Command, o: CallOptions): Promise<Result<DryRun>>;
    apply(s: Session, c: Command, cap: Capability, o: CallOptions): Promise<ApplyOutcome>;
    readBack(s: Session, c: Command, o: CallOptions): Promise<Result<ReadBack>>;
    /** Asks the open editor to let go of files, and then to load them again. The checkpoint store swaps the files. */
    rollback(s: Session, step: { phase: 'RELEASE' | 'RELOAD'; paths: readonly ProjectPath[] }, o: CallOptions): Promise<Result<State>>;
}

/** The longest `detail` kept. */
export const ERROR_DETAIL_MAX_CHARS = 500;

/** An error with its retry rule from the table. Never put a person's words or a path in `detail`. */
export function adapterError(code: AdapterErrorCode, detail?: string): AdapterError {
    return { code, retry: ADAPTER_ERRORS[code], ...(detail === undefined ? {} : { detail: detail.slice(0, ERROR_DETAIL_MAX_CHARS) }) };
}
export const refused = (code: AdapterErrorCode, detail?: string): { ok: false; error: AdapterError } => ({ ok: false, error: adapterError(code, detail) });

/** Rule 2: what a call of UNKNOWN outcome was, by a read-back made after it and the state hash from before it. */
export function settleUnknown(stateBefore: Sha256, back: ReadBack): 'EXECUTED' | 'FAILED' | 'ASK_AUTHOR' {
    if (back.verdict === 'MATCHED') return 'EXECUTED';
    if (back.verdict === 'MISMATCHED' && back.stateSha256 === stateBefore) return 'FAILED';
    return 'ASK_AUTHOR';
}

/** Rule 4: the verdict of a read-back, from its own figures. */
export function verdictOf(checked: number, expected: number, differences: readonly Change[]): ReadBack['verdict'] {
    if (checked === 0) return 'NOT_ASSESSED';
    return checked === expected && differences.length === 0 ? 'MATCHED' : 'MISMATCHED';
}

// --- What a tool answers, read strictly. A member we do not know is a malformed answer. ---

/** Changes, and files, one answer may list. */
export const CHANGES_MAX = 10_000;
const OUTPUTS_MAX = 200;
const FIELDS_MAX = 200;

export const isSha256 = (text: unknown): text is Sha256 => typeof text === 'string' && /^[0-9a-f]{64}$/.test(text);
export const isProjectPath = (text: unknown): text is ProjectPath => projectPathProblem(text) === null;

export const sha256Schema = z.custom<Sha256>(isSha256, { message: 'not a SHA-256' });
export const projectPathSchema = z.custom<ProjectPath>(isProjectPath, { message: 'not a path inside a project' });
export const effectSchema = z.enum(EFFECT_IDS);

export const seenObjectSchema: z.ZodType<SeenObject> = z.strictObject({
    inkId: inkIdSchema.nullable(),
    name: z.string().max(256),
    kind: z.string().max(64),
    where: z.string().max(PROJECT_PATH_MAX_CHARS),
    editedByHand: z.boolean(),
});

export const stateSchema: z.ZodType<State> = z.strictObject({
    stateSha256: sha256Schema,
    unsaved: z.boolean(),
    busy: z.enum(['NO', 'COMPILING', 'PLAYING', 'DIALOG_OPEN']),
    objects: z.array(seenObjectSchema).max(SCENE_OBJECTS_MAX),
    truncated: z.boolean(),
});

export const changeSchema: z.ZodType<Change> = z.strictObject({
    op: z.enum(['CREATE', 'UPDATE', 'REMOVE']),
    inkId: inkIdSchema,
    where: z.string().max(PROJECT_PATH_MAX_CHARS),
    fields: z.array(z.string().max(64)).max(FIELDS_MAX),
    editedByHand: z.boolean(),
});

export const dryRunSchema: z.ZodType<DryRun> = z.strictObject({
    stateSha256: sha256Schema,
    effects: z.array(effectSchema).min(1).max(EFFECT_IDS.length),
    changes: z.array(changeSchema).max(CHANGES_MAX),
    writes: z.array(projectPathSchema).max(CHANGES_MAX),
    truncated: z.boolean(),
});

export const outputSchema: z.ZodType<Output> = z.strictObject({
    kind: z.enum(['PICTURE', 'REPORT', 'LOG', 'MODEL']),
    jobPath: projectPathSchema, // the same shape of path, from the job folder
    sha256: sha256Schema,
    bytes: z.int().min(0),
});

export const appliedSchema: z.ZodType<Applied> = z.strictObject({
    changes: z.array(changeSchema).max(CHANGES_MAX),
    wrote: z.array(z.strictObject({ path: projectPathSchema, sha256: sha256Schema.nullable() })).max(CHANGES_MAX),
    outputs: z.array(outputSchema).max(OUTPUTS_MAX),
    stateSha256: sha256Schema,
});

export const observedSchema: z.ZodType<Observed> = z.strictObject({
    outputs: z.array(outputSchema).max(OUTPUTS_MAX),
    stateSha256: sha256Schema,
    truncated: z.boolean(),
});

/** The verdict is worked out from the figures, never taken from the tool: a tool does not mark its own work. */
export const readBackSchema: z.ZodType<ReadBack> = z
    .strictObject({ checked: z.int().min(0), expected: z.int().min(0), differences: z.array(changeSchema).max(CHANGES_MAX), stateSha256: sha256Schema })
    .transform((r) => ({ ...r, verdict: verdictOf(r.checked, r.expected, r.differences) }));

/** What a tool's side says when it refuses. The retry rule is ours. */
export const refusalSchema: z.ZodType<AdapterError> = z
    .strictObject({ code: z.enum(Object.keys(ADAPTER_ERRORS) as [AdapterErrorCode, ...AdapterErrorCode[]]), detail: z.string().max(ERROR_DETAIL_MAX_CHARS).optional() })
    .transform((r) => adapterError(r.code, r.detail));

/**
 * One answer from a tool, as text: measured before it is read, then read through its schema. Null is a malformed one.
 * After a change either failure is UNKNOWN with BAD_ANSWER, and after a look it is TOO_LARGE or TOOL_ERROR.
 */
export function readAnswer<T>(text: string, schema: z.ZodType<T>, maxBytes: number): { ok: true; value: T } | { ok: false; why: 'TOO_LARGE' | 'MALFORMED' } {
    if (text.length > maxBytes || new TextEncoder().encode(text).length > maxBytes) return { ok: false, why: 'TOO_LARGE' };
    try {
        const read = schema.safeParse(JSON.parse(text));
        return read.success ? { ok: true, value: read.data } : { ok: false, why: 'MALFORMED' };
    } catch {
        return { ok: false, why: 'MALFORMED' };
    }
}
