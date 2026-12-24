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
import type { Costing } from './pipeline';

export const REAL_COSTING: Costing = Object.freeze({
    worst: (facts) => continuityCallWorstCase(callBlocks(facts.map((f) => f.fact))),
    budget: CONTINUITY_CALL_COST_BUDGET_MICRO_USD,
});
