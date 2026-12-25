/**
 * THE DEEP CHECK'S SELECTION, REPLAYED (reasoning roadmap I0). Pure: no model, no database.
 *
 * Reproduces what `continuity-check.ts` does between reading a book's live facts and making its deep calls, over a
 * benchmark case, so a selection can be measured without either:
 *
 *   1. THE READ: live non-draft facts cut at `CONTINUITY_FACTS_READ_MAX` (`ContinuityFactRepository.listLiveForBook`),
 *      in one of three orders (`ReadMode`): NEWEST_FIRST (when each fact ARRIVED, descending: production since
 *      2026-12-24, a cut drops the facts that reached the check first), BY_CREATION (when each row was WRITTEN, the
 *      2026-12-13 fact-loss fix: a source fact written long ago and confirmed tonight could fall past the cut) or
 *      SHIPPED_V1 (subject, statedAt ascending, before that: a cut dropped whole later subjects and the NEWEST facts of
 *      the subject at the boundary). Each subject's facts reach the planner in the order the job gives them (newest
 *      arrival first; read order in SHIPPED_V1).
 *   2. THE RULE SWEEP: `detectRuleContradictions` over what was read, its per-subject group cut at 400 in read order
 *      (NEWEST_FIRST compares the newest 400, SHIPPED_V1 compared the oldest). The benchmark records which facts the
 *      sweep never compared.
 *   3. THE PASS: every subject with a fact arrived since `coveredThrough`, its facts in read order, paged by the real
 *      `planNight` night after night (cursor carried) until nothing remains; a subject the budget blocks is passed over
 *      as production does once it has failed `CONTINUITY_PAGE_FAILURES_MAX` nights.
 *
 * Draft facts are not modelled here (no case carries one): their read and per-subject cap are a separate path.
 *
 * The planner's cost function is by default the benchmark's own (`selectionWorstCase`: characters plus a fixed line
 * overhead), not the deployed model's price: a case that needs budget pressure states its budget in those units.
 * `real-cost.ts` gives the production price and the production budget instead (`costing`), which is the only way to see
 * the halvings a real night makes.
 */
import { detectRuleContradictions, type RuleFact } from '../../rules';
import { planNight, subjectOrderKey, type NightPlan, type PlannedFact } from '../../night-plan';
import { CONTINUITY_CALLS_PER_NIGHT, CONTINUITY_FACTS_PER_CALL_MAX, CONTINUITY_FACTS_PER_CALL_MIN, CONTINUITY_FACTS_READ_MAX } from '../../vocabulary';
import type { SelectionCase, SelectionFact } from './cases';

/** The rule sweep's per-subject group (`detectRuleContradictions`' default). */
export const RULE_GROUP_MAX = 400;
/** Nights a pass may take in the replay before it is reported unfinished. */
const MAX_NIGHTS = 500;

export interface PipelineLimits {
    readonly maxCalls: number;
    readonly maxFacts: number;
    readonly minFacts: number;
    readonly readMax: number;
    readonly ruleGroupMax: number;
}

export const SHIPPED_LIMITS: PipelineLimits = Object.freeze({
    maxCalls: CONTINUITY_CALLS_PER_NIGHT,
    maxFacts: CONTINUITY_FACTS_PER_CALL_MAX,
    minFacts: CONTINUITY_FACTS_PER_CALL_MIN,
    readMax: CONTINUITY_FACTS_READ_MAX,
    ruleGroupMax: RULE_GROUP_MAX,
});

export interface PlannedSelectionFact extends PlannedFact {
    readonly fact: SelectionFact;
}

/**
 * Picks the facts of an oversized subject for its call (I1's hook into `planNight`). Absent: the shipped newest-first
 * cut. Receives the subject's facts and the number the call holds; returns them in the order a halving should keep.
 */
export type OversizedSelector = (facts: readonly PlannedSelectionFact[], maxFacts: number) => PlannedSelectionFact[];

/** What a call costs and how much one may: the benchmark's units by default, production's from `real-cost.ts`. */
export interface Costing {
    readonly worst: (facts: readonly { readonly fact: SelectionFact }[]) => number;
    readonly budget: number;
}

/** One night of the replay: where the pass stood, the calls made and what each could cost, and where it stood after. */
export interface NightReplay {
    readonly cursorBefore: string | null;
    readonly cursor: string | null;
    readonly calls: ReadonlyArray<{ readonly subjectKeys: readonly string[]; readonly facts: number; readonly worstCase: number }>;
    /** Facts of subjects that did not go whole that no call of this night was shown. */
    readonly cut: number;
    /** The subject no call could carry inside the budget (passed over), or null. */
    readonly blocked: string | null;
}

