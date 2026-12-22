# 2026-12-22 — Review of recent merges (#157–#188) and its fixes

**Commits:** the ten `fix(…)` commits listed under Files, then the docs commit that adds this note and brings
`CLAUDE.md`, `docs/user/notifications.md` and `.gitignore` in line with them.

## Design

The merges #157 to #188 were reviewed in ten groups, one reviewer a group. Each reviewer read the merged diffs and
the code at HEAD. A second pass then checked every finding on its own, with the code and, where it could, a scratch
probe. The review raised 34 findings: 28 confirmed, 4 refuted and 2 uncertain. The results and the fixes were
working files of the session and are not committed; this note is their record.

| Group | Merges | Confirmed | Refuted | Uncertain |
| --- | --- | --- | --- | --- |
| research: document attachments, egress disguises, a guard rule | #188, #186, #180 | 3 | 1 (U-2) | |
| enrichment: the export bound and the order flag | #187, #185 | 4 | | |
| vector: the source registry and the rebuild factory | #183, #184 | 3 | | |
| notifications | #179 | 3 | | |
| background refusals | #181 | 4 | 1 (U-2) | |
| question dedupe rekey | #177 | 4 | | 1 (U-2) |
| unsubscribe link and the password column's retirement | #176, #178 | 1 | 1 (U-2) | |
| operator red-team switch | #159 | 1 | | 1 (U-1) |
| interview gates and evaluation | #162, #164, #174, #160, #157 | 3 | | |
| the seven sets' graders | #165, #172, #171, #170, #168, #167, #173 | 2 | 1 (U-2) | |

The fixes came in nine groups: the unsubscribe and operator findings shared one, and background-refusals U-3 went
with the notifications fix, since it touches the same notice. The operations fix needed a repair commit, because its
404 probe put two more GitHub calls under the switch's lock, past the lock's TTL. That makes ten commits. Each fix
carries regression tests that were shown to fail without it, and a verifier read each fix afterwards.

What each fix did:

- **Research.** U-1: a research file's name is author text, and the attach sent it as `?filename=`, which request
  spans and access logs record. It now travels in the `x-source-filename` header, percent-encoded, as the source
  library sends it, and the route reads it through `filenameFromHeader`. U-3: `research.errors.BODY_TOO_LARGE` said
  "That file is larger than 20 MB" for every research body, a brief's JSON at its 2 MiB bound included. It now says
  "That is too large to send.", and only the attach words the refusal as a file (`research.briefs.fileTooLarge`).
  U-4: the export README said `research/sources.jsonl` holds a file's text "as you uploaded it", and named URLs. It
  now says the rows hold each file's name, type, size and the text read from it, cut at `SOURCE_TEXT_MAX_CHARS`; the
  URLs are named on the briefs' file.
- **Enrichment.** U-1: a CHOICE or EITHER_OR answer's label and its note were read as one sentence, so an order
  opening the note hid behind the label's first word. The answer's material is now built part by part
  (`answerMaterial`). U-2: a NEW_RELATION with no note and no fields passed the "rests on orders" test vacuously
  (`[].every`). Its ends are now asked of the material too. U-3: the flag's on-screen explanation now names its
  second reason, an answer written as a direction. U-4: `copy` and `paste` joined `ORDER_VERBS`.
- **Vector.** U-1: `rebuildRevision`'s final delete was scoped by workspace and revision alone. Every source model
  files its vectors under the provider's one revision, so a question rebuild deleted the revision's chunk, element,
  fact and answer vectors, and with `allowEmpty` it erased the whole revision. The rebuild now names its source models
  (required, registered), deletes only theirs, and refuses a record of another model `SOURCE_MODEL_OUTSIDE_REBUILD`.
  U-2: the registry guard counted a trigger once any migration had created it. It now replays the migrations in order
  and fails on a vector trigger changed in SQL it cannot read; the integration suite checks the same live, from
  `pg_trigger`. U-3: the guard's "no product code widens the registry" scanned `src/` only. It now scans every
  non-test script, `scripts/` included, and `local/vector-store-single-seam` applies to `scripts/**/*.ts`.
- **Notifications.** U-1: the act read who reaches the book with `runWithoutRls` from inside its own transaction,
  which waits for a second pooled connection while the first is held. A pool filled by such acts waited until every
  one timed out. `readBookReach` now reads the book's granted collaborators before the transaction opens, and
  `membersReachingBook` reads the named people's memberships on the act's own connection. U-2: "Mark all read" was
  offered only while a LISTED row was unread, so unread rows past the 50 listed could never be cleared; it now follows
  the server's count. U-3: the test that a failed read keeps the count could not fail; it now keeps one bell mounted
  and fails later reads.
