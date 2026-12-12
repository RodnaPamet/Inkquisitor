# 2026-12-12 — Retention of ended records, and an account deletion that stands

Owner decisions of 2026-12-12 on issues #123, #115 and #79, and the sub-processor wording for research search.

## Design

ONE daily job, `data-retention` (03:53 UTC, after the purges and the export retention):

```
runDataRetention
  ├─ drain(deleteEndedInvites,    30 d)   LEAST(expiresAt, acceptedAt, revokedAt) ≤ now − 30 d, live workspace
  ├─ drain(deleteEndedShareLinks, 30 d)   LEAST(expiresAt, revokedAt)             ≤ now − 30 d, live workspace
  ├─ drain(deleteEndedSessions,   90 d)   LEAST(expiresAt, revokedAt)             ≤ now − 90 d
  ├─ drain(deleteOldStripeEvents, 90 d)   processedAt                              ≤ now − 90 d
  └─ purgeAccountsAskingDeletion          deletionRequestedAt set AND no membership at all
```

Each `drain` is the call-log retention's shape: bounded `DELETE … WHERE id IN (SELECT … LIMIT n)` statements, at most
50 a table a run, each its own statement outside row-level security as the owning role (reason `data-retention`).
"now" is always the database's (`now() AT TIME ZONE 'UTC'`, the columns being UTC without a zone). `LEAST` ignores
NULLs, so it is exactly "when it ended", and an open invitation, live share link or live session has an end in the
future (its expiry) and is never a candidate, whatever its age.

The account deletion (#79) lists accounts with a standing request and no `WorkspaceMembership` row at all, a keyset
page at a time (`(deletionRequestedAt, id)`, at most `ACCOUNT_PURGE_PAGES` pages of `ACCOUNT_PURGE_BATCH` a run, so a
backlog drains over runs and no account is read twice), then deletes each in its own transaction through
`deleteAccountIfUnheld`: lock the `User` row `FOR UPDATE`, count memberships, delete. One account's failure is counted
and logged and the rest go on. The workspace purge uses the same method (without requiring the request, as before).

A redemption racing that deletion waits on the row lock in its claim's foreign key; when the deletion wins, the write
fails its foreign key and the redemption is refused `ACCOUNT_GONE` (409, worded on the invitation page, the stored token
kept), rolled back whole, so the invitation stays open. A session whose account is already gone gets the same refusal
from the account read.

Migration `20261218100000_author_resolution_decider_nullable` makes that deletion possible for an author who ever
resolved a contradiction with "both true": `StoryFact_kind_columns` required `decidedById` on an AUTHOR_RESOLUTION fact
while its foreign key is `ON DELETE SET NULL`, so the delete failed (and a workspace purge holding such an account
rolled back every day). The arm now leaves the decider nullable; every other arm is unchanged.

The invitation page reads the signed-in person's request (`accountDeletionPending`, reason `account-deletion-request`)
and, when it stands, says beside Accept that accepting delays the deletion and does not cancel it.

## Files

| File | Role |
| --- | --- |
| `src/lib/data-retention.ts` | the windows, the webhook's age bound, batch sizes (client-safe) |
| `src/app-layer/repositories/data-retention.repository.ts` | the four bounded deletes |
| `src/app-layer/repositories/workspace-deletion.repository.ts` | `deleteAccountIfUnheld`, `listAccountsDueForDeletion`, `accountDeletionRequested` (replacing `countMemberships` + `deleteUser`) |
| `src/app-layer/usecases/data-retention.ts` | the job's work; `accountDeletionPending` |
| `src/app-layer/usecases/workspace-deletion.ts` | the purge deletes accounts through the locked method |
| `src/app-layer/usecases/stripe-webhook.ts` | `eventTooOld`, outcome `TOO_OLD` |
| `src/app-layer/jobs/{types,schedules,executor-registry}.ts` | the `data-retention` job |
| `src/app-layer/usecases/invites.ts`, `src/lib/collaboration/vocabulary.ts` | `ACCOUNT_GONE`: the account read missing, or the claim's foreign key failing |
| `prisma/migrations/20261218100000_author_resolution_decider_nullable/` | an AUTHOR_RESOLUTION fact's decider may be cleared by its author's deletion |
| `src/lib/legal/status.ts` | `LEGAL_PAGES_UPDATED` 2026-12-12 |
| `docs/ROADMAP.md` | 7.4's addendum: research search runs through Anthropic, no separate party |
| `src/lib/db/rls-middleware.ts` | reasons `data-retention`, `account-purge` |
| `src/app/invite/page.tsx`, `src/components/collaboration/InviteRedeem.tsx` | the "your deletion stands" line |
| `src/lib/legal/{documents,sub-processors}.ts`, `src/components/legal/LegalDocument.tsx` | new values; no search-provider row; a section's `external` links |
| `messages/en.json` | privacy i1, i7, i8, i9; the Anthropic row and the research section; the invitation line |
| `docs/sub-processors.md`, `docs/legal/{dpa,records-of-processing}.md`, `docs/your-data.md`, `docs/user/your-data.md` | the same facts; the legal drafts keep every **[COUNSEL]** mark |

## Decisions

- **Outside row-level security, not per workspace.** app_user holds no DELETE on any of the four tables (the 7.3
  migration revoked it on invitations and share links; sessions and Stripe ids carry no grant), and a time-window delete
  needs no workspace key, so the call-log retention's pattern fits and no grant was widened. Rows of a deleted workspace
  are skipped (closed to every background job; its purge takes them).
- **Not audited.** The rows are ended records of acts that were audited when they happened (`INVITE_*`, `SHARE_LINK_*`),
  or belong to no workspace; an account with no membership has no trail to write to. Counts go to the job result and one
  log line, as for the call-log retention.
- **Sessions: only ended rows, and missing reads as revoked.** `verifySession` returns `missing` for a deleted row and the
  jwt callback throws `SessionRevokedError` for it, exactly as for a revoked one, so deleting an ended row signs no one
  in and no one out who was not already out. A row whose expiry passed is ended even if no request stamped `revokedAt`.
- **Stripe ids: a structural bound, not only a re-read.** The webhook already re-reads the subscription from Stripe under
  the account's lock, so a re-applied event writes Stripe's current truth. But a re-applied `checkout.session.completed`
  could set an old, ended subscription over a newer one, so the webhook now refuses (acknowledged, unrecorded, `TOO_OLD`)
  any event Stripe created more than 60 days ago. The premise, that Stripe retries a delivery for about three days and an
  event is resent by hand within about thirty, is UNVERIFIED against Stripe's documentation (marked so in
  `src/lib/data-retention.ts` and the webhook); if it holds, no real delivery is refused, and every event the webhook
  still accepts has its id held (90 days). The test helper's `signedEvent` now stamps `created` with the current time
  (a fixed 2027 date would have aged out in tests).
