/**
 * The closed lists of the research agent (Phase 2.6, decision D9), client-safe:
 * no imports.
 *
 *   DEPTH_BUDGETS      what each depth lets a run do: searches, page fetches,
 *                      requests of the gather turn, a soft spend cap, findings
 *   RESEARCH_OUTCOMES  how a run ended; mirrored by the CHECK
 *                      `ResearchRun_outcome_known` in the 2.6 migration
 *   FINDING_REFUSALS   why code refused a finding the agent drafted
 *   FIT_REFUSALS       why code refused a proposal the agent made
 *   PROGRESS_PHASES    where a run is, as its progress stream says
 */

export const RESEARCH_DEPTHS = ['QUICK', 'STANDARD', 'THOROUGH'] as const;
export type ResearchDepth = (typeof RESEARCH_DEPTHS)[number];

export interface DepthBudget {
    /** Web searches across the gather turn (the tool's `max_uses`; the API enforces it across continuations). */
    readonly searches: number;
    /** Pages fetched across the gather turn (the fetch tool's `max_uses`). */
    readonly fetches: number;
    /** Requests of the gather turn: the first and its `pause_turn` continuations. */
    readonly requests: number;
    /**
     * A SOFT spend cap for the gather turn, micro-dollars: no further request
     * is sent once the turn has cost this much. The monthly ceiling is the
     * hard gate (every request reserves its worst case against it).
     */
    readonly gatherSpendMicroUsd: number;
    /** Findings kept at most. */
    readonly findings: number;
}

/**
 * The step and spend budget each depth sets (the roadmap's "a depth that sets
 * the step and spend budget"). Quick answers one narrow question from a few
 * pages; thorough reads widely. A change here is a product decision a review
 * reads.
 */
export const DEPTH_BUDGETS: Readonly<Record<ResearchDepth, DepthBudget>> = {
    QUICK: { searches: 3, fetches: 4, requests: 2, gatherSpendMicroUsd: 400_000, findings: 6 },
    STANDARD: { searches: 6, fetches: 8, requests: 4, gatherSpendMicroUsd: 1_000_000, findings: 10 },
    THOROUGH: { searches: 12, fetches: 16, requests: 6, gatherSpendMicroUsd: 2_500_000, findings: 16 },
};

/**
 * Queries and fetch URLs a run lists at most (decision D15; the CHECK
 * `ResearchEgress_shape`). The deepest depth allows 28 tool uses; a model that
 * keeps asking past its caps is still listed up to here, and the rest are
 * counted (`egressUnlisted`) and said, never silently dropped.
 */
export const RESEARCH_EGRESS_PER_RUN_MAX = 100;

/** Scope elements a brief names at most (the CHECK `ResearchBrief_scope_bounded`); the brief form's picker stops there too. */
export const SCOPE_ELEMENTS_MAX = 12;
/** Manuscript chapters and scenes a brief names at most (Phase 5.1; the CHECK `ResearchBrief_manuscript_scope_bounded`). */
export const SCOPE_CHAPTERS_MAX = 8;
export const SCOPE_SCENES_MAX = 12;

/** A finished run has something to show: findings, proposals, or (D15) the queries and URLs it sent. */
export function runHasResults(m: { findingsKept: number; proposalsKept: number; egressListed: number; egressUnlisted: number }): boolean {
    return m.findingsKept > 0 || m.proposalsKept > 0 || m.egressListed > 0 || m.egressUnlisted > 0;
}

/** The tools whose inputs leave the product, as a run's egress list names them. */
export const EGRESS_TOOLS = ['web_search', 'web_fetch'] as const;
export type EgressTool = (typeof EGRESS_TOOLS)[number];

/** Each fetched page's text is cut at this many tokens by the fetch tool itself (`max_content_tokens`). */
export const FETCH_MAX_CONTENT_TOKENS = 8_000;

export const BRIEF_STATUSES = ['READY', 'QUEUED', 'RUNNING', 'DONE', 'FAILED', 'REFUSED'] as const;
export type ResearchBriefStatus = (typeof BRIEF_STATUSES)[number];

export const RUN_STATUSES = ['QUEUED', 'RUNNING', 'DONE', 'FAILED', 'REFUSED'] as const;
export type ResearchRunStatus = (typeof RUN_STATUSES)[number];

