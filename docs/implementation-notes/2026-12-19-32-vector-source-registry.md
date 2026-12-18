# 2026-12-19 — #32 item 3: the vector source registry

**Commit:** see the pull request for #32 item 3.

## Design

The vector repository accepted any well-formed source model name. A vector written under a model whose table
attached no triggers would get no existence check (the require-source guard) and would not be deleted with its row
(the delete-with-source trigger). Now the repository refuses, in every method that names a model (upsert, search's
`sourceModels`, `presentSources`, `listSourceKeys`, `deleteSource`, a rebuild's records), any model outside
`VECTOR_SOURCE_MODELS`, with the named reason `UNREGISTERED_SOURCE_MODEL`. A guard test reads the committed migrations
and requires both triggers for every registered model, holds the registry equal to the constants each feature uses,
and refuses any product file that widens the list.

## Files

| File | Role |
| --- | --- |
| `src/app-layer/repositories/vector.repository.ts` | `VECTOR_SOURCE_MODELS`, guarantee 7, the refusal in every method |
| `src/app-layer/repositories/vector/types.ts` | the `UNREGISTERED_SOURCE_MODEL` reason |
| `tests/helpers/vectors.ts` | `fixtureVectorRepository`: the pgvector backend with the fixture models added |
| `tests/guards/vector-source-registry.test.ts` | the triggers, the constants, no widening in product code |

## Decisions

- **In the repository, not a database CHECK.** The RLS coverage probe copies a vector of a guardless fixture model to
  reach row-level security's WITH CHECK (a registered model's BEFORE guard would refuse it first). A CHECK on the
  table would take that probe away; the repository is the only writer of the table (`vector-store-single-seam`), so the
  refusal there covers every product path.
- **Tests widen it explicitly.** The store's own tests and the per-table fixtures write `FixtureNote` and
  `FixtureElement` through `fixtureVectorRepository`; the product's `getVectorRepository()` is asked to refuse them.
