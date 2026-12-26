/**
 * THE SELECTION BENCHMARK'S ARMS (reasoning roadmap I1). Pure.
 *
 *   NEWEST_FIRST    the planner with no hook: what production ran until 2026-12-18.
 *   SAME_PREDICATE  the simple alternative: the new facts, then older facts sharing a new fact's predicate, newest
 *                   first, then filler. No word test.
 *   TYPED           `selectHistory`, THE LIVE PLAN since 2026-12-18: related predicate ∧ a shared proposition word ∧
 *                   comparable story positions.
 *   OVERLAP         plain word overlap: the new facts, then every other fact by its highest Jaccard overlap of content
 *                   words with one of them, ties to the newest. No predicate, no background words, no story time.
 *   OVERLAP_UNNAMED the same without the subject's own name, which every one of its facts shares (left in, OVERLAP
 *                   favours short statements).
 *
 * The first three were FROZEN here before the first holdout was run (the roadmap's fair-comparison rule): a change to
 * any of them is a new candidate set and needs a fresh holdout. The two overlap arms were added on 2026-12-24, after an
 * audit had run them on both splits of the first set; all five were fixed before `fresh-cases.ts` was run once. TYPED
 * follows the production selector: when it was hardened (2026-12-24: new facts first, witnesses round-robin) its figures
 * on the first set, one new fact a target, did not move by a fact; `many-new.ts` measures the subjects that change was
 * made for.
 */
import { contentTokens } from '@/lib/interview/text';
import { NEW_FACT_SHARE, selectHistory, WITNESS_RESERVE } from '../../history-select';
import { CONTINUITY_FACTS_PER_CALL_MAX } from '../../vocabulary';
import type { SelectionCase } from './cases';
import { scoreCase, summarise, type ArmSummary, type CaseScore } from './benchmark';
import { subjectNameOf } from './call-lines';
import { replayPass, type Costing, type OversizedSelector, type PassReplay, type PlannedSelectionFact } from './pipeline';

export type ArmName = 'NEWEST_FIRST' | 'SAME_PREDICATE' | 'OVERLAP' | 'OVERLAP_UNNAMED' | 'TYPED';
export const ARM_NAMES: readonly ArmName[] = ['NEWEST_FIRST', 'SAME_PREDICATE', 'OVERLAP', 'OVERLAP_UNNAMED', 'TYPED'];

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

/** The new facts' places, by the live selector's own shares, so an overlap arm differs from TYPED only in what fills the rest. */
function overlap(named: boolean): (c: SelectionCase) => OversizedSelector {
    return (c) => {
        const words = new Map<string, ReadonlySet<string>>();
        const wordsOf = (f: PlannedSelectionFact): ReadonlySet<string> => {
            let w = words.get(f.id);
            if (!w) {
                const name = named ? [] : contentTokens(subjectNameOf(f.fact));
                words.set(f.id, (w = new Set(contentTokens(f.fact.statement).filter((x) => !name.includes(x)))));
            }
            return w;
        };
        return (facts, maxFacts) => {
            const newCap = Math.max(1, Math.min(Math.floor(CONTINUITY_FACTS_PER_CALL_MAX * NEW_FACT_SHARE), maxFacts - Math.ceil(maxFacts * WITNESS_RESERVE)));
            const kept = facts.filter((f) => f.createdAt > c.coveredThrough).sort(newestFirst).slice(0, newCap);
            const ids = new Set(kept.map((f) => f.id));
            const score = (f: PlannedSelectionFact): number => {
                const w = wordsOf(f);
                let best = 0;
                for (const n of kept) {
                    const nw = wordsOf(n);
                    let shared = 0;
                    for (const x of nw) if (w.has(x)) shared++;
                    if (shared > 0) best = Math.max(best, shared / (w.size + nw.size - shared));
                }
                return best;
            };
            const rest = facts
                .filter((f) => !ids.has(f.id))
                .map((f) => ({ f, s: score(f) }))
                .sort((a, b) => b.s - a.s || newestFirst(a.f, b.f));
            return [...kept, ...rest.map((x) => x.f)].slice(0, maxFacts);
        };
    };
}

export const ARM_SELECTORS: Readonly<Record<ArmName, ((c: SelectionCase) => OversizedSelector) | undefined>> = {
    NEWEST_FIRST: undefined,
    SAME_PREDICATE: samePredicate,
    OVERLAP: overlap(true),
    OVERLAP_UNNAMED: overlap(false),
    TYPED: typed,
};

export interface ArmCaseScore extends CaseScore {
    /** Facts of the target newest-first showed that this arm did not (the price of a selection). */
    readonly displaced: number;
    /** Pairs that only look contradictory shown together, and those shown with the fact that explains them. */
    readonly explainedShown: number;
    readonly explanationsShown: number;
}

export interface ArmResult extends ArmSummary {
    readonly arm: ArmName;
    readonly displaced: number;
    readonly perCase: readonly ArmCaseScore[];
}

export function runArms(arms: readonly ArmName[], cases: readonly SelectionCase[], costing?: Costing): ArmResult[] {
    const base = cases.map((c) => replayPass(c, { costing }));
    return arms.map((arm) => ({ arm, ...scoreArm(cases, base, (c) => (ARM_SELECTORS[arm] ? replayPass(c, { costing, selectOversized: ARM_SELECTORS[arm] }) : null)) }));
}

/** One arm's replays scored against the newest-first plan of the same cases (`null`: the arm is that plan). */
export function scoreArm(cases: readonly SelectionCase[], base: readonly PassReplay[], replayOf: (c: SelectionCase) => PassReplay | null): Omit<ArmResult, 'arm'> {
    const perCase = cases.map((c, i) => {
        const replay = replayOf(c) ?? base[i];
        const shown = new Set(replay.calls.flat());
        const target = new Set(c.facts.filter((f) => f.subjectId === c.target).map((f) => f.id));
        const explained = (c.explained ?? []).filter((e) => replay.calls.some((ids) => ids.includes(e.a) && ids.includes(e.b)));
        return {
            ...scoreCase(c, replay),
            displaced: base[i].calls.flat().filter((id) => target.has(id) && !shown.has(id)).length,
            explainedShown: explained.length,
            explanationsShown: explained.filter((e) => replay.calls.some((ids) => ids.includes(e.a) && ids.includes(e.b) && ids.includes(e.by))).length,
        };
    });
    return { ...summarise(perCase), displaced: perCase.reduce((n, s) => n + s.displaced, 0), perCase };
}

export function runArm(arm: ArmName, cases: readonly SelectionCase[], costing?: Costing): ArmResult {
    return runArms([arm], cases, costing)[0];
}
