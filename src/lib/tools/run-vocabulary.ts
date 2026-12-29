/**
 * THE WORDS OF A RUN (Phase 13.2, D77): the states, the reasons and the bounds of the run tables
 * (`prisma/schema/tools.prisma`), mirrored from their CHECKs. Client-safe: no Node built-in, no database.
 *
 * A CALL GOES THROUGH THESE, in order (`src/app-layer/usecases/agent-runs.ts` and `tool-call-steps.ts`):
 *
 *   PROPOSED   planned: its arguments, what it would change and the project's state are stored
 *   APPROVED   the author said yes to exactly that, for `APPROVAL_LIFETIME_MS`
 *   INTENDED   the yes is used, and this is committed BEFORE the tool is asked for anything
 *   EXECUTED   the tool said so AND it was read back; `verdict` says what the read-back found
 *   PARTIAL    some of it happened
 *   FAILED     nothing changed (the adapter promises it)
 *   UNKNOWN    nobody knows. Only a read-back, or the author who has looked, closes it
 *   REFUSED    it was never sent: `errorCode` says why
 *
 * Only EXECUTED with MATCHED is shown as done (`isDone`).
 */
import type { Effect } from './effects';

/** NOT_FOUND: it is not where it was (13.4). OFF is the author's own, whatever is found later. */
export const CONNECTION_STATES = ['FOUND', 'READY', 'NEEDS_REVIEW', 'UNSUPPORTED', 'NOT_FOUND', 'OFF'] as const;
export type ConnectionState = (typeof CONNECTION_STATES)[number];

export const LINK_STATES = ['LINKED', 'MISSING', 'MOVED', 'UNLINKED'] as const;
export type LinkState = (typeof LINK_STATES)[number];

