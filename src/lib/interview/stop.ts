/**
 * When a session stops, and how much of it is done (Phase 2.2; design 4.1,
 * 10.1). Pure.
 *
 * `decideStop` is THE precedence, decided once here (owner decision
 * 2026-11-19 on the kill switch):
 *
 *   1. the frontier's own stop (FRONTIER_EMPTY, NOTHING_AT_DEPTH): a session
 *      with nothing left to ask FINISHES, saying so, whatever else holds —
 *      the kill switch, the ceiling or a spent budget included. Finishing
 *      needs no model, and pausing it would leave a session that could never
 *      resume into anything (its tokens only grow; the switch would only let
 *      it find out it is done)
 *   2. the kill switch (2.1's `AI_DISABLED=1`): a session that would need the
 *      model PAUSES
 *   3. the workspace's monthly spend ceiling (2.1's ledger): PAUSES
 *   4. the session's token budget: PAUSES
 *   4b. the PLAN (Phase 7.1, D43), asked again before each new round (owner decision 2026-12-05): a book now
 *      read-only on the plan (BOOK_READ_ONLY), a panel the plan no longer includes (PLAN_PANEL), a stress test's
 *      session on a plan without the deep tier (PLAN_DEEP_TIER), or the month's generated questions used up
 *      (PLAN_QUESTIONS): the session PAUSES with QUESTION_BUDGET and that `stopDetail.limit` (its status read by
 *      `statusAfterStop`), and the next round resumes it once the plan, the book or the month leaves room. The value is
 *      reused rather than a new one added: a new value of a Postgres enum ships in two deploys, readers first (the 7.1
 *      note). A round already claimed finishes and saves; only the next one is held
 *   5. the author's stop
 *   6. the session's length (Phase 4.4, D23): a ROUNDS session's rounds (ROUND_BUDGET), a QUESTIONS session's
 *      questions (QUESTION_BUDGET), and for every session the most questions its reads hold (SESSION_LIMIT): each
 *      COMPLETES. An UNTIL_STOPPED session has neither of the first two
 *   7. AWAITING_DECISIONS (Phase 4.4, owner decision 2026-11-26): nothing can be asked now, but questions wait on
 *      fields whose proposed change the author has not decided: the session PAUSES until they decide (the next round
 *      resumes it), rather than finishing with follow-ups still to ask
 *   8. VALUE_FELL (Phase 4.4, D30): every question left is minor, so rather than pad a round the session PAUSES
 *      and asks the author whether to go on (once they say go on, it is not asked again). Last: it only ever
 *      replaces a round that would otherwise be generated
 *
 * The frontier's stop needs the computed frontier, so the caller passes it in
 * (`stopNow`, `src/app-layer/usecases/interview-rounds.ts`); the 2.1 signals
 * come from `modelBudgetSignals` (`model-seam.ts`).
 *
 * `sessionProgress` is the session's figure, and rule 6 holds it: a session
 * that asked nothing is NOT ASSESSED, never 0 % and never 100 %.
 */
import { STATUS_AFTER_STOP, type AnswerStatus, type InterviewStatus, type StopReason } from './vocabulary';

export interface StopState {
    /** The frontier's own stop for this session (nothing left to ask), if any. Checked first. */
    frontierStop?: StopReason | null;
    /** 2.1's global kill switch is on. */
    killSwitch?: boolean;
    /** 2.1 says the workspace's monthly spend ceiling would be passed by the next call. */
    workspaceCeilingReached?: boolean;
    tokenBudget: number;
    tokensUsed: number;
    /** What the next round is expected to spend; it is not started past the budget. */
    nextRoundTokens: number;
    authorStopped: boolean;
    /** A ROUNDS session's rounds; null for a QUESTIONS or open-ended session (Phase 4.4). */
    roundBudget: number | null;
    roundsRun: number;
    /** Phase 4.4: a QUESTIONS session's questions, and the questions it has asked. */
    questionBudget?: number | null;
    questionsAsked?: number;
    /** Phase 4.4: one more round could hold more questions than the session's reads hold. */
    sessionLimitReached?: boolean;
    /** Phase 4.4 (owner decision 2026-11-26): nothing is chosen, and some candidates wait on a pending proposal's decision. */
    awaitingDecisions?: boolean;
    /** Phase 4.4 (D30): every candidate left is minor, and the author has not chosen to go on. */
    valueFell?: boolean;
    /** Phase 7.1 (D43): the plan's generated questions for this month are used up. */
    planQuestionsSpent?: boolean;
    /** Phase 7.1 (owner decision 2026-12-05): the plan no longer allows what this session needs (a `PlanHoldLimit`). */
    planHold?: PlanHoldLimit | null;
}

