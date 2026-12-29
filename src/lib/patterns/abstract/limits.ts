/**
 * THE ABSTRACTION'S BOUNDS (Phase 8.1, `docs/patterns/ROADMAP.md`, 8.1; D52, D67, D91): every number the abstraction
 * reads, in one place, each with why. Nothing here is read from the environment: a bound is a reviewed constant.
 *
 * The abstraction turns a work's accepted occurrences into candidate patterns. It shows the model tagged code lines in
 * windows (`lines.ts`, `windows.ts`), reads its answer item by item (`schema.ts`), and keeps a candidate only once code has
 * reduced it to its core (`core.ts`), named it by its canonical form (`canonical.ts`) and found it in the whole work.
 *
 * Client-safe: plain numbers and strings.
 */

// ─── Windows and lines ──────────────────────────────────────────────────────────────────────────────────────────────

/** Occurrence lines one call is shown at most (the roadmap's window). */
export const ABSTRACT_LINES_PER_CALL = 400;
/** The smallest window the planner halves to (400, 200, 100, 50) before it sheds context instead. */
export const ABSTRACT_LINES_MIN = 50;
/** Context lines (ties, frames, story pairs) one call is shown at most: half a window. */
export const ABSTRACT_CONTEXT_LINES_PER_CALL = 200;
/**
 * Bytes one rendered line may hold. A test renders every move at the widest tags (six digits), the longest locator and
 * every slot filled, and holds each line to it; a longer line is a programming error (`lines.ts` throws).
 */
export const ABSTRACT_LINE_BYTES_MAX = 160;

// ─── The work ───────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A whole work's accepted occurrences at most. The caller reads one past it; past it the run is refused
 * (WORK_TOO_LARGE), never cut, because a kept pattern is verified over the whole work.
 */
export const ABSTRACT_WORK_OCCURRENCES_MAX = 10_000;
/** Units an author's own work may list at most (a catalogue work has at most the Divine Comedy's 100). */
export const ABSTRACT_WORK_UNITS_MAX = 2_000;
/**
 * Entities, ties, frames and story-order pairs a work may hold at most. Ours, beside the spec's two bounds above: they
 * keep every tag within six digits (so a line stays within `ABSTRACT_LINE_BYTES_MAX`) and bound the work a run does
 * before it calls anything. Past one the run is refused WORK_TOO_LARGE, as for occurrences.
 */
export const ABSTRACT_WORK_ENTITIES_MAX = 20_000;
export const ABSTRACT_WORK_TIES_MAX = 10_000;
export const ABSTRACT_WORK_FRAMES_MAX = 2_000;
export const ABSTRACT_WORK_STORY_PAIRS_MAX = 10_000;
/** An offset past it is refused (OFFSET_TOO_LARGE): it keeps an own work's locator within ten digits. */
export const ABSTRACT_OFFSET_MAX = 9_999_999_999;
/**
 * Names and aliases the run checks a model's wording against (NAMES_A_FIGURE). Past it the run is refused
 * (FIGURE_NAMES_TOO_MANY), because a name left unchecked could reach a label.
 */
export const ABSTRACT_FIGURE_NAMES_MAX = 5_000;
/** One name or alias, in characters, after `plainLine`; a raw name past four times it is refused before it is read. */
export const ABSTRACT_FIGURE_NAME_MAX_CHARS = 200;

// ─── One answer ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** Rules one answer may propose; the output schema admits twice as many, and the seventh on is OVER_LIMIT. */
export const ABSTRACT_RULES_PER_CALL_MAX = 6;
/** Occurrence tags one step may rest on; the schema admits twice as many. */
export const ABSTRACT_CITES_PER_STEP_MAX = 8;
export const ABSTRACT_TIES_PER_RULE_MAX = 3;
export const ABSTRACT_FRAMES_PER_RULE_MAX = 2;
export const ABSTRACT_CONSTRAINTS_PER_RULE_MAX = 12;
/** A label's characters after `plainLine`; the schema admits four times as many, so a longer one is refused, never cut. */
export const ABSTRACT_LABEL_MAX = 60;
/** A definition's characters after `plainLine`; the schema admits four times as many. */
export const ABSTRACT_DEFINITION_MAX = 200;

// ─── The call (rule 9) ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The call's output budget: six rules are about 2,700 tokens of JSON, and the deep tier thinks at effort high inside the
 * same budget. A truncated answer is not repaired and fails its case.
 */
