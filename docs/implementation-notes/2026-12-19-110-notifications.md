# 2026-12-19 — #110 in-app notifications

**Commit:** see the pull request for issue #110.

## Design

Three events write a `Notification` row in the transaction of the act that causes them, under that act's own context:

```
createThread / addComment ──► notifyCommentInTx (notification-comments.ts)
    recipients = thread writers ∪ full OWNERs − actor
               ∩ members reaching the book (full member, or a collaborator granted it)
               ∩ comments.view for their role and kind
               − people who turned COMMENT off here
interview answer (ANSWERED, editorAsked) ──► notifyEditorQuestionAnsweredInTx  (the asker, once: unique key)
redeemInvite ──► notifyInviteAcceptedInTx                                      (the full OWNERs)
```

A row is ids and codes only: kind, recipient, actor, and the book, thread, comment, editor question or membership it
is about (CHECK `Notification_kind_shape`, CHECK `Notification_not_own_act`). Every one of those is a cascading foreign
key, so a notification goes with what it was about, and the daily `data-retention` job deletes it 90 days after it was
made. The list, the count, "mark read" and the preferences are the caller's own (`workspace.view`, every member and
collaborator, filtered by `ctx.userId` in the repository). What the bell shows is read live: the actor's name, the
book's title (null once deleted), and an `href` built from `APP_ROUTES`.

The UI is a bell in the top bar (`NotificationBell`, a Popover) and a panel on Settings (`NotificationSettingsPanel`);
no new page.

## Files

| File | Role |
| --- | --- |
| `prisma/schema/notifications.prisma`, migration `20261219170000_notifications` | the two tables, CHECKs, grants (app_user updates only `readAt`, deletes nothing), RLS (`workspace_isolation`, `superuser_bypass`, `book_scope`) |
| `src/lib/notifications/vocabulary.ts`, `api-client.ts` | kinds, bounds and wire types (client-safe); the browser's calls |
| `src/app-layer/repositories/notification.repository.ts` | every read and write, each filtered by workspace and recipient |
| `src/app-layer/usecases/notifications.ts` | the editor-question and invitation writers, the reads, mark read, preferences |
| `src/app-layer/usecases/notification-comments.ts` | the comment writer, kept apart so no model-reachable module reads a comment |
| `comments.ts`, `interview-answers.ts`, `invites.ts` | the three hooks |
| `src/lib/data-retention.ts`, `data-retention` usecase and repository | `NOTIFICATION_RETENTION_DAYS` (90) and its drain |
| `src/app/api/w/[workspaceSlug]/notifications/**`, `notification-preferences` | list, unread count, mark read, preferences |
| `src/components/notifications/NotificationBell.tsx`, `src/components/settings/NotificationSettingsPanel.tsx` | the bell and the switches |
| `docs/user/notifications.md`, the privacy policy's data and retention items | what an author reads |

## Decisions

- **Recipient filtering in the repository, not a row policy.** A per-recipient RLS policy would be a fifth policy shape
  the coverage tests reject; the book scope's RESTRICTIVE policy still hides a book outside a collaborator's grants,
  and every read and update names `userId`.
- **Who reaches the book is read outside row-level security** (the closed reason `notification-recipients`). A
  collaborator's own transaction sees only its own `MembershipBookGrant` rows (the book scope's policy on the grant
  table), so a comment it wrote could not tell that another collaborator on the thread was granted the book, and that
  collaborator went untold (CI caught it). The read names only the people the act would notify and asks only about
  that one book; it answers user ids, roles and kinds.
- **The comment writer is its own module.** `interview-answers.ts` is reachable from model modules, and the
  comments-off-the-model-path guard refuses any module a model reaches naming the comment tables; the comment writer
  and `CommentRepository.threadWriters` therefore live where only `comments.ts` imports them.
- **Written in the act's transaction, not by a job.** A notification is a fact about a committed act; a job would need
  a payload naming it and a second transaction that can fail alone.
- **One notification an editor question / a membership / a comment a person** (unique keys, `skipDuplicates`), so an
  answer's revisions and a retried act add nothing.
- **Poll, not push** (owner): the count on a page change and on the tab regaining focus, throttled to a minute, never
  while hidden. A count the server could not give is kept, never shown as zero.
- **A deleted book's notification opens nothing** rather than vanishing: the cascade only fires on a purge, and until
  then the row says what happened.
