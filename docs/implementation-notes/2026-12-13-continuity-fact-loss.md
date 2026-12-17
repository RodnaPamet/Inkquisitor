# 2026-12-13 — the nightly continuity check stops dropping new facts

## Design

The I0 selection benchmark (`docs/reasoning/`) found three bounds in the nightly continuity check that silently drop
the NEWEST facts — the ones a pass exists to check:

| Bound | Before | After |
|---|---|---|
| 4,000-fact read (`ContinuityFactRepository.listLiveForBook`) | subject, `statedAt` ascending: a cut lost whole later subjects and the newest facts of the boundary subject | `createdAt` descending: a cut loses the book's oldest facts |
| rule sweep, 400 facts a subject | compared the oldest 400 (read order); the cut was never recorded | compares the newest 400; `ruleGroupCut` is recorded in the run's metrics |
| per-call budget halving (`planNight` keeps the front of a subject's list) | kept a subject's oldest half, draft facts dropped first | each subject's list is sorted newest-first by arrival, so the halving keeps the newest half |

One ordering decision fixes all three; `planNight` and `detectRuleContradictions` are unchanged. Pair orientation is
unaffected: `raisePairs` re-orders every pair (`ordered()`).

## Files

| File | Role |
|---|---|
| `src/app-layer/repositories/continuity.repository.ts` | The read's order |
| `src/app-layer/usecases/continuity-check.ts` | Newest-first subject lists; `ruleGroupCut` metric |
| `src/lib/continuity/evals/selection/pipeline.ts`, `benchmark.ts` | `ReadMode` (`NEWEST_FIRST` / `SHIPPED_V1`); new-facts-lost counters |
| `scripts/continuity-selection.ts` | The before/after table |
| `tests/unit/continuity/selection-benchmark.test.ts` | Both orders pinned |
| `docs/reasoning/ROADMAP.md`, `Review.csv` | The measured result |

## Decisions

- **Newest 4,000 by arrival, not "due subjects in full"** (owner decision 2026-12-13). The cut now drops facts that
  earlier passes already read and the rule sweep already compared when they were new. The price, measured and stated:
  a changed subject's OLD history past the bound is not compared with its new facts, so the boundary pairs are still
  lost — by their old half now.
- **`createdAt`, not `arrivedAt`.** A source fact reaches the check at `decidedAt`; ordering by it needs a `COALESCE`
  in raw SQL. `createdAt` is its lower bound, so a decided source fact can sort slightly older than it arrived.
- **No index change.** The previous order was not index-backed either; the load test's statement count is unchanged.
- **The benchmark keeps the old order as `SHIPPED_V1`,** so the before/after stays reproducible and the boundary cases
  keep testing what they were built for.
