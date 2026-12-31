# The author's data: export, deletion, retention

Phase 5.H-a (decision D36 and its addendum of 2026-11-27; roadmap 5.H item 4; issue #71). What Inkquisitor gives an
author of everything it holds, how it deletes it, and the one record the platform keeps that it did.

## The full export

`POST /api/w/<slug>/export` (`workspace.export`, OWNER only; Settings → Your data → Export everything). One zip,
encrypted with WinZip AES-256 (AE-2) under a passphrase the author chooses at download. The layout and every file's
description are one table, `src/lib/export/archive-layout.ts`; the archive's own README is generated from it.

- **Per live book** (`books/<NNN>/`, its place in the export alone: AE-2 encrypts each entry's data but never its name,
  so a name is readable without the passphrase and says nothing of the book; the encrypted manifest and README name each
  folder's book): its details, with the series sources it draws on; its bible as the Markdown bundle, byte for byte what
  the bible export writes (Import takes it back); its manuscript as DOCX and Markdown, with an outline JSON (titles, word
  counts, point of view, setting, story time, note, card, links); and every history and decision as JSON Lines: bible
  and relation versions, scene, note and card versions, map snapshots, interview sessions, rounds, questions and
  answers, enrichment and research proposals with their decisions and what each cites, facts, fact proposals and the
  book's own answers overriding series facts, threads, the threads proposed and their scene links, research briefs,
  attached sources, runs, the queries and addresses each run sent, findings and the citations (with the quoted spans)
  they rest on, the book's source library with the kept text of each source, and its stress tests with their weak
  points and its gap hunts. For a game (13.2) also its engine work: the specs and layouts handed over, and every run with
  its steps, its commands, what the tool answered, what the author said to each, and what was made in the engine (13.3).
- **Workspace-wide:** its name and members (roles and names, never a collaborator's email), its series library, the
  author bio, and its audit trail.
- **Not included** (and said in the README, `NOT_INCLUDED_REASONS`): books, and parts, chapters and scenes in Recently
  deleted (restore first; a deleted scene's versions — under a deleted chapter or part too — are in its book's history
  anyway), embeddings (derived), prose-check notes and their dismissals (derived), the background work's bookkeeping
  (derived), model-call records (no text), the Exports page's files, invitations and share links, settings, billing,
  notifications, and where a game's engines and projects are on this computer, with the copies kept of
  those projects. EVERY model of the schema is classified — exported, carried in another file's rows, held in a
  named file, left out with its README sentence, or not the author's data with a reason — by
  `tests/unit/export/archive-coverage.test.ts`, so a new table fails CI until it is.
- **The author's uploaded sources** are included as the text chunks Inkquisitor keeps of them: they are the author's
  material, and the file itself is never stored.

THE PASSPHRASE travels in the request body only, is at least 12 characters, and is never stored, logged, traced,
audited or put in a job payload or URL (`tests/integration/privacy-sinks.test.ts`). AE-2 derives the key with
PBKDF2-SHA1 (1,000 iterations, the format's own), so the passphrase's length is what protects the archive.

IN THE REQUEST, STREAMED: a job would need the passphrase in its payload, or the archive stored unencrypted until it was
fetched. The archive is written as the response is read, one page and one manuscript in memory at a time.

## The local draft buffer (D37, Phase 5.H-b)

Text an author types in a scene and the server has not yet confirmed is kept in the browser's IndexedDB
(`src/lib/manuscript/draft-buffer.ts`, database `inkquisitor-drafts`), one entry per person and scene, until the server
confirms a save that carried it; then it is deleted. So a crash, a closed tab or a dropped connection loses nothing
typed. The buffer holds ONLY text not yet saved, and nothing in it leaves the browser except through the editor's
normal save. It is cleared at sign-out, and when a different account opens the editor on the same browser, the other
account's entries are deleted first.

Reopening a scene that has buffered text offers it back — the editor waits, read-only, until the author restores or
discards it. Until then the draft on offer stays on this device whatever else the page does: a margin suggestion cannot
be accepted; a version restored from the scene's history is shown while the offer, and the buffer entry behind it,
stay; and text typed in the moment before the offer appeared (the editor is never held on the browser's storage) is
saved to the server without being kept over the draft, nor does its save delete it. A restored draft typed over the
revision the server holds is saved like any edit; one typed over an OLDER revision (the scene was saved elsewhere
since) comes back as 5.1's conflict, for the author to reload the saved text or keep theirs: the server's text is
never overwritten silently.

**The buffer is readable by anyone with access to this device's browser profile**, as everything a browser stores
is: on a shared computer, sign out when you leave (which clears it). The database's own encryption at rest does not
reach a browser.

## Deleting a scene, a chapter or a part (issue #71; the D36 addendum, decision D)

Soft for 30 days (the database's clock), at every level: the deleted scene, chapter or part — and everything under it —
leaves every list and read at once (the outline, the editor, the board's cards, the beat's scenes and the mention panel,
the draft reading, the prose checks, search, research, interviews, the export) and waits in its manuscript's Recently
deleted, restorable WHOLE: a scene with its text, note, card, links, versions and research proposals; a chapter with
the scenes its deletion hid; a part with the chapters and scenes its deletion hid. A restore puts it back at its place,
or at the end of its chapter, part or manuscript when that place is taken. After 30 days the daily manuscript purge (job
`scene-purge`) deletes it with everything under it and every scene's history. The database refuses an earlier hard
delete (`manuscript_{scene,chapter,part}_delete_only_when_purge_due`) for every role; only the cascade of a parent whose
own row is already gone (a book or workspace purged, or a chapter or part purged) passes.

WHO DELETED WHAT. A row hidden by a deletion above it records which (`deletedWith`: CHAPTER or PART). So restoring a
chapter or part brings back exactly what its deletion took: a scene deleted ON ITS OWN before its chapter was deleted
stays deleted, on its own clock, when the chapter comes back (it reappears in Recently deleted; while its chapter is
deleted, Recently deleted lists the chapter, not it, and a restore of it is refused PARENT_DELETED). Deleting a chapter
is the undo toast alone — no confirmation, since it is restorable; deleting a part that holds scenes still asks first,
naming how many scenes it hides.
## Deleting the workspace (D36)

An OWNER names the workspace exactly (Settings → Your data → Delete workspace), optionally asking for their account to
go too (only when it is their only workspace). It closes at once for every member and every background job, and its
queued jobs are removed. MEMBERS STAY SIGNED IN (decision B): no session is revoked and no session version bumped; the
deleted workspace is simply missing from every page but the restore list, and their other workspaces and their account
keep working. One of its OWNERs may restore it within 30 days from the page a signed-in person with no
workspace lands on. Then the daily `workspace-purge` job deletes, in this order: every object under
`workspaces/<id>/` in storage, what the app keeps on its own disk for each game's engine work
(`<FILE_STORAGE_ROOT>/projects/<bookId>/`, 13.2: the copies of asset files the author added among them, 14.1, and the small ones the Assets page draws, 14.5, which are not
encrypted, and the Assets page says so; the purge of one book deletes its own the same way; the engine project
itself is the author's and is never touched, but for the marks of ours in its `.git`, 13.3: the purge never starts Git, so
the tool host takes them away when it is next idle or starts, by the notes in `<FILE_STORAGE_ROOT>/git-marks/`, each of
which holds ids and the project's path and goes with its mark), the copies of those projects in a folder the author chose (13.3: exactly
`<chosen>/Inkquisitor checkpoints/<project link id>/`; when that disk is not connected they stay, a log line counts
them, and the Engine page says beforehand that the author deletes them by hand then; no copy is encrypted), every queued or retained job naming it, and the workspace row, whose cascade takes every
workspace-scoped row — books, bibles and every version, interviews, sources and facts, vectors, the manuscript and its
versions, model-call records, memberships and settings — then its AUDIT TRAIL (decision A), and, when asked, the
requester's account if they belong to no other workspace by then. Since 5.H-b (issue #77 item 2) the request is the
ACCOUNT's own too (`User.deletionRequestedAt`): an account that asked to go with a workspace while it still belonged
to another deleted one is deleted by whichever purge removes its last membership; restoring the workspace it was asked
with cancels it. Every deletion therefore completes within 31 days of
the request. THE REQUEST STANDS (#79, owner decision 2026-12-12): accepting an invitation meanwhile DELAYS the account's
deletion and does not cancel it (the invitation page says so), and when the account's last membership ends WITHOUT a
purge (an OWNER removes the member: there is no way to leave) the daily `data-retention` job deletes it, normally the
next day, under its row lock, once it holds
no membership at all — live, deleted, or in a restore window. `tests/integration/workspace-deletion.test.ts` counts zero rows of the workspace in every workspace-scoped
table, enumerated from the Prisma schema, the audit trail included.

Objects and jobs go FIRST, rows after, and that order is retry-safe: a workspace past its window can no longer be
restored, so if the row transaction then fails, the objects and jobs already gone lose nothing anyone could get back,
and the next day's run deletes the rows; the other order would leave objects or jobs that nothing could find again.

## What is kept: one platform record

Full deletion is full (the D36 addendum, decision A, 2026-11-27): the workspace's hash-chained audit trail (`AuditLog`)
goes with the purge, in its transaction. The trail stays append-only for every other purpose: its trigger refuses
every UPDATE, TRUNCATE and DELETE except the purge's own — by a role other than app_user, for a workspace whose row is
already gone, in a transaction that names it in `inkquisitor.workspace_purge` — and the database refuses any audit row
for a workspace that no longer exists, so nothing (a sign-in event, a job still running at the purge) can start a trail
for it again.

What remains is ONE platform record, `PurgedWorkspace`: the purged workspace's id and the date it was purged. No name, no
author text, no email; append-only; app_user holds no grant on it, so no request — and no workspace route — can read
it. The purge's counts (books, members, audit rows, objects, jobs, whether the account went) go to the job's result and
the operator log, as ids and counts.

## Ended records (owner decisions 2026-12-12, #123 and #115)

The daily `data-retention` job (03:53 UTC, `src/app-layer/usecases/data-retention.ts`, windows in
`src/lib/data-retention.ts`) deletes, by the database's clock and outside row-level security as the owning role: an
invitation 30 days after it was accepted, revoked or expired; a share link 30 days after it was revoked or expired; a
session (network address, browser description) 90 days after it was revoked or expired; a processed Stripe event id 90
days after it was recorded. A live session, an open invitation and a live share link are never candidates. The webhook
applies no event Stripe created more than 60 days ago, so no delivery can outlive its id. `PurgedWorkspace` is kept.