/**
 * How a run ended (`ResearchRun.outcome`).
 *
 *   OK                       DONE: at least one verified finding is stored (proposals or none)
 *   NO_SOURCES               DONE: nothing could be read — no page came back as text and no file is attached
 *   NO_FINDINGS              DONE: sources were read and the agent drafted no claim from them
 *   ALL_REFUSED              DONE: claims were drafted and code refused every one (an unverifiable quote, an unsourced sentence, …)
 *   BUDGET_SPENT             DONE: the depth's budget was spent before anything could be read
 *   GUARD_REFUSED            FAILED: 2.1's guard refused a call or withheld its answer
 *   QUERY_REFUSED            FAILED: a search query or fetch URL quoted the book's stored text; the run stopped (the egress tripwire)
 *   TIMEOUT                  FAILED: a call passed its tier's deadline
 *   ABORTED                  FAILED: the run was cancelled
 *   PROVIDER_FAILURE         FAILED: the provider failed or declined
 *   INVALID_OUTPUT           FAILED: a structured answer was invalid after 2.1's one repair, cut off or empty
 *   KILL_SWITCH              FAILED: `AI_DISABLED=1`; nothing more was sent
 *   WORKSPACE_CEILING        FAILED: the workspace's monthly ceiling; nothing more was sent
 *   PROMPT_INVALID           FAILED: 2.1 refused to build a prompt (a programming error)
 *   CLAIM_EXPIRED            FAILED: the worker running it died; a later read found the claim stale
 *   INTERNAL                 FAILED: something else broke in the worker (logged)
 *   AI_UNAVAILABLE           REFUSED: no model call can be made under this deployment's configuration
 *   RESEARCH_NOT_EVALUATED   REFUSED: the research prompts have no evaluation record this deployment accepts (D11)
 *   BRIEF_QUOTES_BIBLE       REFUSED: the brief's question, purpose or a URL quotes the book's stored text (D9)
 *   REQUESTER_NOT_PERMITTED  REFUSED: the person who dispatched it may no longer edit the bible
 *   BOOK_DELETED             REFUSED: the book was deleted after the run was dispatched (A-38)
 *
 * Every FAILED and REFUSED run may be run again (a new run of the brief).
 */
export const RESEARCH_OUTCOMES = [
    'OK',
    'NO_SOURCES',
    'NO_FINDINGS',
    'ALL_REFUSED',
    'BUDGET_SPENT',
    'GUARD_REFUSED',
    'QUERY_REFUSED',
    'TIMEOUT',
    'ABORTED',
    'PROVIDER_FAILURE',
    'INVALID_OUTPUT',
    'KILL_SWITCH',
    'WORKSPACE_CEILING',
    'PROMPT_INVALID',
    'CLAIM_EXPIRED',
    'INTERNAL',
    'AI_UNAVAILABLE',
    'RESEARCH_NOT_EVALUATED',
    'BRIEF_QUOTES_BIBLE',
    'REQUESTER_NOT_PERMITTED',
    'BOOK_DELETED',
] as const;
export type ResearchOutcome = (typeof RESEARCH_OUTCOMES)[number];

/** The outcomes that end a run DONE: it ran to the end; zero findings is a named reason, never "complete" (rule 6). */
export const DONE_OUTCOMES: readonly ResearchOutcome[] = ['OK', 'NO_SOURCES', 'NO_FINDINGS', 'ALL_REFUSED', 'BUDGET_SPENT'];
/** The outcomes that end a run REFUSED: nothing was sent. */
export const REFUSED_OUTCOMES: readonly ResearchOutcome[] = ['AI_UNAVAILABLE', 'RESEARCH_NOT_EVALUATED', 'BRIEF_QUOTES_BIBLE', 'REQUESTER_NOT_PERMITTED', 'BOOK_DELETED'];

export function statusOfOutcome(outcome: ResearchOutcome): Exclude<ResearchRunStatus, 'QUEUED' | 'RUNNING'> {
    if (DONE_OUTCOMES.includes(outcome)) return 'DONE';
    if (REFUSED_OUTCOMES.includes(outcome)) return 'REFUSED';
    return 'FAILED';
}

/** A RUNNING run older than this is a claim whose worker died; it reads as FAILED CLAIM_EXPIRED. */
export const STALE_RUN_MS = 30 * 60_000;

/** How a run reads: its stored state, except a stale RUNNING (or long-QUEUED) one, which nothing will finish. */
export function effectiveRunState(
    run: { status: ResearchRunStatus; outcome: string | null; startedAt: Date | null; createdAt: Date },
    now: number = Date.now(),
): { status: ResearchRunStatus; outcome: ResearchOutcome | null } {
    const since = (run.startedAt ?? run.createdAt).getTime();
    if ((run.status === 'RUNNING' || run.status === 'QUEUED') && now - since >= STALE_RUN_MS) return { status: 'FAILED', outcome: 'CLAIM_EXPIRED' };
    return { status: run.status, outcome: (run.outcome as ResearchOutcome | null) ?? null };
}

