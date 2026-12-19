# 2026-12-19 — A rebuild reads its source after its start point (#32 item 4)

## Design

`rebuildRevision` makes a revision's rows exactly what its source yields, then
deletes the revision's older rows that were written before its start point. A
source read BEFORE that point could miss a vector written in between, and the
final delete would then remove it (#23 item 2). Reading lazily was a
convention; the API accepted a precomputed array.

The source is now a factory, `RebuildSource = () => AsyncIterable<readonly
VectorRecord[]>`. The repository calls it inside its own checking generator,
whose body runs only when the backend asks for the first batch, after it has
drawn its start sequence. An array is not an `AsyncIterable`, so a list read
beforehand no longer type-checks.

## Files

| File | Role |
| --- | --- |
| `src/app-layer/repositories/vector.repository.ts` | `RebuildSource`; the factory is called inside `checked()` |
| `src/app-layer/usecases/question-embeddings.ts` | passes its generator function, not a started generator |
| `tests/unit/vector-repository.test.ts` | callers pass factories; the factory runs after the backend's start point |
| `tests/helpers/vectors.ts` | `rebuildSourceOf(...batches)` for the integration tests |

## Decisions

- A factory can still close over rows read earlier. The type rules out the
  common mistake, an array or a generator started too soon, and the
  repository's doc says what the factory must do.
- The unit test wraps the in-process backend to record when its rebuild began,
  and fails if the source is read first.