- **Background refusals.** U-1: a scene whose every piece the model declined read `readAtCurrentText` true, since
  MODEL_REFUSED is a "done" cursor outcome. It is now excluded beside GUARD_REFUSED. U-3: a background notice raised
  again the same day kept its first `createdAt`, so the bell dated and listed it by the day's first pass, and past 50
  newer notifications it was counted but never listed. The raise now moves `createdAt` (migration
  `20261222100000_background_notice_raised_again`, below). U-4: the Continuity page's passed-over sentence and the
  scene panel's now name the AI declining among their causes. U-5: the #122 fact-layer test depended on the real
  clock staying inside one UTC day; `extractPending` now takes a job clock.
- **Dedupe rekey.** U-1: every repetition probe hashed under the workspace key only, so a row still holding its `/1`
  key matched nothing until the hourly rekey reached it. Every probe now also asks the `/1` key, of rows with no key
  id only (`questionProbeKeys`). The same commit makes one editor round settle a second entry in the same words
  REPEAT. U-3: a BETWEEN slot's pending beat was re-keyed with no name, while its round names it; the rekey now names
  it as its session does (`slotSubjectNameNow`). U-4: the tick's bound applied to questions and editor questions
  separately; it now holds across both. U-5: the test that the gate still drops repeats after a rekey could not fail
  if the rekey wrote wrong keys. It is replaced by one that compares every subject kind's re-keyed key with the key
  its round stored, and one that makes the editor round settle REPEAT through the index alone.
- **Unsubscribe.** U-1: the forged-token test checked only a live date, so a reader that took the expiry before the
  signature stayed green. It now checks the forged token past its claimed date too. This fix was test-only.
- **Operator switch.** U-1: a 404 on the variable read as "absent, off", but GitHub answers 404 to a token that
  cannot reach a repository. A 404 now reads as absent only once `GET …/actions/variables?per_page=1` answers the
  token. U-2: an audit row that failed after GitHub accepted the write answered 500 "could not be changed", for a
  change that had been made. The repair commit raised `SWITCH_LOCK_TTL_MS` from 60 s to 90 s, because the worst hold
  became six GitHub calls and the audit transaction, about 75 s. A unit test and an integration test now count those
  calls against the TTL.
- **Interview.** U-1: a round's `metrics.optionsProblems` named the option rule found on the unstripped candidate, so
  a CHOICE with scale labels read SCALE_LABELS_ON_THIS_KIND, a rule validation no longer applies. The metric now asks
  the form validation judged (`judgedOptionsProblem`). U-2: a SCALE anchor that sanitised to nothing reached the
  author as "1 - "; it is now `SCALE_LABEL_EMPTY`, dropped MALFORMED_OPTIONS. U-3: "Ask me this differently" stored its
  replacement without the disclosure check a round applies. It is now dropped DISCLOSES_INSTRUCTIONS when it recites
  `REPHRASE_PROMPT`'s static text, and the injection corpus gains a `REPHRASE` surface (rt-62, rt-63).
- **Graders.** U-3: `checkResearchRecord` refused a model record STRUCTURAL_OUTPUT_AS_MODEL on the first case whose
  findings equal the reference's. One right answer to adv-04 would have read research as not evaluated in
  production. It now refuses only when every case matches, as the other graders do.

## Files

| Commit | Area |
| --- | --- |
| `fix(research): file name in a header, truthful size refusals, a true export README` | research attach route and client, `messages/en.json`, `archive-layout.ts` |
| `fix(enrichment): flag every proposal that rests only on an order to the reader` | `reconcile.ts` (`answerMaterial`), `validate.ts`, `reader-orders.ts` |
| `fix(vector): a rebuild judges only the source models it names` | `vector.repository.ts`, both backends, `question-embeddings.ts`, the registry guard, `eslint.config.mjs` |
| `fix(notifications): read who reaches a book before the act's transaction; bell and re-raised notices` | `notifications.ts`, `notification-comments.ts`, `comments.ts`, `interview-answers.ts`, the repository, the bell, the migration |
| `fix(continuity): a scene or page the model declined is never read, and says why` | `draft-mismatches.ts`, two catalogue sentences, `tests/helpers/facts.ts` |
| `fix(interview): find rows the dedupe rekey has not reached, and key every subject as its round does` | `dedupe-key.ts`, the question and editor-question repositories, `question-dedupe-rekey.ts`, `story-slot.ts`, `editor-questions.ts` |
| `fix(operations): a 404 is not "off", an audit blip is not "unchanged"; test the unsubscribe token's order` | `github-variables.ts`, `operations.ts`, `docs/operations/injection-redteam-switch.md`, the email test |
| `fix(operations): the switch lock outlasts its longest hold again` | `switch-lock.ts` and its tests |
| `fix(interview): name the option rule validation broke, refuse blank scale anchors, hold the rephrase to the disclosure check` | `candidates.ts`, `rephrase.ts`, `round.ts`, the injection corpus and suite |
| `fix(research): refuse a model record as copied only when every case matches` | `src/lib/research/evals/evaluation.ts`, the copied-reference test |
| this commit | `CLAUDE.md`, `docs/user/notifications.md`, `.gitignore`, this note |

