# 2026-12-19 — a question's dedupe key, per workspace (#43 item 1)

## Design

The owner decided on 2026-12-18 to key a question's stored `dedupeKey` per workspace, with a job that keys the
existing rows again.

```
round / rephrase / editor round           repository                       question-dedupe-rekey (hourly :43)
  dedupeTokens(text, subject name)  ──►   questionDedupeKey(ws, tokens)    stale rows: dedupeKeyId ≠ current id
  (pure core: questionContentKey,         questionDedupeKeyId(ws)          names now → dedupeTokens → key
   in memory, no key)                     written together                 book by book, lockBookQuestions,
                                                                           conditional updateMany
```

- **The key.** `questionDedupeKey(workspaceId, tokens)` is an HMAC-SHA256 under
  `workspaceSubkey('inkquisitor-question-dedupe-key/2', workspaceId)`. `questionDedupeKeyId(workspaceId)` is a 16-hex
  HMAC of a fixed label under the same subkey. It names the key without revealing it, and it changes when the
  workspace or the master key does.
- **The pure core holds no key.** `dedupe.ts` and `round.ts` compare `questionContentKey(tokens)` (the tokens joined,
  in memory only). `findExactRepeats` is asked with tokens. The usecase hashes them under the workspace's key to ask
  the index, and answers each match as the content key it was asked by.
- **Only the repositories store a key.** `QuestionRepository.create` and `EditorQuestionRepository.create` take
  `dedupeTokens` and write the key together with its id. The editor round no longer copies the queue entry's key
  onto the question: it keys the words again, now.
- **The rekey** reads at most 500 stale questions and 500 stale editor questions per workspace (an index probe on
  `(workspaceId, dedupeKeyId)`), and at most 5,000 rows per tick. It reads the subjects' names, then re-keys book by
  book under the book's question lock, writing only rows still stale. A workspace with nothing stale costs two probes.

## Files

| File | Role |
| --- | --- |
| `src/lib/interview/dedupe-key.ts` | The per-workspace key and its id |
| `src/lib/interview/dedupe.ts`, `round.ts` | Content keys in memory; probes carry tokens |
| `src/app-layer/repositories/interview.repository.ts`, `collaboration.repository.ts` | Store key + id from tokens; the conditional re-key |
| `src/app-layer/repositories/question-rekey.repository.ts` | The rekey's reads; `staleWhere` |
| `src/app-layer/usecases/question-dedupe-rekey.ts` | The job: discovery, names, tokens, re-key |
| `src/app-layer/usecases/{interview-rounds,interview-rephrase,editor-questions}.ts` | Hash under `ctx.workspaceId` |
| `prisma/migrations/20261219140000_question_dedupe_key_per_workspace` | `dedupeKeyId` on both tables, a CHECK on its shape, indexes |

## Decisions

- **A key id column rather than a version number.** A version would say "per workspace" but not which master key the
  row was written under. The id changes with the master key too, so the same job is the re-key after a rotation, with
  no operator step.
- **The rekey rebuilds tokens from the subject's name now.** A stored key cannot be turned back into its tokens, so
  the job recomputes them from the stored text the way a new question about that subject would be keyed. That is what
  the repetition gate compares a new candidate against. A subject renamed since was already keyed differently before
  this change, so nothing new is lost.
- **A pair, and the slot's beat not yet created, are keyed with no name.** A round names no pair subject. The slot's
  beat takes its name from the session's proposal, and its questions are matched only within their own session
  (`pendingIn`). So there is nothing stable to read, and the gap is small.
- **No audit row.** The rekey changes the key an index is read by, not an author-visible fact. Its log carries counts.
- **No backfill in the migration.** The key derives from the master key, which SQL does not hold. Until the job has
  run, a stale row simply fails to match a new candidate's key. The in-memory lexical signals still compare the
  session's bounded history.