export function decideStop(state: StopState): StopReason | null {
    if (state.frontierStop) return state.frontierStop;
    if (state.killSwitch) return 'KILL_SWITCH';
    if (state.workspaceCeilingReached) return 'WORKSPACE_CEILING';
    if (state.tokensUsed + state.nextRoundTokens > state.tokenBudget) return 'TOKEN_BUDGET';
    if (state.planHold || state.planQuestionsSpent) return 'QUESTION_BUDGET';
    if (state.authorStopped) return 'AUTHOR_STOPPED';
    if (state.roundBudget !== null && state.roundsRun >= state.roundBudget) return 'ROUND_BUDGET';
    if (state.questionBudget !== null && state.questionBudget !== undefined && (state.questionsAsked ?? 0) >= state.questionBudget) return 'QUESTION_BUDGET';
    if (state.sessionLimitReached) return 'SESSION_LIMIT';
    if (state.awaitingDecisions) return 'AWAITING_DECISIONS';
    if (state.valueFell) return 'VALUE_FELL';
    return null;
}

/** The `stopDetail.limit` of a QUESTION_BUDGET stop that is the plan's month, not the session's own number (Phase 7.1). */
export const PLAN_QUESTIONS_LIMIT = 'PLAN_QUESTIONS';

/**
 * What the plan no longer allows a session's next round (owner decision 2026-12-05), in the order they are asked:
 * the book is read-only on the plan, the panel is not in the plan, a stress test's session needs the deep tier, and
 * (8.4b) a story plan's session needs the story plans feature.
 */
export const PLAN_HOLD_LIMITS = ['BOOK_READ_ONLY', 'PLAN_PANEL', 'PLAN_DEEP_TIER', 'PLAN_PATTERNS'] as const;
export type PlanHoldLimit = (typeof PLAN_HOLD_LIMITS)[number];

/** Every `stopDetail.limit` of a QUESTION_BUDGET stop that is the plan's, not the session's own number: each a pause. */
export const PLAN_STOP_LIMITS = [...PLAN_HOLD_LIMITS, PLAN_QUESTIONS_LIMIT] as const;
export type PlanStopLimit = (typeof PLAN_STOP_LIMITS)[number];

/** The plan's limit a stop names (a pause), or null for any other stop (the session's own budget completes it). */
export function planStopLimit(reason: StopReason | string | null, detail: unknown): PlanStopLimit | null {
    if (reason !== 'QUESTION_BUDGET' || typeof detail !== 'object' || detail === null) return null;
    const limit = (detail as { limit?: unknown }).limit;
    return (PLAN_STOP_LIMITS as readonly unknown[]).includes(limit) ? (limit as PlanStopLimit) : null;
}

/** Was this stop the plan's month of generated questions (a pause), rather than the session's own budget (complete)? */
export function isPlanQuestionsStop(reason: StopReason | string | null, detail: unknown): boolean {
    return planStopLimit(reason, detail) === PLAN_QUESTIONS_LIMIT;
}

/** The status a stop leaves a session in: STATUS_AFTER_STOP's, but PAUSED for the plan (Phase 7.1). */
export function statusAfterStop(reason: StopReason, detail: unknown): Exclude<InterviewStatus, 'ACTIVE'> {
    return planStopLimit(reason, detail) !== null ? 'PAUSED' : STATUS_AFTER_STOP[reason];
}

export type SessionProgress =
    | { status: 'NOT_ASSESSED'; asked: 0 }
    | { status: 'MEASURED'; asked: number; answered: number; skipped: number; deferred: number; unanswered: number; answeredShare: number };

/** The session's figure over the questions it asked (the latest answer of each). */
export function sessionProgress(questions: ReadonlyArray<{ status: AnswerStatus | null }>): SessionProgress {
    if (questions.length === 0) return { status: 'NOT_ASSESSED', asked: 0 };
    const count = (s: AnswerStatus | null) => questions.filter((q) => q.status === s).length;
    const answered = count('ANSWERED');
    return {
        status: 'MEASURED',
        asked: questions.length,
        answered,
        skipped: count('SKIPPED'),
        deferred: count('DECIDE_LATER'),
        unanswered: count(null),
        answeredShare: answered / questions.length,
    };
}
