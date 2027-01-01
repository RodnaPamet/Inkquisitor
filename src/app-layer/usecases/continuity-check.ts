/**
 * ONE NIGHT'S CONTINUITY CHECK OF ONE BOOK (Phase 4.2, D28): the body of the
 * `continuity-check` job. The worker hands it `{ workspaceId, runId }`; nothing
 * else crosses Redis. The nightly dispatcher (`continuity-dispatch.ts`) queued
 * it because the book CHANGED since its last complete check.
 *
 *   1. LOOK     the run must be QUEUED; a deleted book ends it SKIPPED. The check
 *               runs as the workspace's longest-standing OWNER (else EDITOR):
 *               none ends it SKIPPED NO_ACTOR, nothing sent.
 *   2. CLAIM    QUEUED → RUNNING. Read the book's live facts (`ContinuityFactRepository`,
 *               bounded) and its story order (D25, the clock). Sweep the stale flags
 *               a save has already cleared (written CLEARED).
 *   3. RULES    every pair a rule calls contradictory (`continuity/rules.ts`), not
 *               already proposed, PROPOSED with basis RULE and its kind, under the
 *               book's fact lock. Free: rules run whatever the model's state.
 *   4. DEEP     the pass (`night-plan.ts`): the subjects with a fact new since the
 *               last complete pass, from the cursor, at most
 *               `CONTINUITY_CALLS_PER_NIGHT` deep calls a night, each inside the
 *               per-call cost budget (ENFORCED). Before each: the kill switch, a
 *               deployment that can make no call, or no evaluation record it
 *               accepts (D11) stops the night resumably; the model-call minute is
 *               waited out (never an uncharged call). The workspace's NIGHTLY
 *               SHARE of the month (D28 addendum) is checked with the call's
 *               worst case (NIGHTLY_CAP: resumable, the book waits for the next
 *               night), and again by the ledger as the call reserves. 2.1 checks the monthly
 *               ceiling: CEILING stops the night RESUMABLY and counts as no
 *               failure (the D27 addendum's rule). Each call's pairs are checked
 *               (`validateContinuityPairs`) and PROPOSED with basis DEEP; its cost
 *               is counted in a transaction of its own; the cursor moves past the
 *               subjects it covered, so a stop — or an unexpected error — keeps
 *               every page done, and an oversized subject's selection is explained
 *               in the same transaction. That selection is the typed selector's
 *               (`history-select.ts`), and what its new facts and their witnesses
 *               leave of the call is filled BY MEANING: the older facts closest to
 *               the new ones, from the vectors already stored
 *               (`continuity-similarity.ts`), read once a night for the subjects
 *               about to be sent. Where they cannot all be read it is filled newest
 *               first, as before 1 January 2027. A page that
 *               fails in a way it will fail every night (over the per-call budget,
 *               an answer never valid) is passed over after
 *               `CONTINUITY_PAGE_FAILURES_MAX` such nights in a row (4.H-a, #62
 *               item 3): its subjects counted on the check and shown on the page.
 *   5. FINISH   all subjects done: the pass is complete (`coveredThrough` = its
 *               target). Subjects left: DONE PAGED, the next night goes on from
 *               the cursor. Audit last.
 *
 * PASSED-OVER SUBJECTS ARE REMEMBERED (4.H-b, D32): a subject parked or
 * refused by the guard is stored on the check (`passedOver`, bounded by
 * `CONTINUITY_PASSED_OVER_MAX`; past it `passedOverCut`), retried in the next
 * pass whether or not it changed (its facts all new to that pass: the coverage
 * that stood when it was passed over is not stored), and removed once a page covering it succeeds;
 * the Continuity page counts the outstanding and is never complete over one.
 *
 * THE DRAFT, WHEN THE AUTHOR ASKS (D35 addendum A, owner decision 2026-11-27):
 * a book whose continuity settings turn `deepReadsDraft` on also shows each
 * subject's live DRAFT facts (SCENE_TEXT, at most
 * `CONTINUITY_DRAFT_FACTS_PER_SUBJECT_MAX` a subject, the newest) beside its
 * bible facts, in the call's "draft-facts" block (the manuscript's claims, not
 * canon). A pair of two draft facts is refused (DRAFT_PAIR); a draft fact paired
 * with a BIBLE fact (an element's or a relation's version) is raised as a draft
 * mismatch — basis DRAFT, naming this run (`checkRunId`), the same table and the
 * same three choices as the draft reading's rules; paired with anything else (a
 * source fact, an explanation) it is refused (DRAFT_NOT_BIBLE). The rules are
 * not run on draft facts here (the draft reading runs them). The calls are this
 * check's: its purpose, its half of the night's share (addendum B). Off, the
 * check reads, sends and raises exactly what it did before.
 *
 * NOTHING IS RESOLVED (rule 1): every finding is a proposal the author decides
 * on the Continuity page, shown with both facts and their sources.
 */
import type { Prisma } from '@prisma/client';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { BibleElementRepository } from '@/app-layer/repositories/bible.repository';
import { BookRepository } from '@/app-layer/repositories/book.repository';
import {
    ContinuityCheckRepository,
    ContinuityFactRepository,
    ContinuityRunRepository,
    ContinuitySelectionRepository,
    ContinuitySettingsRepository,
    placedElementsOf,
    type SelectionPairInsert,
    type SelectionSubjectInsert,
    StaleFlagRepository,
    type CheckDraftFactRow,
    type CheckFactRow,
    type ContinuityRunRow,
} from '@/app-layer/repositories/continuity.repository';
import { DraftMismatchRepository, SceneDraftReadRepository } from '@/app-layer/repositories/draft-facts.repository';
import { FactProposalRepository } from '@/app-layer/repositories/fact-layer.repository';
import { MembershipRepository } from '@/app-layer/repositories/membership.repository';
import { BibleFactRepository } from '@/app-layer/repositories/source.repository';
import { WorkspaceRepository } from '@/app-layer/repositories/workspace.repository';
import { skippedDeletedWorkspace, type DeletedWorkspaceSkip } from '@/app-layer/jobs/workspace-isolation';
import { getEmbeddingProvider, type EmbeddingProvider } from '@/lib/ai/embeddings';
import type { AuthorDataBlock } from '@/lib/ai/prompt';
import { continuityCallWorstCase } from '@/lib/continuity/cost';
import { defaultContinuityChecker, NIGHTLY_SHARE_REFUSED, type ContinuityChecker } from '@/lib/continuity/model-seam';
import { planNight, subjectOrderKey, type NightPlan, type PlannedFact } from '@/lib/continuity/night-plan';
import { selectHistoryWithin, type selectHistory, type HistorySelection, type SelectableFact } from '@/lib/continuity/history-select';
import { CONTINUITY_CALL_COST_BUDGET_MICRO_USD, CONTINUITY_PROMPT_VERSION, continuityBlocks, type CheckedDraftFactLine, type CheckedFactLine } from '@/lib/continuity/prompt';
import { continuityGate, type ContinuityGateVerdict } from '@/lib/continuity/record-gate';
import { detectRuleContradictions, type RuleFact } from '@/lib/continuity/rules';
import { NO_ORDER, storyClock, type StoryClock } from '@/lib/continuity/story-clock';
import { validateContinuityPairs } from '@/lib/continuity/validate';
import {
    CLOCK_ELEMENTS_MAX,
    CONTINUITY_CALLS_PER_NIGHT,
    CONTINUITY_FACTS_PER_CALL_MAX,
    CONTINUITY_FACTS_PER_CALL_MIN,
    CONTINUITY_DRAFT_FACTS_PER_SUBJECT_MAX,
    CONTINUITY_DRAFT_FACTS_READ_MAX,
    CONTINUITY_FACTS_READ_MAX,
    CONTINUITY_LIST_MAX,
    CONTINUITY_PASS_SETTLE_MS,
    continuityNightKey,
    CONTINUITY_PAGE_FAILURES_MAX,
    CONTINUITY_PASSED_OVER_MAX,
    CONTINUITY_PROPOSALS_PER_RUN_MAX,
    SELECTION_PAIRS_PER_RUN_MAX,
    withPassedOver,
    type ContinuityOutcome,
    type ContinuityRunStatus,
    type ContradictionKind,
    type SelectionFill,
} from '@/lib/continuity/vocabulary';
import { runInWorkspaceContext, type PrismaTx, jobScope } from '@/lib/db/rls-middleware';
import type { PackRecordMode } from '@/lib/interview/pack-records-config';
import { logger } from '@/lib/observability/logger';
import { memberContext } from '@/app-layer/member-context';
import { chargeModelCalls } from '@/lib/security/model-call-rate-limit';
import { defaultSleep, waitForModelRate } from './bible-facts';
import { readEntryCloseness, type EntryCloseness } from './continuity-similarity';
import { deploymentPackRecordMode } from './interview-packs';
import { modelUnavailableReason, nightShareStop, type NightlyShare } from './model-calls';
import { nightShareFor } from './night-share';
import { asDraftRuleFact, sceneBeat, type SceneTime } from '@/lib/draft-facts/compare';
import { bookSourceSet } from './source-common';
import { standingStaleFlags } from './stale-flags';
import { UsageRepository } from '@/app-layer/repositories/billing.repository';
import { featureAllowed } from './entitlements';
import { periodStartOf } from '@/lib/ai/call-record';
import { bookIsWritable } from './book-writability';
import { notifyBackgroundRefused } from './notifications';
import { isModelRefusal } from '@/lib/model-refusal';