export interface PassReplay {
    /** Every planned call of the pass, in order: the ids it shows. */
    readonly calls: ReadonlyArray<readonly string[]>;
    readonly nights: number;
    readonly nightly: readonly NightReplay[];
    /** Facts the 4,000-fact read did not return. */
    readonly readCut: ReadonlySet<string>;
    /** Facts read but outside the rule sweep's per-subject group. */
    readonly ruleHidden: ReadonlySet<string>;
    /** Rule pairs the sweep raised, and those it would raise with no group cap (the cap's cost). */
    readonly rulePairs: ReadonlyArray<readonly [string, string]>;
    readonly rulePairsUncapped: ReadonlyArray<readonly [string, string]>;
    /** Subjects the budget blocked (passed over). */
    readonly blocked: ReadonlySet<string>;
    /** Facts planNight counted as cut (oversized subjects and halving). */
    readonly cut: number;
    /** Facts sent to the model across the pass (counted work). */
    readonly factsSent: number;
    /** True when the replay stopped at `MAX_NIGHTS` with subjects left. */
    readonly unfinished: boolean;
    /**
     * NEW facts (arrived after `coveredThrough`) that the pass lost: never read (the read cap), never compared by a rule
     * (the rule group), or never shown in a deep call although their subject was in the pass (window cut, halving).
     * The 2026-12-13 fix exists to hold all three at zero.
     */
    readonly newFactsLost: { readonly unread: number; readonly uncompared: number; readonly unshown: number };
}

/** The benchmark's per-call cost: characters plus a fixed overhead a line. */
export function selectionWorstCase(facts: readonly { fact: SelectionFact }[]): number {
    let n = 0;
    for (const f of facts) n += f.fact.statement.length + 40;
    return n;
}

