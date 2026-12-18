# 2026-12-18 — I4.H: dismissing an explanation on the Continuity page

**Commit:** see the pull request (branch `claude/inkq-explanation-dismiss`).

## Design

I4 made "Why these facts were checked together" read-only. The owner decided on 2026-12-18 that an editor may dismiss
an explanation. The explanation's own rows cannot carry that: `ContinuitySelectionRepository.replace` deletes every
earlier run's rows whenever a run's deep call is answered, so a flag on a row would last one night.

```
POST …/continuity/explanations/dismissals { subjectKey }      (bible.edit)
        │  requireWritableBook → the subject's stored row (404 EXPLANATION_NOT_FOUND)
        │  → its stored pairs → explanationContentKey(workspace, { pairs, reasons })
        │  → ContinuityExplanationDismissal (subjectKey, contentKey), ON CONFLICT DO NOTHING, bounded
        │  → audit CONTINUITY_EXPLANATION_DISMISSED (ids and a count), last
getContinuityPage
        │  each shown subject's CURRENT key from its stored pairs and reasons
        │  → one read of the matching dismissals (by the unique key)
        └─ selection.subjects leaves the dismissed ones out; selection.dismissed counts them
DELETE …/continuity/explanations/dismissals                      (bible.edit)
        └─ every dismissal of the book goes; audited with the count when there was one
```

A dismissal names WHAT was explained, not where it was stored: the subject's order key and a keyed hash of its
witness pairs (`newFactId:oldFactId`, sorted, each once) and its reason codes. A later night that explains the same
pairs keys equally, so the dismissal holds; a pair added, gone or changed is a new key, so the explanation shows again
by itself. The old row stays until the bound or a clear; it simply matches nothing.

## Files

| File | Role |
| --- | --- |
| `prisma/schema/continuity.prisma` (+ `auth`, `bible` back-relations), `prisma/migrations/20261219180000_continuity_explanation_dismissal/` | the table, its CHECKs, RLS, book scope, grants |
| `src/lib/continuity/explanation-key.ts` | `explanationContentKey`: HMAC-SHA256 under the workspace's subkey |
| `src/lib/continuity/vocabulary.ts` | `EXPLANATION_DISMISSALS_PER_BOOK_MAX` (2,000) |
| `src/app-layer/repositories/continuity.repository.ts` | `ContinuityExplanationDismissalRepository`; a subject's row and pairs |
| `src/app-layer/usecases/continuity.ts`, `src/app-layer/schemas/continuity.ts`, `src/app-layer/events/audit.ts` | dismiss, clear, the page's filter and count, the request shape, two audit actions |
| `src/app/api/w/[workspaceSlug]/books/[bookId]/continuity/explanations/dismissals/route.ts` | POST and DELETE |
| `src/lib/continuity/api-client.ts`, `src/components/continuity/SelectionExplanation.tsx`, `ContinuityPage.tsx`, `messages/en.json` | the Dismiss control (editors), the count, "Show them again" |
| `docs/user/continuity.md`, `docs/reasoning/ROADMAP.md`, `docs/reasoning/Review.csv`, `CLAUDE.md` | the help paragraph and the records |

## Decisions

- **Its own table, keyed by content.** Keying on the run or a row id would undo itself at the next answered night;
  keying on the subject alone would hide an entry for ever, including the night its pairs change, which is the night
  the author would want to read it. The owner named the content: the pairs and the reasons.
- **A keyed hash, not the pairs themselves.** HMAC under the workspace's subkey, like every other content key here: it
  holds ids only, means nothing outside the workspace, and two workspaces' equal pairs key differently. The counts
  (new facts, facts sent) are deliberately NOT in the key: they move with every new fact, and the author dismissed a
  reading of which facts were set side by side.
- **A subject with no pairs keys on its reasons alone.** Its dismissal holds while later nights explain it with no
  pairs and the same reasons. That is the owner's definition applied literally; it is stated in the review record.
- **Computed from what is stored now, both ways.** The usecase hashes the subject's stored pairs when it dismisses and
  the page hashes them again when it reads, with one function. A run's pairs are at most `SELECTION_PAIRS_PER_RUN_MAX`,
  so both read every pair; were the page ever to read fewer, the keys would differ and the explanation would show —
  the safe direction.
- **Not in the full export.** A dismissal is a page preference over derived bookkeeping, holding ids and a hash and no
  author text, like a dismissed prose-check note; the explanation itself is not exported either. It goes with its book
  and workspace by cascade (the workspace-deletion test derives its tables from the schema).
- **One way back, cheap.** "Show them again" clears the book's dismissals (DELETE on the same route). Undoing one
  dismissal at a time was not asked for and would need a list of what is hidden; a dismissal is not destructive, so it
  takes no undo toast, as dismissing a stale flag does not.
- **A repeat writes nothing.** `INSERT … ON CONFLICT DO NOTHING` (two clicks at once do not race to a unique
  violation), and only a written row is audited.
- **The page's cost.** One more statement when the page shows at least one explained subject, none otherwise; the
  statement count stays equal at every fact count.
- **The "same pairs" proof.** A real night with new facts explains new pairs by construction, so the integration test
  stores the same subject and pairs under a NEW run through the repository's own `replace` (the dismissed run's rows
  deleted) and shows the dismissal holding; a real night with a new fact shows it lifting.
