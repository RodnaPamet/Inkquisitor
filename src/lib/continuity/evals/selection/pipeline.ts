/**
 * THE DEEP CHECK'S SELECTION, REPLAYED (reasoning roadmap I0). Pure: no model, no database.
 *
 * Reproduces what `continuity-check.ts` does between reading a book's live facts and making its deep calls, over a
 * benchmark case, so a selection can be measured without either:
 *
 *   1. THE READ: live non-draft facts cut at `CONTINUITY_FACTS_READ_MAX` (`ContinuityFactRepository.listLiveForBook`),
 *      in one of two orders (`ReadMode`): NEWEST_FIRST (arrival descending, shipped since the 2026-12-13 fact-loss
 *      fix: a cut drops the book's oldest facts) or SHIPPED_V1 (subject, statedAt ascending, as shipped before it: a cut
 *      dropped whole later subjects and the NEWEST facts of the subject at the boundary). Each subject's facts reach
 *      the planner in the same order the job gives them (newest first in NEWEST_FIRST, read order in SHIPPED_V1).
 *   2. THE RULE SWEEP: `detectRuleContradictions` over what was read, its per-subject group cut at 400 in read order
 *      (the OLDEST 400 are compared). The run records `compared`, never the group `cut`; the benchmark records which
 *      facts the sweep never compared.
 *   3. THE PASS: every subject with a fact arrived since `coveredThrough`, its facts in read order, paged by the real
 *      `planNight` night after night (cursor carried) until nothing remains; a subject the budget blocks is passed over
 *      as production does once it has failed `CONTINUITY_PAGE_FAILURES_MAX` nights.
 *
 * Draft facts are not modelled here (no case carries one): their read and per-subject cap are a separate path.
 *
 * The planner's cost function is the benchmark's own (`selectionWorstCase`: characters plus a fixed line overhead),
 * not the deployed model's price: a case that needs budget pressure states its budget in those units.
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

export interface PassReplay {
    /** Every planned call of the pass, in order: the ids it shows. */
    readonly calls: ReadonlyArray<readonly string[]>;
    readonly nights: number;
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

/** Which order the fact read uses: as shipped today, or as shipped before the 2026-12-13 fact-loss fix. */
export type ReadMode = 'NEWEST_FIRST' | 'SHIPPED_V1';

/** The read's order (`listLiveForBook`): arrival descending, then id; or (SHIPPED_V1) subject, statedAt ascending, id. */
export function readOrder(facts: readonly SelectionFact[], mode: ReadMode = 'NEWEST_FIRST'): SelectionFact[] {
    const live = [...facts].filter((f) => !f.draft);
    return mode === 'NEWEST_FIRST'
        ? live.sort((a, b) => b.arrivedAt - a.arrivedAt || cmp(a.id, b.id))
        : live.sort((a, b) => cmp(a.subjectId, b.subjectId) || a.statedAt - b.statedAt || cmp(a.id, b.id));
}

export function replayPass(c: SelectionCase, opts: { limits?: PipelineLimits; mode?: ReadMode; selectOversized?: (c: SelectionCase) => OversizedSelector } = {}): PassReplay {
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
    const rules = detectRuleContradictions(read.map(asRule), undefined, limits.ruleGroupMax);
    const uncapped = detectRuleContradictions(read.map(asRule), undefined, Number.MAX_SAFE_INTEGER);

    // The pass: subjects with a fact new since coveredThrough, their facts in the order the job gives the planner.
    const bySubject = new Map<string, SelectionFact[]>();
    for (const f of read) {
        const list = bySubject.get(f.subjectId);
        if (list) list.push(f);
        else bySubject.set(f.subjectId, [f]);
    }
    const subjects: Array<{ key: string; facts: PlannedSelectionFact[] }> = [];
    for (const [sid, list] of bySubject) {
        if (!list.some((f) => f.arrivedAt > c.coveredThrough)) continue;
        subjects.push({ key: subjectOrderKey(list[0].subjectKind, sid), facts: list.map((f) => ({ id: f.id, createdAt: f.arrivedAt, fact: f })) });
    }
    const calls: string[][] = [];
    const blocked = new Set<string>();
    let cursor: string | null = null;
    let nights = 0;
    let cut = 0;
    let factsSent = 0;
    let finished = subjects.length === 0;
    // Night after night over the same pass, the cursor carried (`passCursor`), as the job does.
    while (!finished && nights < MAX_NIGHTS) {
        nights++;
        const plan: NightPlan<PlannedSelectionFact> = planNight<PlannedSelectionFact>({
            subjects,
            cursor,
            maxCalls: limits.maxCalls,
            maxFacts: limits.maxFacts,
            minFacts: limits.minFacts,
            budget: c.budget ?? Number.MAX_SAFE_INTEGER,
            worst: selectionWorstCase,
            ...(opts.selectOversized ? { selectOversized: opts.selectOversized(c) } : {}),
        });
        for (const call of plan.calls) {
            calls.push(call.facts.map((f) => f.id));
            factsSent += call.facts.length;
        }
        cut += plan.cut;
        if (plan.calls.length === 0 && plan.blockedKey) {
            // Passed over (production: after CONTINUITY_PAGE_FAILURES_MAX failed nights): the cursor moves past it.
            blocked.add(plan.blockedKey);
            cursor = plan.blockedKey;
            finished = !subjects.some((s) => s.key > plan.blockedKey!);
            continue;
        }
        if (plan.calls.length === 0) break;
        cursor = plan.cursor;
        finished = plan.remaining === 0;
    }
    return {
        calls,
        nights,
        readCut,
        ruleHidden,
        rulePairs: rules.pairs.map((p) => [p.a, p.b] as const),
        rulePairsUncapped: uncapped.pairs.map((p) => [p.a, p.b] as const),
        blocked,
        cut,
        factsSent,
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