function asRule(f: SelectionFact): RuleFact {
    return { id: f.id, predicate: f.predicate, subjectElementId: f.subjectId, objectLiteral: f.objectLiteral, statement: f.statement, storyTimeFrom: f.storyTimeFrom, storyTimeTo: f.storyTimeTo, ownerElementId: null };
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Which order the fact read uses (the header): today's, or one of the two shipped before it. */
export type ReadMode = 'NEWEST_FIRST' | 'BY_CREATION' | 'SHIPPED_V1';

const writtenAt = (f: SelectionFact): number => f.createdAt ?? f.arrivedAt;

/** The read's order (`listLiveForBook`): arrival descending, then id; or one of the orders before it. */
export function readOrder(facts: readonly SelectionFact[], mode: ReadMode = 'NEWEST_FIRST'): SelectionFact[] {
    const live = [...facts].filter((f) => !f.draft);
    if (mode === 'SHIPPED_V1') return live.sort((a, b) => cmp(a.subjectId, b.subjectId) || a.statedAt - b.statedAt || cmp(a.id, b.id));
    const at = mode === 'NEWEST_FIRST' ? (f: SelectionFact) => f.arrivedAt : writtenAt;
    return live.sort((a, b) => at(b) - at(a) || cmp(a.id, b.id));
}

type PassSubject = { key: string; facts: PlannedSelectionFact[] };

/** The pass's subjects: those with a fact new since the coverage, their facts as the job hands them to the planner. */
export function passSubjects(c: SelectionCase, read: readonly SelectionFact[], mode: ReadMode = 'NEWEST_FIRST'): PassSubject[] {
    const bySubject = new Map<string, SelectionFact[]>();
    for (const f of read) {
        const list = bySubject.get(f.subjectId);
        if (list) list.push(f);
        else bySubject.set(f.subjectId, [f]);
    }
    const subjects: PassSubject[] = [];
    for (const [sid, list] of bySubject) {
        if (!list.some((f) => f.arrivedAt > c.coveredThrough)) continue;
        const facts = mode === 'SHIPPED_V1' ? list : [...list].sort((a, b) => b.arrivedAt - a.arrivedAt || cmp(a.id, b.id));
        subjects.push({ key: subjectOrderKey(list[0].subjectKind, sid), facts: facts.map((f) => ({ id: f.id, createdAt: f.arrivedAt, fact: f })) });
    }
    return subjects;
}

/** The pass, night after night, the cursor carried (`passCursor`), as the job does. */
export function planPass(subjects: readonly PassSubject[], limits: PipelineLimits, costing: Costing, selectOversized?: OversizedSelector) {
    const calls: string[][] = [];
    const nightly: NightReplay[] = [];
    const blocked = new Set<string>();
    let cursor: string | null = null;
    let finished = subjects.length === 0;
    while (!finished && nightly.length < MAX_NIGHTS) {
        const plan: NightPlan<PlannedSelectionFact> = planNight<PlannedSelectionFact>({
            subjects,
            cursor,
            maxCalls: limits.maxCalls,
            maxFacts: limits.maxFacts,
            minFacts: limits.minFacts,
            budget: costing.budget,
            worst: costing.worst,
            ...(selectOversized ? { selectOversized } : {}),
        });
        for (const call of plan.calls) calls.push(call.facts.map((f) => f.id));
        const cursorBefore: string | null = cursor;
        // A blocked subject is passed over (production: after CONTINUITY_PAGE_FAILURES_MAX failed nights): the cursor moves past it.
        const past: string | null = plan.calls.length === 0 ? plan.blockedKey : null;
        if (past) blocked.add(past);
        cursor = past ?? plan.cursor;
        nightly.push({ cursorBefore, cursor, calls: plan.calls.map((call) => ({ subjectKeys: call.subjectKeys, facts: call.facts.length, worstCase: costing.worst(call.facts) })), cut: plan.cut, blocked: past });
        if (plan.calls.length === 0 && !past) break;
        finished = past ? !subjects.some((s) => s.key > past) : plan.remaining === 0;
    }
    return { calls, nightly, blocked, finished };
}

type RulePairs = ReturnType<typeof detectRuleContradictions>['pairs'];
/** The rule sweep depends on what was read, never on the arm: made once for a case however many arms are replayed. */
const sweeps = new WeakMap<readonly SelectionFact[], Map<string, { capped: RulePairs; uncapped: RulePairs }>>();

function ruleSweeps(facts: readonly SelectionFact[], read: readonly SelectionFact[], key: string, groupMax: number): { capped: RulePairs; uncapped: RulePairs } {
    const held = sweeps.get(facts) ?? new Map<string, { capped: RulePairs; uncapped: RulePairs }>();
    sweeps.set(facts, held);
    let found = held.get(key);
    if (!found) {
        const rows = read.map(asRule);
        held.set(key, (found = { capped: detectRuleContradictions(rows, undefined, groupMax).pairs, uncapped: detectRuleContradictions(rows, undefined, Number.MAX_SAFE_INTEGER).pairs }));
    }
    return found;
}

export interface ReplayOptions {
    readonly limits?: PipelineLimits;
    readonly mode?: ReadMode;
    readonly selectOversized?: (c: SelectionCase) => OversizedSelector;
    /** Default: the benchmark's own units and the case's own budget. */
    readonly costing?: Costing;
}

export function replayPass(c: SelectionCase, opts: ReplayOptions = {}): PassReplay {
    const limits = opts.limits ?? SHIPPED_LIMITS;
    const mode = opts.mode ?? 'NEWEST_FIRST';
    const ordered = readOrder(c.facts, mode);
    const read = ordered.slice(0, limits.readMax);
    const readCut = new Set(ordered.slice(limits.readMax).map((f) => f.id));

    // The rule sweep over what was read: which facts its group cap leaves uncompared, and what the cap costs.
    const ruleHidden = new Set<string>();
    const seen = new Map<string, number>();
    for (const f of read) {
        const n = (seen.get(f.subjectId) ?? 0) + 1;
        seen.set(f.subjectId, n);
        if (n > limits.ruleGroupMax) ruleHidden.add(f.id);
    }
    const { capped, uncapped } = ruleSweeps(c.facts, read, `${mode}|${limits.readMax}|${limits.ruleGroupMax}`, limits.ruleGroupMax);

    const subjects = passSubjects(c, read, mode);
    const { calls, nightly, blocked, finished } = planPass(subjects, limits, opts.costing ?? { worst: selectionWorstCase, budget: c.budget ?? Number.MAX_SAFE_INTEGER }, opts.selectOversized?.(c));
    return {
        calls,
        nights: nightly.length,
        nightly,
        readCut,
        ruleHidden,
        rulePairs: capped.map((p) => [p.a, p.b] as const),
        rulePairsUncapped: uncapped.map((p) => [p.a, p.b] as const),
        blocked,
        cut: nightly.reduce((n, x) => n + x.cut, 0),
        factsSent: calls.reduce((n, ids) => n + ids.length, 0),
        unfinished: !finished,
        newFactsLost: (() => {
            const isNew = (f: SelectionFact) => f.arrivedAt > c.coveredThrough;
            const shown = new Set(calls.flat());
            const due = new Set(subjects.map((x) => x.key));
            const live = c.facts.filter((f) => !f.draft && isNew(f));
            return {
                unread: live.filter((f) => readCut.has(f.id)).length,
                uncompared: live.filter((f) => ruleHidden.has(f.id)).length,
                unshown: live.filter((f) => !readCut.has(f.id) && due.has(subjectOrderKey(f.subjectKind, f.subjectId)) && !shown.has(f.id)).length,
            };
        })(),
    };
}
