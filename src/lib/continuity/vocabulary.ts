/**
 * Continuity's words and bounds (Phase 4.2, decision D28). Client-safe: no
 * server import, so the Continuity page reads the same lists the server
 * enforces.
 *
 *   CONTRADICTIONS  two live facts that cannot both hold, PROPOSED (rule 1) by a
 *                   deterministic RULE (at extraction, or the nightly sweep) or by
 *                   the nightly DEEP check; recorded in 4.1's `StoryFactProposal`
 *                   with a KIND. The author keeps the newer, keeps the older, says
 *                   both are true and explains (the explanation becomes a fact), or
 *                   says it is not a contradiction.
 *   THREADS         the registries: a PROMISE set up for the reader (open, paid
 *                   off, dropped), a CLUE (open, revealed, dropped), an OPEN
 *                   QUESTION (open, resolved). Proposed by the bible fact
 *                   extraction, each citing a version's words; accepted or
 *                   rejected by the author; added, edited and removed by hand.
 *   STALE FLAGS     propagation debt: an entry whose accepted versions cited an
 *                   answer about an element that has since changed "may be stale".
 */

/** What cannot both hold (the migration's CHECK holds the same list). */
export const CONTRADICTION_KINDS = ['VALUE', 'WHEREABOUTS', 'KNOWLEDGE', 'TIMELINE', 'OTHER'] as const;
export type ContradictionKind = (typeof CONTRADICTION_KINDS)[number];

/** The author's answers to a contradiction (4.1's three, plus keeping the older fact). */
export const CONTRADICTION_DECISIONS = ['INVALIDATE', 'INVALIDATE_NEWER', 'KEEP_BOTH', 'REJECT'] as const;
export type ContradictionDecision = (typeof CONTRADICTION_DECISIONS)[number];

/** An explanation's stored bound (the fact's statement), and its raw bound. */
export const EXPLANATION_MAX = 600;

/** The registries' kinds, and each kind's states (OPEN first; the CHECK holds the same). */
export const THREAD_KINDS = ['PROMISE', 'CLUE', 'OPEN_QUESTION'] as const;
export type ThreadKind = (typeof THREAD_KINDS)[number];
export const THREAD_STATES: Readonly<Record<ThreadKind, readonly string[]>> = Object.freeze({
    PROMISE: Object.freeze(['OPEN', 'PAID_OFF', 'DROPPED']),
    CLUE: Object.freeze(['OPEN', 'REVEALED', 'DROPPED']),
    OPEN_QUESTION: Object.freeze(['OPEN', 'RESOLVED']),
});
export const ALL_THREAD_STATES = ['OPEN', 'PAID_OFF', 'DROPPED', 'REVEALED', 'RESOLVED'] as const;
export type ThreadState = (typeof ALL_THREAD_STATES)[number];

/** Is `state` one of `kind`'s states? */
export function threadStateAllowed(kind: string, state: string): boolean {
    return (THREAD_STATES[kind as ThreadKind] ?? []).includes(state);
}

/** A thread's title and note, stored bounds. */
export const THREAD_TITLE_MAX = 200;
export const THREAD_NOTE_MAX = 2_000;
/**
 * Phase 6.1 (D38): why a promise or clue was dropped ON PURPOSE, stored bound (characters). Required to move one into
 * DROPPED (400 DROP_REASON_REQUIRED; a trigger refuses it too); a thread dropped with a reason counts as handled for
 * readiness, one dropped before 6.1 (no reason) does not until the author gives one.
 */
export const THREAD_DROP_REASON_MAX = 300;
/** The kinds that may be dropped (the closed state DROPPED). */
export const DROPPABLE_THREAD_KINDS: readonly ThreadKind[] = ['PROMISE', 'CLUE'];
/** Threads a book holds at most (a hand-added one past it is refused THREADS_FULL). */
export const THREADS_PER_BOOK_MAX = 500;
/** Threads, thread proposals, contradictions and stale flags the Continuity page reads at most each (a cut is said). */
export const CONTINUITY_LIST_MAX = 100;
/**
 * Reasoning roadmap I4: the witness-pair rows a run stores at most (the explanation on the Continuity page): six for
 * each of the fifty new facts two calls of `CONTINUITY_FACTS_PER_CALL_MAX` facts hold first. A pair is any two of a
 * call's facts that could contradict each other, so a subject whose facts share many words can hold more. Each call may
 * store an equal part (of `CONTINUITY_CALLS_PER_NIGHT`), so one subject's many never leave the next one with none; past
 * its part a subject says its pairs were cut (`pairsCut`), and its counts stay true.
 */