export interface ContinuityCheckDeps {
    checker?: (ctx: WorkspaceRequestContext) => ContinuityChecker;
    /** The deployment's checker over this provider seam (the fake Messages API). */
    fetch?: typeof fetch;
    recordMode?: PackRecordMode;
    gate?: () => ContinuityGateVerdict;
    signal?: AbortSignal;
    sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
    charge?: (workspaceId: string, calls: number) => void;
    now?: () => Date;
    /** A call's worst case in µUSD over its data blocks (tests: a figure of their own). */
    worstCase?: (blocks: readonly AuthorDataBlock[]) => number;
    /** The night's bound (tests: a smaller one). */
    callsPerNight?: number;
    /** The workspace's nightly share in µUSD (tests: a figure of their own; default `CONTINUITY_NIGHTLY_SHARE` of the month's ceiling); the check's half is half of it (D35 addendum B). */
    nightlyCapMicroUsd?: number;
    factsPerCall?: number;
    /** The draft facts read at most (tests: a smaller read than `CONTINUITY_DRAFT_FACTS_READ_MAX`). */
    draftFactsRead?: number;
    /** Tests only: `false` plans the night without the typed selector, exactly as its rollback does (`planNight` given no `selectOversized`). */
    typedSelector?: boolean;
    /** Tests only: a selector of their own (one that fails). */
    select?: typeof selectHistory;
    /** Tests only: `false` fills the rest of a call newest first, exactly as the rollback of search by meaning does (the selector given no `similarity`). */
    fillByMeaning?: boolean;
    /** The deployment's embedder, asked only which revision its vectors are filed under (tests: one of their own; null: none). */
    embedder?: () => Pick<EmbeddingProvider, 'revision'> | null;
}

interface Counts {
    factsRead: number;
    ruleProposals: number;
    deepProposals: number;
    subjectsCovered: number;
    subjectsRemaining: number;
    callsMade: number;
}

interface Metrics {
    factsCut: boolean;
    clockKnown: boolean;
    rulePairsCompared: number;
    staleCleared: number;
    refusals: Record<string, number>;
    callIds: string[];
    subjectFactsCut: number;
    /**
     * Reasoning roadmap (2026-12-13): facts read but past the rule sweep's per-subject group, so never compared by a
     * rule. The sweep has always returned this; it was dropped. Since the read is newest-first, the group keeps a
     * subject's NEWEST facts and these are its oldest. KC2: the page says so, and is never complete over one.
     */
    ruleGroupCut?: number;
    /**
     * Reasoning roadmap I (owner decision 2026-12-18): an oversized subject's facts are chosen by the typed selector
     * (`selectHistory`). COUNTS only, never an id: the witness pairs the night's ANSWERED calls showed together, and how
     * the rest of those calls was filled, by code (1 January 2027; absent when none of them was a selection).
     */
    selection?: { witnessPairsShown: number; fill?: Partial<Record<SelectionFill, number>> };
    /** Subjects of a page the guard refused: passed over in this pass, never retried behind it. */
    guardRefusedSubjects?: number;
    /** #122: subjects in pages the model declined (2.1's MODEL_REFUSED): passed over, the night goes on. */
    declinedSubjects?: number;
    /** 4.H-a (#62 item 3): subjects of a page that failed `CONTINUITY_PAGE_FAILURES_MAX` nights in a row, passed over tonight. */
    parkedSubjects?: number;
    /** D35 addendum A: the draft facts read (the author turned the deep reading of the draft on), and those past a subject's own bound (by design: its newest are read). */
    draftFactsRead?: number;
    draftFactsCut?: number;
    /** The book holds more draft facts than the read returns even so: some were never looked at, and the page is not complete. */
    draftReadCut?: boolean;
    /** D35 addendum A: draft-vs-bible mismatches the deep calls raised. */
    deepDraftMismatches?: number;
    /** D35 addendum B: why the night's share stopped the check — past the whole share, or past its half while the reading has work. */
    shareStop?: 'TOTAL' | 'HALF';
    errorCode?: string;
}

/** D35 addendum A: what a draft fact carries beside the fact — its scene, its claim, and where the scene stands. */
interface DraftSide {
    readonly sceneId: string;
    readonly sceneTitle: string | null;
    readonly claimKey: string;
    readonly time: SceneTime;
}

/** The facts a draft fact may be held against: the bible's own (an element's or a relation's version), never a source fact or an explanation. */
const BIBLE_KINDS: ReadonlySet<string> = new Set(['BIBLE_VERSION', 'RELATION_VERSION']);

/** The state after a run: RESUMABLE stops keep the pass; a finished pass moves `coveredThrough`. */
const STATUS_OF: Readonly<Record<ContinuityOutcome, ContinuityRunStatus>> = {
    OK: 'DONE',
    PAGED: 'DONE',
    NO_FACTS: 'DONE',
    NOTHING_NEW: 'DONE',
    BOOK_DELETED: 'SKIPPED',
    NO_ACTOR: 'SKIPPED',
    CEILING: 'STOPPED',
    NIGHTLY_CAP: 'STOPPED',
    KILL_SWITCH: 'STOPPED',
    AI_UNAVAILABLE: 'STOPPED',
    NOT_EVALUATED: 'STOPPED',
    MODEL_RATE_LIMITED: 'STOPPED',
    CALL_FAILED: 'STOPPED',
    GUARD_REFUSED: 'STOPPED',
    CALL_OVER_BUDGET: 'STOPPED',
    ABORTED: 'STOPPED',
    CLAIM_EXPIRED: 'STOPPED',
    INTERNAL: 'FAILED',
    PLAN_EXCLUDES_DEEP: 'STOPPED',
    BOOK_READ_ONLY: 'SKIPPED',
};

/** A call's failures the PAGE causes, so it fails the same way every night (4.H-a, #62 item 3): never a timeout or an outage. */
const PAGE_OWN_FAILURES: ReadonlySet<string> = new Set(['INVALID_OUTPUT', 'PROMPT_INVALID']);

/** Failures that mean nothing reached the provider unless the call reports tokens or cost (the guard and an abort can come either side). */
const REFUSED_BEFORE_SEND: ReadonlySet<string> = new Set(['KILL_SWITCH', 'WORKSPACE_CEILING', 'AI_UNAVAILABLE', 'PROMPT_INVALID', 'GUARD_REFUSED', 'ABORTED']);

const ORDER_NAME: Readonly<Record<string, string>> = { PLOT_BEAT: 'plot beats', TIMELINE_EVENT: 'timeline events' };

/** A fact's moment of entering the book: when it was written, or (a source fact) confirmed. */
function arrivedAt(f: CheckFactRow): Date {
    return f.sourceKind === 'SOURCE_CHUNK' && f.decidedAt ? f.decidedAt : f.createdAt;
}

function asRuleFact(f: CheckFactRow, draft?: DraftSide): RuleFact {
    if (draft) return asDraftRuleFact(f, draft.time);
    return {
        id: f.id,
        predicate: f.predicate,
        subjectElementId: f.subjectElementId,
        objectLiteral: f.objectLiteral,
        statement: f.statement,
        storyTimeFrom: f.storyTimeFrom,
        storyTimeTo: f.storyTimeTo,
        ownerElementId: f.sourceKind === 'BIBLE_VERSION' ? f.elementId : null,
    };
}

/** Older first: by when each was stated, then by id. */
function ordered(a: CheckFactRow, b: CheckFactRow): [CheckFactRow, CheckFactRow] {
    const d = a.statedAt.getTime() - b.statedAt.getTime();
    return d < 0 || (d === 0 && a.id < b.id) ? [a, b] : [b, a];
}

/** Why a night may not go on over this book, or who it acts as and whether the author has it read the draft — as the rows stand now. */
type Standing = { skip: 'BOOK_DELETED' | 'BOOK_READ_ONLY' | 'NO_ACTOR'; ctx: null; readsDraft: false } | { skip: null; ctx: WorkspaceRequestContext; readsDraft: boolean };