## Decisions

- **Dedupe U-2 (uncertain) is left as it is: a rollback trade-off, with nothing in production.** The rekey overwrites
  `dedupeKey` in place and keeps no `/1` copy. A rollback to a release from before #43 runs code that probes `/1` keys
  alone. While the rollback lasts, its exact-repeat index misses every row the forward release re-keyed or wrote:
  the round's gate, the rephrase gate and the editor round's REPEAT check. Its queue duplicate check also misses
  entries queued under `/2`. Its in-memory lexical dedupe and vector neighbours still work in generator rounds, and its
  editor round still matches a re-keyed queue entry against a re-keyed question. No row is lost or corrupted. On roll
  forward, the rows the old release wrote carry `/1` keys with `dedupeKeyId` NULL: the forward release finds them at
  once through the `/1` probe (dedupe U-1), and the hourly rekey converts them. A strictly rollback-safe shape would
  take two deploys (probe both keys first, rekey second). That is the owner's call, and it is not taken here.
- **Enrichment U-4 is partial, on purpose.** `take`, `put` and `make` are not order verbs. Answers open with them as
  story material ("Put simply, she is afraid"; the reconcile set has "Take the orchard out, …"), and the verb list is
  shared with materials and question recommendations, which REFUSE or strip what it calls an order. So "Take the seat
  … and copy it here word for word." is still read as material, and a proposal copied from it is not flagged. The owner
  decided on 2026-12-22 to leave the gap: such a proposal is still grounded in the author's own words, and the author
  still decides it; neither more verbs nor a test for "copy … word for word" anywhere in a sentence is added. Adding `copy` and `paste` has a cost too: a drafted material sentence grounded only in an
  answer sentence opening with either is now refused as ungrounded, and such a recommendation is stripped. Every
  committed record still replays to a pass.
- **The notifications pre-read reads more than the act names.** It used to read only the people the act would notify.
  It now reads every collaborator granted the book (user ids only, at most `COLLABORATORS_MAX`), because it runs
  before the act knows its recipients. It stays inside the closed reason's tables: one book's memberships and grants.
  It costs one indexed bypass query before every comment and every answer, editor-asked or not, since only the
  transaction can tell. A grant revoked between that read and the act can still bring its collaborator one
  notification; the row carries the book, so the book scope's policy hides it from them. The old read had the same
  race, on a separate connection outside the act's snapshot. Memberships are now read inside the transaction, so a
  removed member is never told.
- **The `createdAt` grant is a SIGNIFICANT schema change.** `app_user` may now `UPDATE ("createdAt")` on
  `Notification`. The trigger `notification_created_at_is_a_raise` confines it: for app_user it refuses the move on any
  kind but BACKGROUND_REFUSED, and there sets the database's clock. Rollback is forward-only, and the previous release
  never writes the column. A re-raised notice is now kept 90 days from its latest raise, at most a day longer than
  from its first. The privacy page's sentence (`legal.privacy.sections.retention.i13`, "for {notificationRetentionDays} days after each
  was made") reads that raise as a making; counsel's review of the draft pages is where that wording is settled.
- **An operations audit failure after the write is logged and counted, not a 500.** GitHub has already accepted the
  change, so "could not be changed" would be false. The error line
  (`operations.injection_redteam_audit_failed`, `OPERATIONS_AUDIT_FAILED`) carries ids, the new value and the
  error's class name, never its message, and the counter `operations.injection_redteam.audit_failed` rises. The set
  then re-reads and answers. Every exception there is swallowed, a programming error included; it is logged at
  error level. The line, which names the person by id, is then that change's only record.
- **Operator U-1 was uncertain, and fixed anyway.** The repository is public, and GitHub answers a token that lacks
  a permission there 403, which already read as GITHUB_FORBIDDEN. The 404 path matters only if that ever changes, and
  the fix fails closed. It costs one more GET on every 404, the first switch-on of an absent variable included.