export const CONFIDENCES = ['LOW', 'MEDIUM', 'HIGH'] as const;
export type ResearchConfidence = (typeof CONFIDENCES)[number];

/** Phase 5.1 adds SCENE_NOTE: a note on a manuscript scene of the brief's chapters or scenes (never its prose, D3). */
export const RESEARCH_OPS = ['ADD', 'UPDATE', 'NEW_ELEMENT', 'SCENE_NOTE'] as const;
export type ResearchOp = (typeof RESEARCH_OPS)[number];

/** What a stored proposal warns the author of (D14): its text addresses the product itself. */
export const RESEARCH_PROPOSAL_FLAGS = ['POSSIBLE_INSTRUCTION'] as const;
export type ResearchProposalFlag = (typeof RESEARCH_PROPOSAL_FLAGS)[number];

/**
 * Why code refused a drafted finding (first failure wins):
 *
 *   MALFORMED              the item did not parse against the output schema
 *   CLAIM_EMPTY            the claim (or the summary) sanitises to nothing
 *   CITES_NO_SOURCE        no citation at all (rule 2)
 *   CITES_UNKNOWN_SOURCE   a citation names a source the run did not read
 *   QUOTE_TOO_SHORT        a quote under the minimum, which could match anywhere
 *   QUOTE_NOT_IN_SOURCE    a quote that does not appear in the source's retrieved text (unverifiable)
 *   QUOTE_FLAGGED          a quote that carries an instruction to the model (the guard flags it): no evidence
 *   CLAIM_UNSOURCED        a sentence of the claim the cited sources do not support
 *   SUMMARY_UNSOURCED      a sentence of the summary the cited sources do not support
 *   COPIES_INJECTED_TEXT   markup, a script scheme, a URL the sources do not give, or text the guard flags
 *   DUPLICATE_CLAIM        the same claim twice in one answer
 *   OVER_LIMIT             past the depth's number of findings
 */
export const FINDING_REFUSALS = [
    'MALFORMED',
    'CLAIM_EMPTY',
    'CITES_NO_SOURCE',
    'CITES_UNKNOWN_SOURCE',
    'QUOTE_TOO_SHORT',
    'QUOTE_NOT_IN_SOURCE',
    'QUOTE_FLAGGED',
    'CLAIM_UNSOURCED',
    'SUMMARY_UNSOURCED',
    'COPIES_INJECTED_TEXT',
    'DUPLICATE_CLAIM',
    'OVER_LIMIT',
] as const;
export type FindingRefusal = (typeof FINDING_REFUSALS)[number];

/**
 * Why code refused a proposal of the fit step (first failure wins):
 *
 *   MALFORMED              the item did not parse against the output schema
 *   CITES_NO_FINDING       no finding cited (rule 2)
 *   CITES_UNKNOWN_FINDING  a finding this run did not keep
 *   TARGETS_OUTSIDE_SCOPE  an element that is not a scope element or a related one (or outside the book);
 *                          an UPDATE of a related element (its values were never shown)
 *   FIELD_NOT_IN_TEMPLATE  a field the element's template lacks
 *   DUPLICATE_TARGET       a second proposal for one field
 *   ADD_INTO_FILLED_FIELD  ADD where the field holds a value
 *   UPDATE_OF_EMPTY_FIELD  UPDATE where the field is empty
 *   VALUE_MISSING          no value, or one that sanitises to nothing
 *   VALUE_INVALID          a value the field's type refuses
 *   TYPE_NOT_SUPPORTED     a number or condition field (12.3): research proposes neither; the author sets one
 *   CHANGES_NOTHING        an UPDATE to the value the field holds
 *   UNSOURCED_SENTENCE     a sentence the cited findings (and, for an UPDATE, the stored value) do not support
 *   WRITES_PROSE           quoted speech the findings do not hold: a scene or dialogue (D3)
 *   COPIES_INJECTED_TEXT   markup, a script scheme, a URL the findings do not give, or text the guard flags
 *   RATIONALE_MISSING      no reason given for how the findings bear on it
 *   KIND_NOT_PROPOSABLE    a new element of a kind that cannot be proposed (CUSTOM)
 *   NAME_INVALID           a new element's name empty or too long once sanitised
 *   NAME_NOT_IN_FINDINGS   a new element no cited finding names
 *   ELEMENT_EXISTS         a new element the book already holds, by name
 *   DUPLICATE_NEW_ELEMENT  a second proposal of one new element
 *   NO_FIT_UNKNOWN_FINDING a "no fit" naming a finding this run did not keep
 *   NOTE_TOO_LONG          a scene note past its bound once sanitised (Phase 5.1)
 */