export const PATTERN_ABSTRACT_MAX_OUTPUT_TOKENS = 8_000;
/**
 * One call's cost budget, $2 on the deep tier, ENFORCED (as 4.1 and 4.3 enforce theirs): a window whose worst case
 * (`cost.ts`: the first attempt and 2.1's one repair, every UTF-8 byte a token, the whole output budget twice) does not
 * fit is halved, then shown less context, and a window that fits at none of those is never sent (CALL_OVER_BUDGET). A
 * full window of typical lines is about $1.80 at worst.
 */
export const PATTERN_ABSTRACT_CALL_COST_BUDGET_MICRO_USD = 2_000_000;

// ─── Code's reasoning over a candidate ──────────────────────────────────────────────────────────────────────────────

/**
 * Candidate assignments one homomorphism search may try (`homomorphism.ts`): past it the search answers UNDECIDED, which
 * keeps a unit in minimisation and reads UNDECIDED in a comparison, never a wrong answer.
 */
export const HOM_NODES_MAX = 20_000;
/** Refinements one canonical-form search may make (`canonical.ts`): past it the candidate is kept NOT_CANONICALISED. */
export const CANON_NODES_MAX = 4_096;
/** Tuples whose further witnesses the generality floor reads at most, per candidate. */
export const FLOOR_FURTHER_TUPLES_MAX = 8;
/**
 * Candidates verified in one program: two heads each, 32 equations of the engine's 64, so a program never stands at its
 * limit: at 32 a batch would hold exactly 64, and one more head a later change gave each candidate would make the
 * engine refuse every batch.
 */
export const VERIFY_BATCH_CANDIDATES_MAX = 16;
/** Calls in a row that may fail by timeout, provider or invalid output before the run stops PROVIDER_FAILING. */
export const ABSTRACT_FAILURES_IN_A_ROW_MAX = 3;
/**
 * The canonical form's version, inside the hashed encoding: a change to the encoding, or to what a core is named over,
 * moves every hash. 2: cores minimised with the required slots chased, and named with their idle required bindings read
 * away (`homomorphism.ts`).
 */
export const PATTERN_CANONICAL_VERSION = 2;

// ─── The prompt and its evaluation (D11, D67, D88, D91) ─────────────────────────────────────────────────────────────

/** A version triple: the D53 guard admits a dotted number followed by another full stop and a digit. */
export const PATTERN_ABSTRACT_PROMPT_VERSION = 'pattern-abstract.8.1.5';
export const PATTERN_ABSTRACT_PROMPT_ID = 'patterns.abstract';
/** The purpose every call records (`AiCallLog`): the prompt's id. */
export const PATTERN_ABSTRACT_PURPOSE = PATTERN_ABSTRACT_PROMPT_ID;

/**
 * D91 (owner decision of 2026-12-28): the abstraction's record is graded at SET level on what code KEEPS. At least this
 * share of the set's seeded patterns is RECOVERED (equivalent under containment both ways; MORE_GENERAL and
 * MORE_SPECIFIC are reported, never counted as recovered).
 */
export const PATTERN_ABSTRACT_RECOVERY_BAR = 0.8;
/**
 * D91: at least this share of the kept cores is RELATED to a seed of its own case (RECOVERED, MORE_SPECIFIC or
 * MORE_GENERAL) and hits no decoy: precision as D91 states it, a kept rule related to a seed, so a rule that matches
 * no seed and no decoy is imprecise, never precise by default. Every adversarial case must pass too, and a record with
 * nothing graded fails.
 */
export const PATTERN_ABSTRACT_PRECISION_BAR = 0.8;
/**
 * What the set's Evals run may need at most (first attempts plus the dearest call), $8, held by test: this set's share of
 * 8.1's one dispatch under the owner's Evals spend for Phase 8 (D88: $100 in all, 8.1 at about $23 at most).
 */
export const PATTERN_ABSTRACT_EVAL_NEEDED_MAX_MICRO_USD = 8_000_000;
/**
 * The record replay's whole budget: the record gate replays every case at every boot, so the
 * replay is bounded as a whole, never per candidate alone. Homomorphism and canonical-form nodes spent across the record
 * (each search draws on one shared `NodeBudget`), and engine work units summed over its evaluations; past either the
 * record is refused REPLAY_TOO_LARGE. A real model's answers spend a small fraction of each; a test counts the
 * committed record's replay against them.
 */
export const PATTERN_ABSTRACT_REPLAY_NODES_MAX = 1_000_000;
export const PATTERN_ABSTRACT_REPLAY_ENGINE_WORK_MAX = 20_000_000;