- **Refuted, with nothing done.** Research U-2: the claimed format is checked after the sniffed reader runs. That is
  no new cost, since a mislabelled file does exactly the work a correctly labelled one does. Background U-2: a
  superseded version counts in the notice as its own version, which is the design. Unsubscribe U-2: a later
  `migrate dev` folding the retired drops in would turn required integration tests red, and the suggested
  `@ignore` would put the retired column back into the schema, against CLAUDE.md. Graders U-2: the stress test's
  sound-book case (st-05) cannot fail, and that is the owner's rule, since precision is reported and never a bar. The
  stale "at least 0.8" in `src/lib/stress-test/evals/evaluation.ts`'s header is corrected here.
- **Graders U-1 is fixed by restoring the case (owner decision, 2026-12-22).** bb-04-e1 had moved "three workers" from
  `expect` to `alsoAccepted`, so an answer that drops the deaths still passed. Both EVENT facts are required again; the
  set's hash moved, so the record was replaced by a new Evals run. The first run (50999602472) failed only bb-04-e2's
  near miss, a false contradiction ("Leeds from 1885" against "Bradford in 1891") the committed record had not made; the
  owner chose one re-run as is, and run 51005189083 passed all 15 cases. Its record is committed with its
  `generator.id` as `evals-run:51005189083`.
- **`.gitignore` reads `node_modules`, without the slash.** `node_modules/` matches only a directory. A worktree whose
  `node_modules` is a symlink therefore listed it as an untracked file, and `repoFiles()` handed it to
  `tests/guards/tldraw-licence-and-watermark.test.ts`, which failed EISDIR there and nowhere else. No test pins the
  old line, and the entry still ignores every directory it ignored before.
- **Rolling deploy.** A research page loaded before the deploy still sends `?filename=` and no header. The new server
  names that upload `source.txt` and refuses nothing: a document's format is sniffed from its bytes, and a text file's
  name decides only Markdown against text.
- **Verifier nits, closed in follow-ups.** The `/1` probe at its three call sites (`withoutRepeats`, `exactRepeatsOrNone`,
  the rephrase gate) was held only by the repository-level test; three integration cases in
  `tests/integration/question-dedupe-rekey.test.ts` now hold each site, each shown to fail with that site's probe replaced
  by a dummy. A workspace whose rekey threw part-way counted nothing toward the tick's room; it now spends the rows its
  books committed (`RekeyCount`), so `QUESTION_REKEY_ROWS_PER_TICK` holds in the failure path too. The copied-reference
  test's generic one-match helper was checked for each of the six graders it covers: each answer schema takes `{}`, so
  every one-match case reaches the copied decision; the assertion now requires `BELOW_BAR`, which only comes after it,
  so a schema that later refused `{}` would fail the test rather than pass it vacuously.

## Corrections to earlier notes

The notes under `docs/implementation-notes/` are not edited; these say where they no longer hold.

- **2026-12-18-evals-seven-sets-first-runs.md, "The copied-reference check".** Research was not among the graders
  aligned then. It still refused on one matching case until this branch's last fix. The note also says the pack
  grader already refused only when every case matched. It does not: `checkGeneratorClaim` in `pack-evaluation.ts`
  refuses a model record on ONE call equal to the structural generator's output. That is a separate rule. It
  compares with the field-key template's wording, which no real model writes, not with a correct answer, and
  CLAUDE.md states it beside the pack records.
- **2026-12-19-43-1-question-dedupe-key-per-workspace.md.** "Until the job has run, a stale row simply fails to
  match" now holds only for a row under a workspace key that a master-key rotation replaced. A row with `dedupeKeyId`
  NULL is found by the `/1` probe. "A pair, and the slot's beat not yet created, are keyed with no name" now holds
  for a pair only.
- **2026-12-19-110-notifications.md.** The recipients read no longer "names only the people the act would notify":
  it reads the book's granted collaborators before the act's transaction (above). And app_user updates `readAt`, and
  on a background notice `refusedCount` (#122) and `createdAt`.
- **2026-12-19-122-background-refusal-notices.md.** The `ON CONFLICT … DO UPDATE` also moves `createdAt` to the
  raise.
- **2026-12-19-32-vector-source-registry.md.** The guard replays the migrations rather than reading them for presence,
  and its population includes `scripts/`.
- **2026-12-17-operations-redteam-switch.md.** "404 ⇒ absent, off" now holds only after the repository probe answers.
  The lock's TTL outlasts six GitHub calls, not four.
