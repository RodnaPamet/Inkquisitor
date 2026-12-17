# 2026-12-13 — the `reach` port test (reasoning library gate)

## Design

```
inflect-compliance reach.ts @ a3772a3 ──copy (D6, carve manifest)──► src/lib/reasoning/reach.ts   (body hash pinned)
inflect tests/unit/reach.test.ts      ──import path only─────────► tests/unit/reasoning/reach.test.ts

reachWitnessPairs(facts, changedSince)          src/lib/continuity/reach-witness.ts
  for each new fact n:  reach([n], [keys: n → predicate|word,  older: predicate|word → older fact], cap)
      support(older)  = distinct keys into it = shared words
      witness(older)  = the FIRST key in edge id order: one word
```

The test compares it with `joinWitnessPairs` on two populations, the 200 seeded books and every oversized subject of
the 186 selection-benchmark cases, and requires the same pairs, support equal to the shared-word count, and the
witness word equal to the join's first word. A second property runs a capped read (cap 3): it never adds a pair and
always reports `truncated` when it misses one.

## Files

| File | Role |
|---|---|
| `src/lib/reasoning/reach.ts` | Inflect's `reach`, unchanged below a provenance header |
| `src/lib/continuity/reach-witness.ts` | The witness join stated as reach (measurement only, no production caller) |
| `tests/unit/reasoning/reach.test.ts` | Inflect's contract tests, import path changed |
| `tests/unit/continuity/reach-witness.test.ts` | The port test and the copy's hash pin |
| `docs/reasoning/DECISION.md` | The library-gate decision with this result |

## Decisions

- **Pinned by hash, not by a copy of the source repository.** CI cannot read inflect-compliance; a SHA-256 of the
  body below the header proves the copy is unchanged since `a3772a3`.
- **One reach call per new fact.** A single call over every new fact would merge their frontiers, and a key reached
  from two new facts would lose which one it came from; `support` would then count across facts.
- **No production change.** reach is async and keeps one witness per node; the production selector needs every
  shared word to rank pairs. The gap is recorded as a measured number (124 of 781 words), not worked around.
