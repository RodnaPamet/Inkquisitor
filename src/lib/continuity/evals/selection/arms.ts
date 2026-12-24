/**
 * THE SELECTION BENCHMARK'S ARMS (reasoning roadmap I1). Pure.
 *
 *   NEWEST_FIRST    the planner with no hook: what production ran until 2026-12-18.
 *   SAME_PREDICATE  the simple alternative: the new facts, then older facts sharing a new fact's predicate, newest
 *                   first, then filler. No word test.
 *   TYPED           `selectHistory`, THE LIVE PLAN since 2026-12-18: related predicate ∧ a shared proposition word ∧
 *                   comparable story positions.
 *
 * The arms were FROZEN here before the holdout was run (the roadmap's fair-comparison rule): a change to any of them is
 * a new candidate set and needs a fresh holdout. TYPED follows the production selector: when it was hardened
 * (2026-12-24: new facts first, witnesses round-robin) its figures on these cases, one new fact a target, did not
 * move by a fact; `many-new.ts` measures the subjects that change was made for.
 */
import { selectHistory } from '../../history-select';
import { CONTINUITY_FACTS_PER_CALL_MAX } from '../../vocabulary';
import type { SelectionCase } from './cases';
import { scoreCase, summarise, type ArmSummary, type CaseScore } from './benchmark';
import { replayPass, type OversizedSelector, type PlannedSelectionFact } from './pipeline';

export type ArmName = 'NEWEST_FIRST' | 'SAME_PREDICATE' | 'TYPED';
export const ARM_NAMES: readonly ArmName[] = ['NEWEST_FIRST', 'SAME_PREDICATE', 'TYPED'];

const newestFirst = (a: PlannedSelectionFact, b: PlannedSelectionFact): number => b.createdAt - a.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function samePredicate(c: SelectionCase): OversizedSelector {
    return (facts, maxFacts) => {
        const fresh = facts.filter((f) => f.createdAt > c.coveredThrough).sort(newestFirst).slice(0, Math.floor(maxFacts / 2));
        const preds = new Set(fresh.map((f) => f.fact.predicate));
        const older = facts.filter((f) => f.createdAt <= c.coveredThrough && preds.has(f.fact.predicate)).sort(newestFirst);
        const out: PlannedSelectionFact[] = [];
        const seen = new Set<string>();
        for (const f of [...fresh, ...older, ...[...facts].sort(newestFirst)]) {
            if (out.length >= maxFacts) break;
            if (seen.has(f.id)) continue;
            seen.add(f.id);
            out.push(f);
        }
        return out;
    };
}

function typed(c: SelectionCase): OversizedSelector {
    return (facts, maxFacts) =>
        selectHistory({
            facts: facts.map((f) => ({ ...f, predicate: f.fact.predicate, statement: f.fact.statement, storyTimeFrom: f.fact.storyTimeFrom, storyTimeTo: f.fact.storyTimeTo })),
            maxFacts,
            fullCall: CONTINUITY_FACTS_PER_CALL_MAX,
            changedSince: c.coveredThrough,
        }).facts.map((f) => facts.find((x) => x.id === f.id)!);
}

export const ARM_SELECTORS: Readonly<Record<ArmName, ((c: SelectionCase) => OversizedSelector) | undefined>> = {
    NEWEST_FIRST: undefined,
    SAME_PREDICATE: samePredicate,
    TYPED: typed,
};

export interface ArmCaseScore extends CaseScore {
    /** Facts of the target newest-first showed that this arm did not (the price of a selection). */
    readonly displaced: number;
}

export interface ArmResult extends ArmSummary {
    readonly arm: ArmName;
    readonly displaced: number;
    readonly perCase: readonly ArmCaseScore[];
}

export function runArm(arm: ArmName, cases: readonly SelectionCase[]): ArmResult {
    const sel = ARM_SELECTORS[arm];
    const perCase = cases.map((c) => {
        const replay = replayPass(c, sel ? { selectOversized: sel } : {});
        const base = sel ? replayPass(c) : replay;
        const shown = new Set(replay.calls.flat());
        const baseShown = base.calls.flat().filter((id) => c.facts.some((f) => f.id === id && f.subjectId === c.target));
        return { ...scoreCase(c, replay), displaced: baseShown.filter((id) => !shown.has(id)).length };
    });
    return { arm, ...summarise(perCase), displaced: perCase.reduce((n, s) => n + s.displaced, 0), perCase };
}