export const DOCUMENT_KINDS = ['SPEC', 'LAYOUT'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const RUN_STATUSES = ['QUEUED', 'RUNNING', 'WAITING_APPROVAL', 'WAITING_TOOL', 'STOPPED', 'DONE', 'FAILED'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];
/** A run that is not over. One a project. */
export const LIVE_RUN_STATUSES = ['QUEUED', 'RUNNING', 'WAITING_APPROVAL', 'WAITING_TOOL'] as const satisfies readonly RunStatus[];
/** A run a worker holds: the only ones that need a heartbeat. One that waits for the author never goes stale. */
export const HELD_RUN_STATUSES = ['RUNNING', 'WAITING_TOOL'] as const satisfies readonly RunStatus[];

export const CALL_STATUSES = ['PROPOSED', 'APPROVED', 'REFUSED', 'INTENDED', 'EXECUTED', 'PARTIAL', 'FAILED', 'UNKNOWN'] as const;
export type CallStatus = (typeof CALL_STATUSES)[number];

export const VERDICTS = ['MATCHED', 'MISMATCHED', 'NOT_ASSESSED'] as const;
export type Verdict = (typeof VERDICTS)[number];

/** Why a run stopped. Later subphases add theirs; the database holds the shape, this list the words. */
export const RUN_STOP_REASONS = [
    'AUTHOR_STOPPED',
    'APPROVAL_REFUSED',
    'APPROVAL_EXPIRED',
    'STATE_CHANGED',
    'READ_BACK_FAILED',
    'CALL_UNKNOWN',
    'CALL_FAILED',
    'CHECKPOINT_FAILED',
    'CLAIM_EXPIRED',
    'NOT_PERMITTED',
    'BOOK_READ_ONLY',
    'HOST_STOPPED',
    // 13.3: something changed during the batch that its plan did not name.
    'UNDECLARED_WRITE',
] as const;
export type RunStopReason = (typeof RUN_STOP_REASONS)[number];

/** Why the engine routes refuse, each a 409. */
export const ENGINE_REFUSALS = ['RUN_IN_PROGRESS', 'FOLDER_LINKED_ELSEWHERE', 'FOLDER_MISSING', 'PLAN_CHANGED', 'APPROVAL_EXPIRED', 'CALL_UNSETTLED', 'ROLLBACK_PENDING', 'ROLLBACK_CONFLICT', 'NOTHING_TO_ROLL_BACK'] as const;
export type EngineRefusal = (typeof ENGINE_REFUSALS)[number];

/** What stops a plan before the author is asked, beside the adapter's own codes (`ADAPTER_ERRORS`). */
export const ENGINE_NOT_CHECKED = 'ENGINE_NOT_CHECKED';
/** The run has made as many calls as it may (`maxCalls`). */
export const CALLS_SPENT = 'CALLS_SPENT';

export const APPROVAL_DECISIONS = ['APPROVED', 'REFUSED'] as const;
export type ApprovalDecision = (typeof APPROVAL_DECISIONS)[number];

/**
 * How long a yes lasts (the owner's figure, 2026-12-29: the copy a large project needs first may itself take longer than
 * a quarter of an hour). There is no "always", and a project that changed meanwhile is asked about again however young
 * the yes is.
 */
export const APPROVAL_LIFETIME_MS = 60 * 60_000;
/** A held run with no sign of life for this long is over. The host beats on a timer of its own, so a slow render is not. */
export const STALE_RUN_MS = 2 * 60_000;
export const RUN_HEARTBEAT_MS = 20_000;

/** A run's own bounds, stored with it. The loop of 13.5 asks for its own. */
export const RUN_CALLS_MAX = 100;
export const RUN_MINUTES_MAX = 120;

/** Rows a page reads at most; each list asks for one more and says when it was cut. */
export const PROJECT_LINKS_LISTED_MAX = 50;
export const RUNS_LISTED_MAX = 50;

/** What one read of a run holds of its calls' arguments, plans and answers, as stored, newest first. The newest is always whole. */
export const RUN_DETAIL_BYTES_MAX = 12 * 1_024 * 1_024;

export const ROOT_PATH_MAX_CHARS = 1_024;
export const RUN_GOAL_MAX = 4_000;
/** The arguments, the plan or the answer of one call, as stored. */
export const TOOL_JSON_MAX_CHARS = 4 * 1_024 * 1_024;

// ─── The copy before a batch, and going back to it (13.3) ──────────

export const CHECKPOINT_KINDS = ['BATCH', 'UNDO'] as const;
export type CheckpointKind = (typeof CHECKPOINT_KINDS)[number];
export const VCS_KINDS = ['NONE', 'GIT', 'PERFORCE', 'OTHER'] as const;
/** ASKED and APPROVED wait for the host. RUNNING moves files. UNFINISHED was cut off, and nothing else is done to the project first. */
export const ROLLBACK_STATES = ['ASKED', 'SHOWN', 'APPROVED', 'RUNNING', 'UNFINISHED', 'REFUSED', 'DONE'] as const;
export type RollbackState = (typeof ROLLBACK_STATES)[number];
/** The author's yes stands, or files are being moved: no run starts on the project. One a project (a partial unique index). */
export const OPEN_ROLLBACK_STATES = ['APPROVED', 'RUNNING', 'UNFINISHED'] as const satisfies readonly RollbackState[];
/** While it is one of these, the page asks how it stands. */
export const isMovingRollback = (state: string | null | undefined): boolean => state === 'ASKED' || state === 'APPROVED' || state === 'RUNNING';

/** The copies of one run a page reads, newest first. */
export const CHECKPOINTS_LISTED_MAX = 20;
/** The names of files one row holds, and one answer names. What is past it is counted. */
export const FILES_NAMED_MAX = 1_000;
export const FILES_NAMED_CHARS_MAX = 100_000;

/**
 * The most a copy may hold under a yes to `bytes`: a project grows a little between the plan and the copy. The page shows
 * this figure, so it is what the author says yes to.
 */
export const checkpointAtMost = (bytes: number): number => bytes + Math.max(64 * 1_024 ** 2, Math.ceil(bytes / 10));

export const isLiveRun = (status: string): boolean => (LIVE_RUN_STATUSES as readonly string[]).includes(status);
export const isHeldRun = (status: string): boolean => (HELD_RUN_STATUSES as readonly string[]).includes(status);

/** The one meaning of "done". Everything else is said in its own words. */
export const isDone = (call: { status: string; verdict: string | null }): boolean => call.status === 'EXECUTED' && call.verdict === 'MATCHED';

/** A call that changed, or may have changed, something nobody has accounted for. No other change starts on that project. */
export const isUnsettled = (call: { status: string; settledAt: Date | string | null }): boolean => call.status === 'INTENDED' || (call.status === 'UNKNOWN' && call.settledAt === null);

/** What an approval for one run may cover: BUILD, and nothing with it. */
export const mayHoldForRun = (effects: readonly Effect[] | readonly string[]): boolean => effects.length === 1 && effects[0] === 'BUILD';