- **#79: honoured by the daily job, not at membership end.** Deleting an account inside `removeMember` would make a
  workspace OWNER's act delete another person's account in the OWNER's request; the daily job does it, normally within
  a day (a backlog past one run's pages waits for the next), under its own reason. There is no way to leave a workspace:
  the last membership ends when someone holding `members.manage` removes the person, and the public wording says
  "removed". A membership in a deleted workspace still in its restore window counts, so that workspace's purge (or
  its restore, which cancels the request) decides as before; no extra window is needed.
- **The row lock comes before the count.** Under READ COMMITTED a count taken before the delete could miss a redemption
  committing in between, and the delete would then cascade its new membership away. The `FOR UPDATE` on the user row
  conflicts with the `KEY SHARE` a membership insert takes, so the redemption either commits first (counted, the account
  kept) or fails its foreign key (the account already gone, `ACCOUNT_GONE`). Integration tests hold both: removing the
  lock lets the cascade take the racing membership, and removing the mapping turns the refusal into a 500.
- **An author's deletion clears an AUTHOR_RESOLUTION's decider.** A sweep of every `ON DELETE SET NULL` foreign key to
  `User` against the CHECKs and triggers found this one CHECK requiring the column; the other CHECKs only pair or
  require NULLs, the append-only triggers admit the author clearing, and `stale_flag_guard` admits a cascade by
  `pg_trigger_depth()`. The resolution stays the book's and still names its proposal. A forward migration, as always.
- **Research search.** The owner decided no separate party is listed for the search provider Anthropic uses. The
  Anthropic row now names research searches and fetches; a "Web searches for research" section links Anthropic's
  commercial terms. The URL lives in the catalogue (the model-provider host guard). `docs/ROADMAP.md` 7.4 carries the
  decision as an addendum beside its original sentence. `LEGAL_PAGES_UPDATED` moved to 2026-12-12, since the privacy and
  sub-processor pages changed; the pages stay drafts pending legal review.