export const SELECTION_PAIRS_PER_RUN_MAX = 600;
/** Why an oversized subject's selection is what it is (`history-select.ts`), stored as codes. */
export const SELECTION_REASONS = ['NEW_FACTS_CUT', 'NO_WITNESS'] as const;
export type SelectionReason = (typeof SELECTION_REASONS)[number];
/**
 * Reasoning roadmap I4.H: the explanation dismissals a book keeps at most; past it the oldest go first (an explanation
 * whose dismissal went shows again). Far past what one night explains (at most `CONTINUITY_LIST_MAX` subjects).
 */
export const EXPLANATION_DISMISSALS_PER_BOOK_MAX = 2_000;
/**
 * Confirmed plant / pay-off links the Continuity page reads for the threads it shows (5.3; 5.H-b, issue #75 item 3:
 * one more is read, so a cut is named — `threads.linksCut` — and no thread is called an unpaid setup on a cut read).
 */
export const CONTINUITY_THREAD_LINKS_READ_MAX = 1_000;
/** Thread candidates one bible fact call may return, and open promises it is shown (to suggest one paid off). */
export const THREADS_PER_CALL_MAX = 6;
export const OPEN_THREADS_SHOWN_MAX = 20;

export const THREAD_PROPOSAL_OPS = ['NEW_THREAD', 'SET_STATE'] as const;
export const THREAD_PROPOSAL_STATUSES = ['PENDING', 'ACCEPTED', 'REJECTED'] as const;

/** Stale flags. */
export const STALE_FLAG_STATUSES = ['OPEN', 'DISMISSED', 'CLEARED'] as const;
/** Fields of the stale entry a grill session challenges at most (each once; a challenge a round). */
export const STALE_CHALLENGES_MAX = 6;
/** The change shown to a grill session's question generator, characters at most. */
export const STALE_CHANGE_MAX_CHARS = 6_000;

/** THE NIGHTLY DEEP CHECK (D28). */
export const CONTINUITY_RUN_STATUSES = ['QUEUED', 'RUNNING', 'DONE', 'STOPPED', 'SKIPPED', 'FAILED'] as const;
export type ContinuityRunStatus = (typeof CONTINUITY_RUN_STATUSES)[number];

/** How a night's run ended or paused (the migration's CHECK holds the same list). */
export const CONTINUITY_OUTCOMES = [
    /** The pass completed: every live fact up to its target has been checked. */
    'OK',
    /** The night's bound was reached with subjects left: the pass goes on tomorrow from its cursor. Not a failure. */
    'PAGED',
    /** The book holds no live fact (rule 6: nothing was checked, so nothing is reported clean). */
    'NO_FACTS',
    /** Nothing changed since the last complete pass. */
    'NOTHING_NEW',
    'BOOK_DELETED',
    /** No member may edit the bible (no call is made on nobody's behalf). */
    'NO_ACTOR',
    /** The workspace's monthly ceiling (D10): resumable, never a failure (the D27 addendum's rule). */
    'CEILING',
    /** The workspace's NIGHTLY SHARE of the month is spent (D28 addendum): resumable, never a failure; the book waits for the next night. */
    'NIGHTLY_CAP',
    /** `AI_DISABLED=1`: resumable. */
    'KILL_SWITCH',
    /** No model call can be made in this deployment: resumable. */
    'AI_UNAVAILABLE',
    /** No evaluation record this deployment accepts (D11): the rules still ran; the deep step waits. */
    'NOT_EVALUATED',
    /** The workspace's model-call minute stayed full (D17): resumable. */
    'MODEL_RATE_LIMITED',
    /** A call failed: resumable from the cursor. */
    'CALL_FAILED',
    /** The facts (or the answer about them) tripped the guard: the night stops, and the pass resumes past that page tomorrow. */
    'GUARD_REFUSED',
    /** Even the smallest call (one subject's facts, cut) is past the per-call budget: resumable once a cheaper model is configured. */
    'CALL_OVER_BUDGET',
    /** The worker shut down mid-run: resumable. */
    'ABORTED',
    /** A claim whose worker died: resumable. */
    'CLAIM_EXPIRED',
    'INTERNAL',
    /** Phase 7.1 (D43 item 3): the workspace's plan does not include deep-tier calls: the rules ran; the deep step is skipped, never failed. */
    'PLAN_EXCLUDES_DEEP',
    /** The 7.1 review (#97): the book is read-only on the workspace's plan: the night checks nothing and writes nothing (never a failure). */
    'BOOK_READ_ONLY',
] as const;
export type ContinuityOutcome = (typeof CONTINUITY_OUTCOMES)[number];

