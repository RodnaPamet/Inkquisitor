# 2026-12-19 — #122 background model refusals as a bell notification

**Commit:** see the pull request for issue #122.

## Design

The owner decided (2026-12-18, D50) that a background pass which skips something the model declined tells the
book's workspace OWNERs through the bell, at most once a book a day.

```
bible-facts / continuity-check / draft-read
   model declines a piece / page  ──►  skip it as a guard refusal (yields nothing, never retried for that text)
   run settles                     ──►  notifyBackgroundRefused(ctx, { bookId, count, at })
                                          owners: runWithoutRls('notification-recipients')
                                          preferences: wanting(..., 'BACKGROUND_REFUSED')
                                          one INSERT … ON CONFLICT (workspaceId, userId, bookId, period)
                                                 DO UPDATE refusedCount += n, readAt = NULL
```

Before this change a refusal was a `PROVIDER_FAILURE` like any outage: bible fact extraction stopped resumable and
sent the same piece again until its attempts were spent; the continuity check stopped the night on the same page
every night; the draft reading stopped the night and read the scene again. Each retry was declined again and charged.

## Files

| File | Role |
| --- | --- |
| `prisma/migrations/20261219180000_background_refused_notices` | `period`, `refusedCount`, the unique key, three CHECKs widened, one column grant |
| `src/lib/notifications/vocabulary.ts` | the kind, `backgroundNoticePeriod`, the view's `count` |
| `src/app-layer/repositories/notification.repository.ts` | `addBackgroundRefusals` (the one upsert statement) |
| `src/app-layer/usecases/notifications.ts` | `notifyBackgroundRefused`, the Continuity href |
| `src/app-layer/usecases/bible-facts.ts` | a declined piece skipped; `MODEL_REFUSED` when every call was declined |
| `src/app-layer/usecases/continuity-check.ts` | a declined page passed over, the night goes on |
| `src/app-layer/usecases/draft-read.ts` | a declined piece skipped; scene cursor `MODEL_REFUSED` when nothing was read |

## Decisions

- **Skip, as the guard's refusal is skipped.** A declined text would be declined again; the source library (7.H-a)
  already marks a declined passage read. Continuity is the exception that is retried: its passed-over subjects are
  tried again by the next pass, as a guard-refused page's are.
- **The continuity night goes on past a declined page**, where a guard-refused page still stops the night. Nothing
  about a refusal says the next page will fail.
- **Counted as entries**: one per bible version, one per continuity subject, one per scene. The notice says "entries".
- **Written after the run, in its own transaction, best effort.** A pass is no person's act; a failed notice is logged
  as a code and never fails or rolls back the pass.
- **One statement for the sum.** Two passes of a book on one day (extraction runs every minute) would race a
  read-then-write; `ON CONFLICT` makes the sum atomic. `app_user` gains `UPDATE ("refusedCount")` and nothing else.
- **Marked unread again** when a later pass adds to a notice already read: new information is new.
- **Not covered**: the rounds summary and the question-order tie-break fall back (uncompacted; the code's order) and
  skip nothing the author wrote.
- **Rollback**: the migration only widens CHECKs and adds nullable columns, so the previous release runs against it;
  rolling back the image leaves the columns unused.