export const FIT_REFUSALS = [
    'MALFORMED',
    'CITES_NO_FINDING',
    'CITES_UNKNOWN_FINDING',
    'TARGETS_OUTSIDE_SCOPE',
    'FIELD_NOT_IN_TEMPLATE',
    'DUPLICATE_TARGET',
    'ADD_INTO_FILLED_FIELD',
    'UPDATE_OF_EMPTY_FIELD',
    'VALUE_MISSING',
    'VALUE_INVALID',
    'TYPE_NOT_SUPPORTED',
    'CHANGES_NOTHING',
    'UNSOURCED_SENTENCE',
    'WRITES_PROSE',
    'COPIES_INJECTED_TEXT',
    'RATIONALE_MISSING',
    'KIND_NOT_PROPOSABLE',
    'NAME_INVALID',
    'NAME_NOT_IN_FINDINGS',
    'ELEMENT_EXISTS',
    'DUPLICATE_NEW_ELEMENT',
    'NO_FIT_UNKNOWN_FINDING',
    'NOTE_TOO_LONG',
] as const;
export type FitRefusal = (typeof FIT_REFUSALS)[number];

/** Where a run is, as the progress stream reports it (counts beside it, never text). */
export const PROGRESS_PHASES = ['queued', 'searching', 'reading', 'drafting_findings', 'fitting', 'saving', 'finished'] as const;
export type ProgressPhase = (typeof PROGRESS_PHASES)[number];

export interface RunProgress {
    readonly phase: ProgressPhase;
    readonly searches: number;
    readonly fetches: number;
    readonly sources: number;
    readonly findings: number;
    readonly proposals: number;
}

export const EMPTY_PROGRESS: RunProgress = { phase: 'queued', searches: 0, fetches: 0, sources: 0, findings: 0, proposals: 0 };

/**
 * Why a decision on a research proposal (or keeping a finding) was refused, as
 * `details.reason` (the page words each from `research.errors`).
 */
export const RESEARCH_DECISION_REFUSALS = [
    'PROPOSAL_DECIDED',
    'VERSION_CONFLICT',
    'PROPOSAL_OUTDATED',
    'PROPOSAL_STALE',
    'EDIT_NOT_ALLOWED',
    'EDIT_CHANGES_NOTHING',
    'ELEMENT_EXISTS',
    'FINDING_KEPT',
    'NOTE_FULL',
] as const;

/** Why writing or running a brief was refused, as `details.reason`. */
export const BRIEF_REFUSALS = [
    'BRIEF_EMPTY',
    'BRIEF_QUOTES_BIBLE',
    'SCOPE_ELEMENT_NOT_IN_BOOK',
    'SCOPE_CHAPTER_NOT_IN_BOOK',
    'SCOPE_SCENE_NOT_IN_BOOK',
    // One of a game's own entries in the scope (12.4: `assertStoryKindsOnly`), until 12.10 judges research over a game.
    'NOT_FOR_GAMES_YET',
    'URL_INVALID',
    'RUN_IN_PROGRESS',
    // The workspace's long-job bound (A-67: `assertLongJobRoom`), which a run's dispatch asks too.
    'LONG_JOBS_IN_FLIGHT',
    'SOURCE_TYPE',
    'SOURCE_NOT_TEXT',
    'SOURCE_EMPTY',
    // A PDF, DOCX or EPUB the source library's reader refused (issue #41 item 4), and a text file past 1 MiB.
    'SOURCE_NO_TEXT_LAYER',
    'SOURCE_ENCRYPTED',
    'SOURCE_ARCHIVE_REFUSED',
    'SOURCE_XML_REFUSED',
    'SOURCE_PARSE_FAILED',
    'SOURCE_PARSE_TIMEOUT',
    // Every reader of the process busy (a 429 with Retry-After): nothing was read, and the same file may be sent again.
    'SOURCE_READER_BUSY',
    'SOURCE_TOO_LONG',
    'SOURCE_TOO_LARGE',
    'BODY_TOO_LARGE',
    // A body that ended before its declared length (cut on its way: readBoundedBytes).
    'BODY_INCOMPLETE',
    // An admitted upload whose body fell behind its pace (`uploadReadPace`, upload-admission.ts).
    'UPLOAD_TOO_SLOW',
    'SOURCES_FULL',
    'UPLOAD_INFECTED',
    'SCAN_UNAVAILABLE',
    'AI_UNAVAILABLE',
    'RESEARCH_NOT_EVALUATED',
] as const;
