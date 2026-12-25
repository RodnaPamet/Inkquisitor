/**
 * THE PRODUCTION PRICE OF A BENCHMARK CALL (reasoning roadmap I0.1). Server-only: the tier's model is configuration.
 *
 * `continuityCallWorstCase` over the very blocks the call would send, against the enforced per-call budget: what
 * `continuity-check.ts` hands the planner. A full call of a hundred facts sits close to that budget, so halvings happen
 * on a real night that the benchmark's own units (`selectionWorstCase`, no budget) never show.
 */
import { continuityCallWorstCase } from '../../cost';
import { CONTINUITY_CALL_COST_BUDGET_MICRO_USD } from '../../prompt';
import { callBlocks } from './call-lines';
import type { SelectionFact } from './cases';
import type { Costing } from './pipeline';

export const REAL_COSTING: Costing = Object.freeze<Costing>({
    worst: (facts) => continuityCallWorstCase(callBlocks(facts.map((f) => f.fact))),
    budget: CONTINUITY_CALL_COST_BUDGET_MICRO_USD,
});

/** The shortest statement, in characters, at which a full call of plain facts passes the budget and is halved. */
export function halvingLength(facts: number): number {
    const plain = (length: number): { fact: SelectionFact } => ({ fact: { id: 'x', subjectId: 's', subjectKind: 'CHARACTER', predicate: 'EVENT', statement: `Mira ${'a'.repeat(Math.max(0, length - 5))}`, objectLiteral: null, statedAt: 0, arrivedAt: 0, draft: false, storyTimeFrom: null, storyTimeTo: null } });
    let [fits, over] = [5, 4_096];
    while (over - fits > 1) {
        const mid = Math.floor((fits + over) / 2);
        if (REAL_COSTING.worst(Array.from({ length: facts }, () => plain(mid))) <= REAL_COSTING.budget) fits = mid;
        else over = mid;
    }
    return over;
}