async function standingOf(db: PrismaTx, workspaceId: string, bookId: string, requestId: string): Promise<Standing> {
    const none = (skip: 'BOOK_DELETED' | 'BOOK_READ_ONLY' | 'NO_ACTOR'): Standing => ({ skip, ctx: null, readsDraft: false });
    if (!(await BookRepository.find(db, workspaceId, bookId))) return none('BOOK_DELETED');
    // The 7.1 review (#97): a book read-only on the plan is skipped with its reason, never failed.
    if (!(await bookIsWritable(db, workspaceId, bookId))) return none('BOOK_READ_ONLY');
    const ctx = await actorFor(db, workspaceId, requestId);
    if (!ctx) return none('NO_ACTOR');
    return { skip: null, ctx, readsDraft: (await ContinuitySettingsRepository.find(db, workspaceId, bookId))?.deepReadsDraft === true };
}

/** The member a nightly job acts as: the workspace's longest-standing OWNER, else EDITOR, who may edit the bible (5.3's draft reading uses it too). */
export async function actorFor(db: PrismaTx, workspaceId: string, requestId: string): Promise<WorkspaceRequestContext | null> {
    const slug = await WorkspaceRepository.findSlug(db, workspaceId);
    if (!slug) return null;
    for (const role of ['OWNER', 'EDITOR'] as const) {
        const m = await MembershipRepository.oldestOfRole(db, workspaceId, role);
        // Never a collaborator (a co-author is an EDITOR): a nightly job acts for the workspace, on any of its books.
        if (!m || m.collaboratorKind) continue;
        // Built from the membership row as read (issue #111): its book scope is the row's, never assumed.
        const ctx = memberContext({ requestId, userId: m.userId, workspaceId, workspaceSlug: slug }, m);
        if (ctx.permissions.bible.edit) return ctx;
    }
    return null;
}

/** Raise these pairs, older first, skipping any the book already holds (either order) or whose facts are no longer live. Under the book's fact lock. */
async function raisePairs(
    db: PrismaTx,
    ctx: WorkspaceRequestContext,
    bookId: string,
    run: ContinuityRunRow,
    pairs: ReadonlyArray<{ a: CheckFactRow; b: CheckFactRow; kind: ContradictionKind }>,
    basis: 'RULE' | 'DEEP',
    refusals: Record<string, number>,
    max: number = CONTINUITY_PROPOSALS_PER_RUN_MAX,
): Promise<number> {
    if (pairs.length === 0) return 0;
    await BibleFactRepository.lockBook(db, bookId);
    const live = await ContinuityFactRepository.liveIds(db, ctx.workspaceId, [...new Set(pairs.flatMap((p) => [p.a.id, p.b.id]))]);
    const held = await FactProposalRepository.heldPairs(db, ctx.workspaceId, pairs.map((p) => ({ a: p.a.id, b: p.b.id })));

    const rows = [];
    for (const p of pairs) {
        if (!live.has(p.a.id) || !live.has(p.b.id)) {
            refusals.NOT_LIVE = (refusals.NOT_LIVE ?? 0) + 1;
            continue;
        }
        if (held.has(`${p.a.id}|${p.b.id}`)) {
            refusals.ALREADY_PROPOSED = (refusals.ALREADY_PROPOSED ?? 0) + 1;
            continue;
        }
        const [older, newer] = ordered(p.a, p.b);
        rows.push({ bookId, factId: older.id, newerFactId: newer.id, reason: 'CONTRADICTED' as const, basis, kind: p.kind, checkRunId: run.id });
    }
    // Bounded a night (the rule sweep's writes run inside one transaction): what is past the bound is raised on the
    // nights that follow, the held pairs checked first, so each pair is still raised once.
    const kept = rows.slice(0, max);
    if (rows.length > kept.length) refusals.DEFERRED = (refusals.DEFERRED ?? 0) + rows.length - kept.length;
    return FactProposalRepository.raise(db, ctx.workspaceId, kept);
}

/** A fact as one line of the deep call's facts block, with its place in the story order (a draft fact's: its scene's). */
function lineOf(f: CheckFactRow, clock: StoryClock, positions: ReadonlyMap<string, { name: string; position: number }>, draft?: DraftSide): CheckedFactLine {
    const rule = asRuleFact(f, draft);
    const p = clock.positionOf(rule);
    const at = p ? positions.get(p.elementId) : undefined;
    return {
        predicate: f.predicate,
        subjectName: f.subjectName,
        statement: f.statement,
        storyTimeFrom: rule.storyTimeFrom,
        storyTimeTo: rule.storyTimeTo,
        at: p && at ? { element: at.name, position: at.position, order: ORDER_NAME[p.kind] ?? 'story order' } : null,
    };
}

/**
 * D35 addendum A: raise the deep check's draft-vs-bible pairs as draft mismatches (basis DRAFT, naming this run), each
 * only between a live BIBLE fact and a live keyed draft fact; a draft fact against any other kind is refused
 * DRAFT_NOT_BIBLE. One open mismatch a bible fact, scene and claim (the partial unique index; a repeat is skipped).
 * Under the book's fact lock (taken alone).
 */
async function raiseDraftPairs(
    db: PrismaTx,
    ctx: WorkspaceRequestContext,
    bookId: string,
    run: ContinuityRunRow,
    pairs: ReadonlyArray<{ bible: CheckFactRow; draft: CheckFactRow; side: DraftSide; kind: ContradictionKind }>,
    refusals: Record<string, number>,
    max: number,
): Promise<number> {
    if (pairs.length === 0) return 0;
    await BibleFactRepository.lockBook(db, bookId);
    const live = await ContinuityFactRepository.liveIds(db, ctx.workspaceId, [...new Set(pairs.flatMap((p) => [p.bible.id, p.draft.id]))]);
    const rows: Array<{ bookId: string; sceneId: string; factId: string; newerFactId: string; kind: string; draftClaimKey: string; checkRunId: string }> = [];
    for (const p of pairs) {
        if (!BIBLE_KINDS.has(p.bible.sourceKind)) {
            refusals.DRAFT_NOT_BIBLE = (refusals.DRAFT_NOT_BIBLE ?? 0) + 1;
            continue;
        }
        if (!live.has(p.bible.id) || !live.has(p.draft.id)) {
            refusals.NOT_LIVE = (refusals.NOT_LIVE ?? 0) + 1;
            continue;
        }
        rows.push({ bookId, sceneId: p.side.sceneId, factId: p.bible.id, newerFactId: p.draft.id, kind: p.kind, draftClaimKey: p.side.claimKey, checkRunId: run.id });
    }
    const kept = rows.slice(0, Math.max(0, max));
    if (rows.length > kept.length) refusals.DEFERRED = (refusals.DEFERRED ?? 0) + rows.length - kept.length;
    return DraftMismatchRepository.raise(db, ctx.workspaceId, kept);
}

/** Reasoning roadmap I4: the selection of a subject that did not go whole, kept until its call is answered. */
interface HeldSelection {
    readonly selection: HistorySelection<SelectableFact>;
    /** The subject's facts the selector chose from, by id. */
    readonly factIds: readonly string[];
    /** Those new to the pass (the selector's own test: arrived after the last complete pass, up to this one's target). */
    readonly newFactIds: readonly string[];
}

/**
 * Reasoning roadmap I4: what an ANSWERED call held of an oversized subject's selection. A pair the selector placed is
 * SHOWN when the call as made holds both of its facts; `pairsOmitted` is the pairs the selector found that the call does
 * not hold together. NEW_FACTS_CUT is said whenever the call lacks a fact new to the pass. Ids and counts only.
 */
export function explainSelection(subjectKey: string, held: HeldSelection, callFactIds: ReadonlySet<string>): { subject: SelectionSubjectInsert; pairs: SelectionPairInsert[] } {
    const pairs = held.selection.pairs.map((p) => ({ subjectKey, newFactId: p.newId, oldFactId: p.oldId, shown: callFactIds.has(p.newId) && callFactIds.has(p.oldId) }));
    const shown = pairs.filter((p) => p.shown).length;
    const factsSent = held.factIds.filter((id) => callFactIds.has(id)).length;
    return {
        subject: {
            subjectKey,
            newFacts: held.newFactIds.length,
            factsSent,
            factsOmitted: held.factIds.length - factsSent,
            pairsShown: shown,
            pairsOmitted: held.selection.pairsOmitted + (pairs.length - shown),
            reasons: [...(held.newFactIds.some((id) => !callFactIds.has(id)) ? (['NEW_FACTS_CUT'] as const) : []), ...held.selection.reasons.filter((r) => r !== 'NEW_FACTS_CUT')],
            pairsCut: false,
        },
        pairs,
    };
}