/** Outcomes that stop a run resumably and count as no failure (the ceiling, the switch, the deployment). */
export const UNCOUNTED_CONTINUITY_STOPS: ReadonlySet<ContinuityOutcome> = new Set(['CEILING', 'NIGHTLY_CAP', 'KILL_SWITCH', 'AI_UNAVAILABLE', 'NOT_EVALUATED', 'PLAN_EXCLUDES_DEEP', 'BOOK_READ_ONLY']);

/**
 * THE NIGHTLY SHARE (D28 addendum, item 1, decided 2026-11-26): the deep check may spend at most this share of the
 * workspace's monthly ceiling (the one the ledger applies) a night — $5 of $50 — across all its books and concurrent
 * runs. Measured from the ledger: what deep continuity calls have charged (their records) and still hold (their live
 * reservations) in the night's window, checked before each call with its worst case and again by the ledger under its
 * spend lock as the call reserves. A book past it waits for the next night (least recently checked first); the rules,
 * which are free, still run.
 */
export const CONTINUITY_NIGHTLY_SHARE = 0.1;
/** The night's window: calls started this long before a run's claim count against its share (one night; a nightly schedule is 24 h apart). */
export const CONTINUITY_NIGHT_WINDOW_MS = 12 * 60 * 60 * 1000;

/**
 * ONE NIGHT'S BOUND, per book (D28): at most `CONTINUITY_CALLS_PER_NIGHT` deep calls, each over at most
 * `CONTINUITY_FACTS_PER_CALL_MAX` facts and inside the per-call cost budget (`prompt.ts`). Subjects are taken in a
 * stable order (kind, then name, then id) from the pass's cursor, whole where they fit; a subject with more facts
 * than one call holds is cut into calls of its own. So a night covers about two hundred facts of a book, a
 * thousand-fact book's first pass takes about five nights, and every pass after it covers only what changed.
 * Justified in the 4.2 note: at the deep tier's rates the worst case of a night is at most $1.50 a changed book (two calls at the per-call budget),
 * the typical case a tenth of that, inside the $50 monthly ceiling (D10).
 */
export const CONTINUITY_CALLS_PER_NIGHT = 2;
export const CONTINUITY_FACTS_PER_CALL_MAX = 100;
/** The fewest facts a call is cut down to (to fit its budget) before the run stops CALL_OVER_BUDGET. */
export const CONTINUITY_FACTS_PER_CALL_MIN = 10;
/** A book's live facts the nightly run reads at most (the rule sweep and the pass's subject list; a cut is counted). */
export const CONTINUITY_FACTS_READ_MAX = 4_000;
/**
 * How the rest of an oversized entry's call was filled (search by meaning, 1 January 2027; `metrics.selection.fill`, a
 * count of answered calls by code): BY_MEANING; NO_ROOM, the new facts and their witnesses having left no place to fill
 * (the same call either way); or NEWEST FIRST because the closest facts would have put the call over its budget and the
 * newest do not (OVER_BUDGET), there was no older fact to order (NOTHING_OLDER: a first pass, a retried entry), the
 * deployment embeds nothing, it embeds with another model than the one measured, a fact had no stored vector (it is
 * queued to be embedded again), the entry holds draft facts (never embedded), or the vectors could not be read.
 */
export const SELECTION_FILLS = ['BY_MEANING', 'NO_ROOM', 'OVER_BUDGET', 'NOTHING_OLDER', 'NO_EMBEDDER', 'OTHER_EMBEDDER', 'VECTORS_MISSING', 'DRAFT_FACTS', 'READ_FAILED'] as const;
export type SelectionFill = (typeof SELECTION_FILLS)[number];
/** The facts without a stored vector one entry's read queues to be embedded again at most, a night; the rest the nights after. */
export const SIMILARITY_REQUEUE_MAX = 1_000;
/**
 * D35 addendum A: a book's live DRAFT facts the deep check reads at most when its author turned that on, and how many
 * of one subject's (its newest) join that subject's bible facts in a call — so a long manuscript never pushes a
 * subject's canon out of its page. The per-subject bound is applied in the read itself, so one subject's draft never
 * takes another's room. Past a subject's bound the cut is counted on the run; past the read's, the page says so and is
 * not complete.
 */
