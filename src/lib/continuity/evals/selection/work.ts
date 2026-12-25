/**
 * WHAT A SELECTION COSTS TO PLAN (reasoning roadmap I5.2 and "Measure the whole cost"). Pure.
 *
 * COUNTED, and held by a test: how often the plan of one entry reads a fact's arrival or its statement, and how many
 * pairs it judges, against the newest-first plan of the same entry. A count is the same on every machine.
 *
 * TIMED, and only reported (`timePlans`, review finding C2): five warm-up runs, thirty measured, the median, the 95th
 * percentile and the memory the runs left. No test and no gate reads a time.
 */
import { performance } from 'node:perf_hooks';
import { selectHistory } from '../../history-select';
import { planNight } from '../../night-plan';
import { CONTINUITY_FACTS_PER_CALL_MAX, CONTINUITY_FACTS_PER_CALL_MIN } from '../../vocabulary';
import { ARM_SELECTORS, type ArmName } from './arms';
import { mulberry32, type SelectionCase } from './cases';
import { errands } from './fresh-cases';
import { passSubjects, planPass, readOrder, selectionWorstCase, SHIPPED_LIMITS } from './pipeline';

export interface PlanWork {
    /** Reads of a fact's arrival: what sorting and every arrival test cost. */
    readonly arrivalReads: number;
    /** Reads of a fact's statement: each is one split into words. */
    readonly statementReads: number;
    /** Pairs of facts judged (they share a word and a related predicate). Zero for newest-first. */
    readonly pairsJudged: number;
}

/** The plan of ONE entry of `facts` facts, `fresh` of them new to the pass: one call, chosen by the plan named. */
export function planWork(plan: 'NEWEST_FIRST' | 'TYPED', facts: number, fresh: number): PlanWork {
    let arrivalReads = 0;
    let statementReads = 0;
    let pairsJudged = 0;
    const rows = errands(mulberry32(facts), 'Una', facts, new Set()).map((f, i) => ({
        id: `f${String(i).padStart(5, '0')}`,
        predicate: f.predicate as string,
        storyTimeFrom: null,
        storyTimeTo: null,
        get createdAt() {
            arrivalReads++;
            return i;
        },
        get statement() {
            statementReads++;
            return f.statement;
        },
    }));
    const { calls } = planNight({
        subjects: [{ key: 'CHARACTER:a', facts: rows }],
        cursor: null,
        maxCalls: 1,
        maxFacts: CONTINUITY_FACTS_PER_CALL_MAX,
        minFacts: CONTINUITY_FACTS_PER_CALL_MIN,
        budget: Number.MAX_SAFE_INTEGER,
        worst: () => 0,
        ...(plan === 'TYPED'
            ? {
                  selectOversized: (all: readonly (typeof rows)[number][], maxFacts: number) =>
                      selectHistory({
                          facts: all,
                          maxFacts,
                          changedSince: facts - fresh - 1,
                          comparable: () => {
                              pairsJudged++;
                              return true;
                          },
                      }).facts,
              }
            : {}),
    });
    if (calls[0]?.facts.length !== Math.min(facts, CONTINUITY_FACTS_PER_CALL_MAX)) throw new Error('PLAN_WORK: the entry was not planned');
    return { arrivalReads, statementReads, pairsJudged };
}

export const TIMING_WARMUPS = 5;
export const TIMING_RUNS = 30;

export interface PlanTiming {
    readonly arm: ArmName;
    readonly medianMs: number;
    readonly p95Ms: number;
    /** Heap in use after the measured runs less before them, in MiB: a reading that depends on when memory was collected. */
    readonly heapMiB: number;
}

/** The wall clock of planning every case's pass (the reads and the rules left out). Reported, never judged. */
export function timePlans(arm: ArmName, cases: readonly SelectionCase[]): PlanTiming {
    const sel = ARM_SELECTORS[arm];
    const prepared = cases.map((c) => ({ c, subjects: passSubjects(c, readOrder(c.facts).slice(0, SHIPPED_LIMITS.readMax)) }));
    const once = () => {
        for (const { c, subjects } of prepared) planPass(subjects, SHIPPED_LIMITS, { worst: selectionWorstCase, budget: c.budget ?? Number.MAX_SAFE_INTEGER }, sel?.(c));
    };
    for (let i = 0; i < TIMING_WARMUPS; i++) once();
    const before = process.memoryUsage().heapUsed;
    const runs = Array.from({ length: TIMING_RUNS }, () => {
        const start = performance.now();
        once();
        return performance.now() - start;
    }).sort((a, b) => a - b);
    const heap = process.memoryUsage().heapUsed - before;
    return { arm, medianMs: (runs[TIMING_RUNS / 2 - 1] + runs[TIMING_RUNS / 2]) / 2, p95Ms: runs[Math.ceil(0.95 * TIMING_RUNS) - 1], heapMiB: heap / 1024 / 1024 };
}