/**
 * One answered call's rows, its pairs bounded to `max`: a subject whose pairs did not all fit says so. A selection lists
 * the pairs it placed first and goes round its new facts, so what is kept is never one new fact's alone.
 */
export function boundSelection(explained: ReadonlyArray<{ subject: SelectionSubjectInsert; pairs: SelectionPairInsert[] }>, max: number): { subjects: SelectionSubjectInsert[]; pairs: SelectionPairInsert[] } {
    const subjects: SelectionSubjectInsert[] = [];
    const pairs: SelectionPairInsert[] = [];
    for (const e of explained) {
        const room = Math.max(0, max - pairs.length);
        pairs.push(...e.pairs.slice(0, room));
        subjects.push({ ...e.subject, pairsCut: e.pairs.length > room });
    }
    return { subjects, pairs };
}

/** Run one night's check (the job's body). */
export async function executeContinuityCheck(payload: { workspaceId: string; runId: string }, deps: ContinuityCheckDeps = {}): Promise<{ ran: boolean; outcome: ContinuityOutcome | null } | DeletedWorkspaceSkip> {
    const now = deps.now ?? (() => new Date());
    const scope = jobScope(payload.workspaceId);
    const counts: Counts = { factsRead: 0, ruleProposals: 0, deepProposals: 0, subjectsCovered: 0, subjectsRemaining: 0, callsMade: 0 };
    const metrics: Metrics = { factsCut: false, clockKnown: false, rulePairsCompared: 0, staleCleared: 0, refusals: {}, callIds: [], subjectFactsCut: 0 };

    // 1. LOOK. A deleted workspace first (jobs-1): its run is neither claimed nor ended, and nothing is read or sent.
    const looked = await runInWorkspaceContext(scope, async (db) => {
        if (!(await WorkspaceRepository.isLive(db, payload.workspaceId))) return 'WORKSPACE_DELETED' as const;
        const run = await ContinuityRunRepository.find(db, payload.workspaceId, payload.runId);
        if (!run || run.status !== 'QUEUED') return null;
        return { run, ...(await standingOf(db, payload.workspaceId, run.bookId, scope.requestId)) };
    });
    if (looked === 'WORKSPACE_DELETED') return skippedDeletedWorkspace('continuity-check', payload);
    if (!looked) return { ran: false, outcome: null };
    const { run } = looked;
    // 4.H-a (#62 item 3): the pass's failed-page count and its passed-over subjects, as every save of the check writes them;
    // 4.H-b (D32): and the passed-over subjects themselves, outstanding until a page covering them succeeds.
    // K2: and the facts new to the pass that no answered call held (their subject had more than one call holds).
    const page: { pageFailures?: number; parkedSubjects?: number; passedOver?: string[]; passedOverCut?: boolean; newFactsUnchecked?: number } = {};
    const finish = async (outcome: ContinuityOutcome, claim: Date | undefined, state?: { coveredThrough?: Date | null; passTarget: Date | null; passCursor: string | null; pageFailures?: number; parkedSubjects?: number }) => {
        const at = now();
        let settled = false;
        // KC2: written as the member who stands NOW. One revoked since the night began reads and writes nothing of the
        // book any more (its row policy), and a run finished as them would have been left RUNNING.
        const member = looked.ctx ? await runInWorkspaceContext(scope, (db) => actorFor(db, payload.workspaceId, scope.requestId)) : null;
        await runInWorkspaceContext(member ?? scope, async (db) => {
            const done = await ContinuityRunRepository.finish(db, payload.workspaceId, run.id, {
                status: STATUS_OF[outcome],
                outcome,
                from: claim ? ['RUNNING'] : ['QUEUED'],
                claim,
                passTarget: state?.passTarget,
                counts,
                promptVersion: counts.callsMade > 0 ? CONTINUITY_PROMPT_VERSION : null,
                metrics: metrics as unknown as Prisma.InputJsonValue,
                at,
            });
            if (!done) return;
            settled = true;
            if (state && looked.ctx) await ContinuityCheckRepository.save(db, payload.workspaceId, run.bookId, { ...page, ...state, lastRunAt: at, lastOutcome: outcome });
            // AUDIT LAST (3.H).
            if (member) {
                await logEvent(member, { action: 'CONTINUITY_CHECKED', entityType: 'ContinuityRun', entityId: run.id, details: { bookId: run.bookId, outcome, ...counts, deepDraftMismatches: metrics.deepDraftMismatches ?? 0 } }, { db, actorType: 'SYSTEM' });
            }
        });
        // #122: the run is settled; the subjects the model declined tonight are told to the book's OWNERs.
        if (settled && member && (metrics.declinedSubjects ?? 0) > 0) {
            await notifyBackgroundRefused(member, { bookId: run.bookId, count: metrics.declinedSubjects ?? 0, at });
        }
        return { ran: true, outcome };
    };
    if (looked.skip !== null) return finish(looked.skip, undefined);
    /** The member the night acts as; read again around every call (KC2), so it is always one who may edit the bible now. */
    let ctx: WorkspaceRequestContext = looked.ctx;

    // 2. CLAIM
    const claimed = await runInWorkspaceContext(ctx, async (db) => {
        const at = now();
        if (!(await ContinuityRunRepository.claim(db, ctx.workspaceId, run.id, at))) return null;
        const state = await ContinuityCheckRepository.ensure(db, ctx.workspaceId, run.bookId);
        const set = await bookSourceSet(db, ctx, run.bookId);
        const facts = await ContinuityFactRepository.listLiveForBook(db, ctx.workspaceId, run.bookId, set.bookSourceIds, CONTINUITY_FACTS_READ_MAX + 1);
        const placed = await placedElementsOf(db, ctx.workspaceId, run.bookId, CLOCK_ELEMENTS_MAX + 1);
        const subjectIds = [...new Set(facts.map((f) => f.subjectElementId).filter((x): x is string => !!x))];
        const elements = await BibleElementRepository.listByIds(db, ctx.workspaceId, run.bookId, subjectIds);
        // D35 addendum A: the draft's facts too, only for a book whose author turned that on (off: nothing is read).
        const settings = await ContinuitySettingsRepository.find(db, ctx.workspaceId, run.bookId);
        const draftMax = deps.draftFactsRead ?? CONTINUITY_DRAFT_FACTS_READ_MAX;
        const drafts = settings?.deepReadsDraft
            ? await ContinuityFactRepository.listLiveDraftForBook(db, ctx.workspaceId, run.bookId, { perSubject: CONTINUITY_DRAFT_FACTS_PER_SUBJECT_MAX, take: draftMax + 1 })
            : { rows: [], pastSubjectBound: 0 };
        const draftFacts: CheckDraftFactRow[] = drafts.rows.slice(0, draftMax);
        const scenes = await SceneDraftReadRepository.sceneTimes(db, ctx.workspaceId, run.bookId, [...new Set(draftFacts.map((f) => f.sceneId!))]);
        // The sweep: open flags their entry's save has cleared are written CLEARED (lists stay short).
        const open = await StaleFlagRepository.listOpen(db, ctx.workspaceId, run.bookId, CONTINUITY_LIST_MAX * 5);
        const { cleared } = await standingStaleFlags(db, ctx.workspaceId, open);
        metrics.staleCleared = await StaleFlagRepository.markCleared(db, ctx.workspaceId, cleared.map((f) => f.id));
        return { claim: at, state, facts, placed, elements, draftReading: settings?.deepReadsDraft === true, draftSince: settings?.deepReadsDraftSince ?? null, draftFacts, draftReadCut: drafts.rows.length > draftMax, draftFactsCut: drafts.pastSubjectBound, scenes };
    });
    if (!claimed) return { ran: false, outcome: null };
    const { claim, state } = claimed;
    metrics.factsCut = claimed.facts.length > CONTINUITY_FACTS_READ_MAX;
    const facts = claimed.facts.slice(0, CONTINUITY_FACTS_READ_MAX);
    counts.factsRead = facts.length;
    // A new pass covers facts stamped up to a moment SETTLED before the claim, never the claim itself: a fact is stamped
    // when its transaction writes it and seen only once that commits, so one stamped just before the claim may commit
    // just after this read; covered through the claim, it would be skipped for ever (and discovery would never queue
    // the book for it). Facts inside the margin are read now and covered by the next pass.
    const passTarget = state.passTarget ?? new Date(claim.getTime() - CONTINUITY_PASS_SETTLE_MS);
    const keep = { passTarget: state.passTarget, passCursor: state.passCursor };
    page.pageFailures = state.pageFailures;
    page.parkedSubjects = state.parkedSubjects;
    page.passedOver = [...state.passedOver];
    page.passedOverCut = state.passedOverCut;
    page.newFactsUnchecked = state.newFactsUnchecked;
    /** 4.H-b (D32): remember passed-over subjects (bounded; past the bound the next pass checks every subject). */
    const rememberPassedOver = (keys: readonly string[]) => {
        const next = withPassedOver(page.passedOver ?? [], keys);
        page.passedOver = next.list;
        page.passedOverCut = (page.passedOverCut ?? false) || next.cut;
    };
    /**
     * A page that failed this night in a way it will fail every night (over the per-call budget; an answer that is never
     * valid; text that repeats the prompt): counted, and once it has failed `CONTINUITY_PAGE_FAILURES_MAX` nights in a
     * row PASSED OVER — the cursor moves past its subjects, counted on the check and shown — so it never holds the pass.
     */
    const pageFailed = (subjectKeys: readonly string[]): string | null => {
        page.pageFailures = (page.pageFailures ?? 0) + 1;
        if (page.pageFailures < CONTINUITY_PAGE_FAILURES_MAX || subjectKeys.length === 0) return null;
        page.pageFailures = 0;
        page.parkedSubjects = (page.parkedSubjects ?? 0) + subjectKeys.length;
        metrics.parkedSubjects = (metrics.parkedSubjects ?? 0) + subjectKeys.length;
        rememberPassedOver(subjectKeys);
        counts.subjectsRemaining = Math.max(0, counts.subjectsRemaining - subjectKeys.length);
        return subjectKeys[subjectKeys.length - 1];
    };

    // The pass's cursor: past every subject whose call was answered (moved once that call's transaction committed) or
    // passed over. Whatever ends the night, an unexpected error included, keeps it: no page done is paid for again.
    let cursor = keep.passCursor;
    try {
        // Rule 6: a book with no live fact has nothing checked; it is never reported clean.
        // Its coverage still moves: the book was due for facts this run cannot check (an unlinked subject), and a
        // coverage left behind them would queue the book again every night, for ever, to read nothing.
        if (facts.length === 0) {
            // Nothing is left to check, so nothing passed over is outstanding either (4.H-b, D32).
            page.passedOver = [];
            page.passedOverCut = false;
            page.newFactsUnchecked = 0;
            return await finish('NO_FACTS', claim, { coveredThrough: passTarget, passTarget: null, passCursor: null });
        }

        const placed = claimed.placed.slice(0, CLOCK_ELEMENTS_MAX);
        metrics.clockKnown = claimed.placed.length <= CLOCK_ELEMENTS_MAX;
        const clock = metrics.clockKnown ? storyClock(placed.map((e) => ({ id: e.id, kind: e.kind, name: e.name, orderRank: e.orderRank! }))) : NO_ORDER;
        const positions = new Map<string, { name: string; position: number }>();
        const byKind = new Map<string, number>();
        for (const e of placed) {
            const n = (byKind.get(e.kind) ?? 0) + 1;
            byKind.set(e.kind, n);
            positions.set(e.id, { name: e.name, position: n });
        }
        const byId = new Map<string, CheckFactRow>(facts.map((f) => [f.id, f] as const));
        // D35 addendum A: each draft fact read, with its scene and where the scene stands in story time.
        const draftOf = new Map<string, DraftSide>();
        const draftBySubject = new Map<string, CheckFactRow[]>();
        if (claimed.draftReading) {
            metrics.draftFactsCut = claimed.draftFactsCut;
            metrics.draftReadCut = claimed.draftReadCut;
            const sceneOf = new Map(claimed.scenes.map((sc) => [sc.id, sc] as const));
            for (const f of claimed.draftFacts) {
                const sc = f.sceneId ? sceneOf.get(f.sceneId) : undefined;
                if (!sc || !f.dedupeKey || !f.subjectElementId) continue;
                const list = draftBySubject.get(f.subjectElementId) ?? [];
                list.push(f);
                draftBySubject.set(f.subjectElementId, list);
                draftOf.set(f.id, { sceneId: sc.id, sceneTitle: sc.title, claimKey: f.dedupeKey, time: { beatElementId: sceneBeat(sc.beatLinks.map((b) => b.beatElementId), clock), storyTime: sc.storyTime } });
                byId.set(f.id, f);
            }
            metrics.draftFactsRead = draftOf.size;
        }

        // 3. RULES (free, whatever the model's state).
        const rules = detectRuleContradictions(facts.map((f) => asRuleFact(f)), clock);
        metrics.rulePairsCompared = rules.compared;
        metrics.ruleGroupCut = rules.cut;
        counts.ruleProposals = await runInWorkspaceContext(ctx, (db) =>
            raisePairs(db, ctx, run.bookId, run, rules.pairs.map((p) => ({ a: byId.get(p.a)!, b: byId.get(p.b)!, kind: p.kind })), 'RULE', metrics.refusals),
        );

        // 4. DEEP: the subjects with a fact new since the last complete pass.
        const covered = state.coveredThrough?.getTime() ?? Number.NEGATIVE_INFINITY;
        const elementOf = new Map(claimed.elements.map((e) => [e.id, e] as const));
        const bySubject = new Map<string, CheckFactRow[]>();
        for (const f of facts) {
            if (!f.subjectElementId || !elementOf.has(f.subjectElementId)) continue;
            const list = bySubject.get(f.subjectElementId);
            if (list) list.push(f);
            else bySubject.set(f.subjectElementId, [f]);
        }
        // WHEN A FACT REACHED THIS CHECK, one rule for everything below (is its subject due, its place, is it new): its
        // arrival, or — a draft fact — the moment the author turned the reading of the draft on, whichever is later
        // (addendum A): the draft read before that has never been shown to it.
        const draftSince = claimed.draftSince?.getTime() ?? Number.NEGATIVE_INFINITY;
        const reachedAt = (f: CheckFactRow) => (draftOf.has(f.id) ? Math.max(arrivedAt(f).getTime(), draftSince) : arrivedAt(f).getTime());
        // 4.H-b (D32): the subjects passed over before (outstanding) are retried in this pass whether or not they changed;
        // with more passed over than the list held (`passedOverCut`), every subject is.
        const outstanding = new Set(state.passedOver);
        type NightFact = PlannedFact & { row: CheckFactRow };
        interface NightSubject {
            readonly key: string;
            readonly facts: NightFact[];
            /**
             * The subject's own "new since": the last complete pass, or — one being retried — never. The coverage that stood
             * when it was passed over is not stored, and the pass that went on past it marked its facts covered unread.
             */
            readonly newSince: number;
        }
        /**
         * The pass's subjects. A subject's draft facts join its bible facts (a subject the bible says nothing about has
         * nothing to hold the draft against: two draft facts are never compared) only while the author has the draft read:
         * KC2, asked again before each call, so without them once it is turned off in the middle of the night.
         */
        const passSubjects = (readsDraft: boolean): NightSubject[] => {
            const out: NightSubject[] = [];
            for (const [subjectId, own] of bySubject) {
                const list = readsDraft ? [...own, ...(draftBySubject.get(subjectId) ?? [])] : [...own];
                // NEWEST FIRST within a subject (reasoning roadmap, 2026-12-13), draft facts among the rest: the order a
                // subject that goes whole is shown in. One that does not is chosen by the typed selector, below.
                list.sort((x, y) => reachedAt(y) - reachedAt(x) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
                const e = elementOf.get(subjectId)!;
                const key = subjectOrderKey(e.kind, e.id);
                const retried = outstanding.has(key) || state.passedOverCut;
                if (!retried && !list.some((f) => reachedAt(f) > covered && reachedAt(f) <= passTarget.getTime())) continue;
                out.push({ key, newSince: retried ? Number.NEGATIVE_INFINITY : covered, facts: list.map((f) => ({ id: f.id, createdAt: reachedAt(f), row: f })) });
            }
            return out;
        };
        let readsDraft = claimed.draftReading;
        let subjects = passSubjects(readsDraft);
        // A remembered subject with no live linked fact left has nothing to check: it is no longer outstanding (unless the
        // read was cut, when a subject past the cut cannot be told from one gone).
        if (!metrics.factsCut) {
            const present = new Set([...bySubject.keys()].map((id) => subjectOrderKey(elementOf.get(id)!.kind, id)));
            page.passedOver = (page.passedOver ?? []).filter((k) => present.has(k));
        }
        /** The pass is complete: what is still outstanding stays, and a cut stays only while the list is full. */
        const completed = () => {
            page.passedOverCut = (page.passedOver ?? []).length >= CONTINUITY_PASSED_OVER_MAX;
        };
        // Nothing left to page through: a pass under way is complete; with none, nothing changed since the last one.
        if (subjects.length === 0) {
            completed();
            return await finish(state.passTarget ? 'OK' : 'NOTHING_NEW', claim, { coveredThrough: passTarget, passTarget: null, passCursor: null });
        }
        // A NEW pass starts with no failed page, nothing passed over and no new fact left out (the last pass's counts stay
        // shown until then).
        if (!state.passTarget) {
            page.pageFailures = 0;
            page.parkedSubjects = 0;
            page.newFactsUnchecked = 0;
        }

        const unavailable = modelUnavailableReason();
        if (unavailable) {
            metrics.errorCode = unavailable;
            return await finish(unavailable === 'AI_DISABLED' ? 'KILL_SWITCH' : 'AI_UNAVAILABLE', claim, { passTarget, passCursor: keep.passCursor });
        }
        const verdict = (deps.gate ?? (() => continuityGate(deps.recordMode ?? deploymentPackRecordMode())))();
        if (!verdict.mounted) {
            metrics.errorCode = verdict.reason;
            return await finish('NOT_EVALUATED', claim, { passTarget, passCursor: keep.passCursor });
        }
        // Phase 7.1 (D43 item 3): the deep call is a deep-tier call, a paid plan's. Without it the rules have run and the
        // deep step is skipped with its reason (never failed); it runs again once the plan includes it.
        if (!(await runInWorkspaceContext(ctx, (db) => featureAllowed(db, ctx.workspaceId, 'DEEP_TIER')))) {
            metrics.errorCode = 'PLAN_FEATURE_REQUIRED';
            return await finish('PLAN_EXCLUDES_DEEP', claim, { passTarget, passCursor: keep.passCursor });
        }

        const orderNames = (rows: readonly CheckFactRow[]) => {
            const used = new Map<string, Array<{ name: string; position: number }>>();
            for (const f of rows) {
                const p = clock.positionOf(asRuleFact(f, draftOf.get(f.id)));
                const at = p ? positions.get(p.elementId) : undefined;
                if (!p || !at) continue;
                const list = used.get(p.kind) ?? [];
                if (!list.some((x) => x.position === at.position)) list.push(at);
                used.set(p.kind, list);
            }
            return [...used].map(([kind, list]) => ({ order: ORDER_NAME[kind] ?? 'story order', names: list.sort((a, b) => a.position - b.position).map((x) => `${x.name} (position ${x.position})`) }));
        };
        // A page as shown: the bible's facts numbered first, then (addendum A) the draft's in a block of their own.
        const shownOrder = (rows: readonly CheckFactRow[]): CheckFactRow[] => [...rows.filter((f) => !draftOf.has(f.id)), ...rows.filter((f) => draftOf.has(f.id))];
        const blocksOf = (rows: readonly CheckFactRow[]) => {
            const shown = shownOrder(rows);
            const draftLines: CheckedDraftFactLine[] = shown.filter((f) => draftOf.has(f.id)).map((f) => ({ ...lineOf(f, clock, positions, draftOf.get(f.id)), sceneTitle: draftOf.get(f.id)!.sceneTitle }));
            return continuityBlocks({ facts: shown.filter((f) => !draftOf.has(f.id)).map((f) => lineOf(f, clock, positions)), ...(draftLines.length > 0 ? { draftFacts: draftLines } : {}), orders: orderNames(shown) });
        };
        const worst = deps.worstCase ?? ((blocks: readonly AuthorDataBlock[]) => continuityCallWorstCase(blocks));
        // The call of a subject that does not go whole (more facts than one call holds, or halved by the budget) is chosen
        // by the typed selector (reasoning roadmap I, owner decision 2026-12-18): the facts new to this pass first, then
        // the older facts each could contradict (a related predicate and a shared proposition word), then the older facts
        // closest in meaning to the new ones, or the newest where that cannot be known. Facts past the pass's target are
        // the next pass's. A subject that fits is sent whole.
        const maxCalls = deps.callsPerNight ?? CONTINUITY_CALLS_PER_NIGHT;
        // The pair rows a call may store: its own part of the run's bound, so one entry's many pairs never leave the
        // night's next entry with none (and an explanation keyed on nothing, which a dismissal would hide for good).
        const pairRowsPerCall = Math.floor(SELECTION_PAIRS_PER_RUN_MAX / Math.max(1, maxCalls));
        const fullCall = deps.factsPerCall ?? CONTINUITY_FACTS_PER_CALL_MAX;
        // Never side by side for their own sake: two draft facts, or a draft fact and one that is not the bible's (the
        // prompt forbids the first; both are refused after the answer: DRAFT_PAIR, DRAFT_NOT_BIBLE).
        const mayCompare = (a: SelectableFact, b: SelectableFact) => {
            const [da, db] = [draftOf.has(a.id), draftOf.has(b.id)];
            return da === db ? !da : BIBLE_KINDS.has(byId.get(da ? b.id : a.id)!.sourceKind);
        };
        /** The facts of a subject new to the pass (the selector's own test). */
        const newOf = (sub: NightSubject) => sub.facts.filter((f) => f.createdAt > sub.newSince && f.createdAt <= passTarget.getTime());
        const subjectOf = (key: string) => subjects.find((x) => x.key === key)!;
        /** Each planned subject's closeness, read once a night: the planner asks for it as it selects, and may plan several times. */
        const closeness = new Map<string, EntryCloseness>();
        let embedder: Pick<EmbeddingProvider, 'revision'> | null | undefined;
        const readCloseness = async (sub: NightSubject): Promise<EntryCloseness> => {
            if (embedder === undefined) {
                const chosen = deps.embedder ? null : getEmbeddingProvider();
                embedder = deps.embedder ? deps.embedder() : chosen?.ok ? chosen.provider : null;
            }
            const olderIds = sub.facts.filter((f) => f.createdAt <= sub.newSince).map((f) => f.id);
            return readEntryCloseness(ctx, { bookId: run.bookId, olderIds, newIds: newOf(sub).map((f) => f.id), holdsDraft: sub.facts.some((f) => draftOf.has(f.id)) }, embedder, run.id);
        };
        /** The LAST selection made for each subject: a halving selects again, and what the call holds is the last one. */
        const held = new Map<string, HeldSelection>();
        const heldOf = (call: { subjectKeys: readonly string[] }) => (call.subjectKeys.length === 1 ? held.get(call.subjectKeys[0]) : undefined);
        type Plan = NightPlan<NightFact> & {
            /** KC2: a subject the selector failed on (an error, never an answer): the night plans those before it and stops there, as at one over budget. */
            failedKey: string | null;
        };
        const planWithout = (exclude: ReadonlySet<string>, among: readonly NightSubject[], maxNow: number): Plan => {
            held.clear();
            const byFact = new Map<string, NightSubject>();
            for (const sub of among) for (const f of sub.facts) byFact.set(f.id, sub);
            let selecting: string | null = null;
            const selectOversized = (facts: readonly NightFact[], maxFacts: number): NightFact[] => {
                const planned = new Map(facts.map((f) => [f.id, f] as const));
                const sub = byFact.get(facts[0].id)!;
                selecting = sub.key;
                // By meaning only where it costs the call no fact: the planner's own budget, asked first (`selectHistoryWithin`).
                const fits = (picked: readonly SelectableFact[]) => worst(blocksOf(picked.map((f) => planned.get(f.id)!.row))) <= CONTINUITY_CALL_COST_BUDGET_MICRO_USD;
                const chosen = selectHistoryWithin<SelectableFact>({
                    facts: facts.map((f) => ({ ...asRuleFact(f.row, draftOf.get(f.id)), createdAt: f.createdAt })),
                    maxFacts,
                    fullCall,
                    changedSince: sub.newSince,
                    changedThrough: passTarget.getTime(),
                    clock,
                    comparable: mayCompare,
                    exclude,
                    // Its rollback is this one argument taken away: the rest of the call newest first (docs/reasoning/ROADMAP.md, "Search by meaning in the nightly check").
                    ...(deps.fillByMeaning === false ? {} : { similarity: closeness.get(sub.key)?.scores }),
                }, fits, deps.select);
                held.set(sub.key, { selection: chosen, factIds: facts.map((f) => f.id), newFactIds: newOf(sub).map((f) => f.id) });
                const picked = chosen.facts.map((f) => planned.get(f.id)!);
                selecting = null;
                return picked;
            };
            try {
                const planned = planNight({
                    subjects: among,
                    cursor,
                    maxCalls: maxNow,
                    maxFacts: fullCall,
                    minFacts: Math.min(CONTINUITY_FACTS_PER_CALL_MIN, fullCall),
                    budget: CONTINUITY_CALL_COST_BUDGET_MICRO_USD,
                    worst: (rows) => worst(blocksOf(rows.map((r) => r.row))),
                    // Its rollback is this one argument taken away: the newest-first cut (docs/reasoning/ROADMAP.md, "Rolling the selector back").
                    ...(deps.typedSelector === false ? {} : { selectOversized }),
                });
                return { ...planned, failedKey: null };
            } catch (err) {
                if (selecting === null) throw err;
                const failed: string = selecting;
                logger.error('continuity.selection_failed', { component: 'continuity', runId: run.id, error: err instanceof Error ? err.name : 'unknown' });
                metrics.errorCode = 'SELECTION_FAILED';
                const before = planWithout(exclude, among.filter((x) => x.key < failed), maxNow);
                return { ...before, failedKey: before.failedKey ?? failed, remaining: before.remaining + among.filter((x) => x.key >= failed && (cursor === null || x.key > cursor)).length };
            }
        };
        // What the calls already answered tonight add to the plan's own counts (a night is planned again when the author
        // turns the reading of the draft off in the middle of it).
        const answered: { calls: number; cut: number; pairs: number; fill: Partial<Record<SelectionFill, number>> } = { calls: 0, cut: 0, pairs: 0, fill: {} };
        /** How what a selected call's new facts and witnesses left was filled. Null: closeness was known and not used (the rollback). */
        const fillOf = (key: string, selection: HeldSelection): SelectionFill | null => {
            if (selection.selection.rest !== 'NEWEST_FIRST') return selection.selection.rest;
            const known = closeness.get(key)?.fill ?? null;
            return known === 'BY_MEANING' ? null : known;
        };
        const shownSelection = () => ({ witnessPairsShown: answered.pairs, ...(Object.keys(answered.fill).length > 0 ? { fill: { ...answered.fill } } : {}) });
        const planNow = async (): Promise<Plan> => {
            const maxNow = maxCalls - answered.calls;
            const proposed = new Set<string>();
            const asked = new Set<string>();
            let next = planWithout(proposed, subjects, maxNow);
            // Two things are read for the subjects this plan selected for (at most one a call and the one it stopped at;
            // none selected, nothing read), and the night is planned again with them. The second plan selects for the same
            // subjects unless a different choice of facts costs differently under the budget: then those it reached are read
            // for too, each round settling at least one subject more.
            for (let fresh = [...held]; fresh.length > 0; fresh = [...held].filter(([key]) => !asked.has(key))) {
                let changed = false;
                for (const [key] of fresh) asked.add(key);
                // A pair the book already holds a proposal for (tonight's rule sweep's included) would be dropped after the
                // paid answer, so it takes no witness's place. One read.
                const chosenIds = fresh.flatMap(([, h]) => h.factIds);
                const drafts = chosenIds.flatMap((id) => {
                    const side = draftOf.get(id);
                    return side ? [{ id, sceneId: side.sceneId, claimKey: side.claimKey }] : [];
                });
                for (const pair of await runInWorkspaceContext(ctx, (db) => FactProposalRepository.proposedAmong(db, ctx.workspaceId, chosenIds, drafts))) {
                    proposed.add(pair);
                    changed = true;
                }
                // How close each one's older facts are in meaning to its new ones. One read a subject, kept for the night.
                for (const [key] of fresh) {
                    if (closeness.has(key)) continue;
                    const read = await readCloseness(subjectOf(key));
                    closeness.set(key, read);
                    if (read.scores) changed = true;
                }
                if (!changed) break;
                next = planWithout(proposed, subjects, maxNow);
            }
            metrics.subjectFactsCut = answered.cut + next.cut;
            counts.subjectsRemaining = next.remaining + next.covered;
            metrics.selection = shownSelection();
            return next;
        };
        /** The night's first subject can go in no call: the page fails (counted, and passed over after enough nights in a row). */
        const stuck = async (at: Plan) => {
            if (at.calls.length > 0 || answered.calls > 0) return null;
            const blocked = at.overBudget ? at.blockedKey : at.failedKey;
            if (blocked === null) return null;
            const past = pageFailed([blocked]);
            return finish(at.overBudget ? 'CALL_OVER_BUDGET' : 'INTERNAL', claim, { passTarget, passCursor: past ?? cursor });
        };
        let plan = await planNow();
        const stopped = await stuck(plan);
        if (stopped) return stopped;

        // The night's share of the month (D28 addendum): every deep call of the workspace in the night's window counts,
        // whatever its book; checked here with this call's worst case, and again by the ledger as the call reserves.
        // Since 5.3 (D35 item 2) the night's share is ONE budget for the deep check and the nightly draft reading together,
        // and (addendum B) the check takes at most half of it while the reading still has work tonight.
        const checkerFor = (as: WorkspaceRequestContext) => {
            const share: NightlyShare = nightShareFor(as, 'continuity', { claim, nightKey: run.nightKey ?? continuityNightKey(claim), capMicroUsd: deps.nightlyCapMicroUsd });
            return { share, checker: (deps.checker ?? ((c: WorkspaceRequestContext) => defaultContinuityChecker(c, deps.fetch ? { fetch: deps.fetch } : {}, share)))(as) };
        };
        let { share, checker } = checkerFor(ctx);
        /**
         * KC2: the book, the member and the author's choice about the draft, read again before each call and once it is
         * answered. A book since deleted or read-only, or with nobody left who may edit it, stops the night resumably, the
         * cursor where it was; a member revoked meanwhile is replaced by the one who stands now.
         */
        const standing = async (): Promise<Standing> => {
            const at = await runInWorkspaceContext(scope, (db) => standingOf(db, payload.workspaceId, run.bookId, scope.requestId));
            if (at.skip === null && at.ctx.userId !== ctx.userId) {
                ctx = at.ctx;
                ({ share, checker } = checkerFor(ctx));
            }
            return at;
        };
        let deepCounted = false;
        for (let i = 0; i < plan.calls.length; i++) {
            const call = plan.calls[i];
            if (deps.signal?.aborted) return await finish('ABORTED', claim, { passTarget, passCursor: cursor });
            const before = await standing();
            if (before.skip !== null) return await finish(before.skip, claim, { passTarget, passCursor: cursor });
            if (readsDraft && !before.readsDraft) {
                // The author turned the reading of the draft off since the night began: nothing more of it is sent. The rest
                // of the night is planned again from the cursor, over the bible's facts alone.
                readsDraft = false;
                subjects = passSubjects(false);
                // An entry chosen without closeness for its draft facts holds none any more: it is read for again.
                for (const [key, c] of closeness) if (c.fill === 'DRAFT_FACTS') closeness.delete(key);
                plan = await planNow();
                const halted = await stuck(plan);
                if (halted) return halted;
                i = -1;
                continue;
            }
            const callWorst = worst(blocksOf(call.facts.map((f) => f.row)));
            const stop = await runInWorkspaceContext(ctx, (db) => nightShareStop(db, ctx, share, callWorst));
            if (stop) {
                metrics.shareStop = stop;
                return await finish('NIGHTLY_CAP', claim, { passTarget, passCursor: cursor });
            }
            if (!(await waitForModelRate(ctx, deps.charge ?? chargeModelCalls, deps.sleep ?? defaultSleep, deps.signal))) {
                return await finish(deps.signal?.aborted ? 'ABORTED' : 'MODEL_RATE_LIMITED', claim, { passTarget, passCursor: cursor });
            }
            // Phase 7.1 (D43): a night that calls the deep model is one deep session of the month (metered once a run).
            if (!deepCounted) {
                deepCounted = true;
                await runInWorkspaceContext(ctx, (db) => UsageRepository.addDeepSession(db, ctx.workspaceId, periodStartOf(claim)));
            }
            const rows = shownOrder(call.facts.map((f) => f.row));
            const result = await checker.extract({ data: blocksOf(rows), bookId: run.bookId }, deps.signal);
            // A call refused before it was sent (the switch, a limit, no deployment, the input guard) is no call made.
            if (result.ok || !REFUSED_BEFORE_SEND.has(result.failure) || result.tokensUsed > 0 || result.costMicroUsd > 0) counts.callsMade++;
            metrics.callIds.push(...result.callIds);
            // Under the job's own scope: what was spent is counted whatever became of the member meanwhile.
            await runInWorkspaceContext(scope, (db) => ContinuityRunRepository.addCost(db, payload.workspaceId, run.id, result.costMicroUsd));
            answered.calls++;
            const after = await standing();
            if (after.skip !== null) return await finish(after.skip, claim, { passTarget, passCursor: cursor });
            if (!result.ok) {
                metrics.errorCode = result.errorCode;
                const outcome: ContinuityOutcome =
                    result.failure === 'KILL_SWITCH' ? 'KILL_SWITCH'
                    : result.failure === 'WORKSPACE_CEILING' ? (result.errorCode === NIGHTLY_SHARE_REFUSED ? 'NIGHTLY_CAP' : 'CEILING')
                    : result.failure === 'AI_UNAVAILABLE' ? 'AI_UNAVAILABLE'
                    : result.failure === 'ABORTED' ? 'ABORTED'
                    : result.failure === 'GUARD_REFUSED' ? 'GUARD_REFUSED'
                    : 'CALL_FAILED';
                if (outcome === 'CALL_FAILED' && isModelRefusal(result.errorCode)) {
                    // #122 (owner decision 2026-12-18): the model declined this page. Its subjects are passed over
                    // (counted with the pass's passed-over subjects, so the pass is never "every fact checked", and
                    // tried again by the next pass), the cursor moves past it, and the night goes on; the book's
                    // OWNERs are told once the run settles. Nothing is raised from it.
                    metrics.declinedSubjects = (metrics.declinedSubjects ?? 0) + call.subjectKeys.length;
                    page.parkedSubjects = (page.parkedSubjects ?? 0) + call.subjectKeys.length;
                    rememberPassedOver(call.subjectKeys);
                    counts.subjectsRemaining -= call.subjectKeys.length;
                    cursor = call.subjectKeys[call.subjectKeys.length - 1];
                    continue;
                }
                if (outcome === 'GUARD_REFUSED') {
                    // The same facts trip the guard the same way every night (on the way out, after a paid call): the
                    // night stops, but the pass resumes PAST this page, its subjects counted as refused, never retried
                    // for ever behind it (4.0's rule: a refused chunk yields nothing).
                    metrics.guardRefusedSubjects = (metrics.guardRefusedSubjects ?? 0) + call.subjectKeys.length;
                    // Passed over unchecked, so counted with the pass's passed-over subjects (4.H-a): the pass that
                    // finishes past them is never "every fact checked" (rule 6).
                    page.parkedSubjects = (page.parkedSubjects ?? 0) + call.subjectKeys.length;
                    rememberPassedOver(call.subjectKeys);
                    counts.subjectsRemaining -= call.subjectKeys.length;
                    return await finish(outcome, claim, { passTarget, passCursor: call.subjectKeys[call.subjectKeys.length - 1] });
                }
                // An answer that is never valid, or text that repeats the prompt, fails the same page every night.
                if (outcome === 'CALL_FAILED' && PAGE_OWN_FAILURES.has(result.failure)) {
                    const past = pageFailed(call.subjectKeys);
                    return await finish(outcome, claim, { passTarget, passCursor: past ?? cursor });
                }
                return await finish(outcome, claim, { passTarget, passCursor: cursor });
            }
            const v = validateContinuityPairs(result.output, rows.map((r) => r.id), { draftIds: new Set(rows.filter((r) => draftOf.has(r.id)).map((r) => r.id)) });
            for (const [code, n] of Object.entries(v.refusals)) metrics.refusals[code] = (metrics.refusals[code] ?? 0) + (n ?? 0);
            const callCursor = call.subjectKeys[call.subjectKeys.length - 1];
            // Two bible facts: a contradiction (basis DEEP). A bible fact and a draft fact: a draft mismatch (addendum A).
            const biblePairs = v.pairs.filter((p) => !draftOf.has(p.a) && !draftOf.has(p.b));
            const draftPairs = v.pairs.filter((p) => draftOf.has(p.a) !== draftOf.has(p.b)).map((p) => {
                const [bibleId, draftId] = draftOf.has(p.a) ? [p.b, p.a] : [p.a, p.b];
                return { bible: byId.get(bibleId)!, draft: byId.get(draftId)!, side: draftOf.get(draftId)!, kind: p.kind };
            });
            // Reasoning roadmap I4: why the call of a subject that did not go whole (always alone in it) held what it did.
            const chosen = heldOf(call);
            const callFactIds = new Set(call.facts.map((f) => f.id));
            const explained = chosen ? [explainSelection(call.subjectKeys[0], chosen, callFactIds)] : [];
            // K2: its new facts the call did not hold are covered with the rest when the pass ends, and lead no later check:
            // counted over the pass's nights, so the page never says every new fact was checked over them (rule 6). Counted
            // from the subject, not from a selection, so it stays true of a night planned without the selector (KC2).
            const only = call.subjectKeys.length === 1 ? subjectOf(call.subjectKeys[0]) : null;
            const newFactsUnchecked: number = (page.newFactsUnchecked ?? 0) + (only ? newOf(only).filter((f) => !callFactIds.has(f.id)).length : 0);
            const saved = await runInWorkspaceContext(ctx, async (db) => {
                // KC2: the author may have turned the reading of the draft off while the call was out: then nothing is raised
                // from what it said of the draft.
                const draftWanted = draftPairs.length > 0 && (await ContinuitySettingsRepository.find(db, ctx.workspaceId, run.bookId))?.deepReadsDraft === true;
                if (draftPairs.length > 0 && !draftWanted) metrics.refusals.DRAFT_READING_OFF = (metrics.refusals.DRAFT_READING_OFF ?? 0) + draftPairs.length;
                const n = await raisePairs(db, ctx, run.bookId, run, biblePairs.map((p) => ({ a: byId.get(p.a)!, b: byId.get(p.b)!, kind: p.kind })), 'DEEP', metrics.refusals);
                const drafts = await raiseDraftPairs(db, ctx, run.bookId, run, draftWanted ? draftPairs : [], metrics.refusals, CONTINUITY_PROPOSALS_PER_RUN_MAX - n);
                // The page is done: the cursor moves past it, so a stop later in the night keeps it. Its subjects are
                // checked now, so none of them is outstanding any more (4.H-b, D32).
                const done = new Set(call.subjectKeys);
                const passedOver = (page.passedOver ?? []).filter((k) => !done.has(k));
                await ContinuityCheckRepository.save(db, ctx.workspaceId, run.bookId, { ...page, pageFailures: 0, passedOver, newFactsUnchecked, passTarget, passCursor: callCursor, lastRunAt: now(), lastOutcome: 'PAGED' });
                // The call was answered: this run's explanation replaces the book's (the first answered call deletes every
                // earlier run's rows), with the page it explains, so a worker lost before the run's finish loses neither. A
                // run that makes no answered call leaves the last one standing; one whose claim was given up writes none.
                if (await ContinuityRunRepository.holds(db, ctx.workspaceId, run.id, claim)) {
                    const bounded = boundSelection(explained, pairRowsPerCall);
                    await ContinuitySelectionRepository.replace(db, ctx.workspaceId, run.bookId, run.id, { ...bounded, at: now() });
                }
                return { proposals: n, drafts, passedOver };
            });
            // Only once it has committed: a transaction that rolled back leaves the page undone, its subjects outstanding.
            page.pageFailures = 0;
            page.passedOver = saved.passedOver;
            page.newFactsUnchecked = newFactsUnchecked;
            counts.deepProposals += saved.proposals;
            if (saved.drafts > 0) metrics.deepDraftMismatches = (metrics.deepDraftMismatches ?? 0) + saved.drafts;
            counts.subjectsCovered += call.subjectKeys.length;
            // What a stop later in the night leaves: the pass's subjects less those its calls have covered.
            counts.subjectsRemaining -= call.subjectKeys.length;
            if (only) answered.cut += only.facts.length - call.facts.length;
            answered.pairs += chosen?.selection.pairs.length ?? 0;
            const fill = chosen ? fillOf(call.subjectKeys[0], chosen) : null;
            if (fill) answered.fill[fill] = (answered.fill[fill] ?? 0) + 1;
            metrics.selection = shownSelection();
            cursor = callCursor;
        }
        if (plan.remaining > 0 || plan.overBudget) {
            return await finish(plan.overBudget && plan.calls.length === 0 ? 'CALL_OVER_BUDGET' : 'PAGED', claim, { passTarget, passCursor: cursor });
        }
        // The pass is complete: every live fact up to its target has been checked (but for the subjects still
        // outstanding, which the page counts and the next pass retries: 4.H-b, D32; and the new facts an oversized
        // subject's call could not hold, which the page counts: K2).
        completed();
        return await finish('OK', claim, { coveredThrough: passTarget, passTarget: null, passCursor: null });
    } catch (err) {
        logger.error('continuity.check_failed', { component: 'continuity', runId: run.id, error: err instanceof Error ? err.name : 'unknown' });
        metrics.errorCode = 'INTERNAL';
        return finish('INTERNAL', claim, { passTarget, passCursor: cursor });
    }
}