export const CONTINUITY_DRAFT_FACTS_READ_MAX = 2_000;
export const CONTINUITY_DRAFT_FACTS_PER_SUBJECT_MAX = 30;
/**
 * Contradictions one night's rule sweep proposes at most for a book: a SAFETY BOUND. The rules re-read the whole book
 * every night and skip every pair already proposed, so what is past it is proposed on the nights that follow. It
 * should rarely bind: since the D28 addendum an undated place or piece of knowledge clashes with nothing by rule (one
 * subject's few hundred undated whereabouts made tens of thousands of pairs, whose writes ran past the transaction's
 * timeout); only many facts that all stand at one stated time or position can still reach it.
 */
export const CONTINUITY_PROPOSALS_PER_RUN_MAX = 1_000;
/**
 * A pass's target is this long before its run's claim: a fact stamped just before the claim may commit just after the
 * run read the book, and a pass covering through the claim would skip it for ever. Facts inside the margin are covered
 * by the next pass (the book stays due for them).
 */
export const CONTINUITY_PASS_SETTLE_MS = 15 * 60 * 1000;
/** Books the nightly dispatcher queues at most a night, across workspaces (fair-shared). */
export const CONTINUITY_DISPATCH_MAX = 500;
/** A QUEUED or RUNNING run with no sign of life for this long was lost: the next night queues the book again. */
export const STALE_CONTINUITY_RUN_MS = 6 * 60 * 60 * 1000;

/**
 * THE NIGHT A DISPATCH IS FOR (4.H-a, #62 item 4): the UTC date twelve hours before it, `YYYY-MM-DD`. The schedule
 * fires at 02:23 UTC, so a night's dispatch and any repeat of it before 14:00 UTC the next day share one key, and a
 * book is queued at most once a night (`ContinuityRun.nightKey`, a partial unique index): a second dispatch queues
 * nothing for a book mid-pass (or any book) already queued that night.
 */
export function continuityNightKey(at: Date): string {
    return new Date(at.getTime() - 12 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * A PAGE THAT CAN NEVER SUCCEED (4.H-a, #62 item 3): the page at the pass's cursor that failed this many nights in a
 * row — every call of it over the per-call budget (CALL_OVER_BUDGET) or failing (an answer that is always invalid, a
 * provider that always refuses it) — is PASSED OVER: the cursor moves past its subjects, which are counted
 * (`ContinuityCheck.parkedSubjects`) and shown on the Continuity page, so the pass goes on and the book is never
 * reported fully checked in silence. A night that gets past the page resets the count.
 */
export const CONTINUITY_PAGE_FAILURES_MAX = 3;

/**
 * PASSED-OVER SUBJECTS ARE REMEMBERED (owner decision 2026-11-27, D32). A subject the nightly check passes over —
 * parked after `CONTINUITY_PAGE_FAILURES_MAX` failed nights, or refused by the guard — is stored on the check
 * (`ContinuityCheck.passedOver`, its order key, at most this many; past it `passedOverCut` makes the next pass check
 * every subject again), retried in the next pass, and removed once a page covering it succeeds. A pass is never
 * reported complete while any is outstanding (rule 6), and the Continuity page shows how many are.
 */
export const CONTINUITY_PASSED_OVER_MAX = 500;
/**
 * A book with nothing new but subjects outstanding is queued again for a pass this long after its last run (a weekly
 * retry, so a subject that fails every night is not paid for every night); a book that changes is queued the next
 * night as ever, and its pass retries them too.
 */
export const CONTINUITY_PASSED_OVER_RETRY_MS = 7 * 24 * 60 * 60 * 1000;

/** Add `keys` to a stored passed-over list (bounded): the list, and whether it overflowed. */
export function withPassedOver(list: readonly string[], keys: readonly string[]): { list: string[]; cut: boolean } {
    const out = [...list];
    let cut = false;
    for (const k of keys) {
        if (out.includes(k)) continue;
        if (out.length >= CONTINUITY_PASSED_OVER_MAX) cut = true;
        else out.push(k);
    }
    return { list: out, cut };
}

/** The kinds of fact the continuity check reads (4.1's bible kinds, the author's explanations, confirmed book-library source facts). */
export const CONTINUITY_FACT_KINDS = ['BIBLE_VERSION', 'RELATION_VERSION', 'AUTHOR_RESOLUTION', 'SOURCE_CHUNK'] as const;

/** Placed elements the story clock reads at most (D25); past it no fact gets a position and the stated times decide. */
export const CLOCK_ELEMENTS_MAX = 2_000;
