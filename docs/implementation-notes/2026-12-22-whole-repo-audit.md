# 2026-12-22 — The whole-repository audit and its fixes

**Commits:** the 55 `fix(…)` and `feat(…)` commits from `8fa3d71d` to `eb434e03`, on top of `c693dacb`, then the
docs commits that add this note and bring `CLAUDE.md` and the help pages in line with them. Four round-3 fixes land
in separate commits after these and are not described here (see the end of "Design").

## Design

The audit read the whole repository at `c693dacb`, one reviewer for each area (auth and the edge, the bible and the
canvas, interviews, enrichment, research, sources, facts and continuity, the manuscript, exports, the author's data,
collaboration, billing, email, jobs and infrastructure, deployment, the model layer, legal pages and the guards).
Each reviewer read its area in full and followed the callees. A second reviewer then checked every finding on its
own, with the code and, where it could, a scratch probe.

The audit raised 123 findings: 119 confirmed and 4 refuted (A-13, A-19, A-102, A-119). The confirmed findings were
re-graded on verification: 3 high, 41 medium and 75 low. They fell into 18 fix groups:

| Group | Findings |
| --- | --- |
| auth and web | A-1, A-2, A-3, A-5, A-79, A-82, A-83, A-118, A-123 |
| bible and canvas | A-58, A-114, A-115, A-116, A-117 |
| billing | A-9, A-10, A-11, A-12 |
| collaboration and sources | A-17, A-18, A-39, A-45, A-46, A-107 |
| comments | A-6, A-7, A-8, A-120 |
| the author's data | A-63, A-64, A-65 |
| deployment | A-84 to A-91, A-111, A-122 |
| enrichment | A-25 to A-29, A-121 |
| exports | A-57, A-59, A-60, A-61, A-62, A-74, A-75, A-76 |
| facts and continuity | A-44, A-47, A-48, A-49, A-77, A-108, A-109 |
| interviews | A-20 to A-24 |
| jobs and infrastructure | A-33, A-66 to A-70, A-78, A-80, A-110 |
| legal pages, launch checklist and guards | A-93, A-94, A-95, A-97 to A-101, A-103 to A-106 |
| lifecycle email | A-4, A-71, A-72, A-73 |
| manuscript | A-50 to A-56, A-81, A-113 |
| the model layer | A-14, A-15, A-16, A-92, A-112 |
| research | A-30, A-31, A-32, A-34 to A-38 |
| source readers | A-40 to A-43, A-96 |

The fixes went through three rounds. In each round a group's fixer wrote the fix and regression tests that were
shown to fail without it. A verifier then read the fix adversarially, as an attacker of the fix rather than a
reviewer of the diff, and its residual problems became the next round's work. Round 1 fixed the findings and round 2
closed what its verifiers found. The groups whose round-2 work raised new questions to the owner (comments, the egress
index, covers, memory) were re-cut as their own groups, and a group whose verifier still found something was repaired
again before the next round. Round 3 ran only for the groups whose verifiers still found something after that. Four
round-3 fixes are NOT in the commits above and land in commits of their own:

- **enrichment**: a special scheme with a single colon after punctuation inside a word (`letters—https:10.0.0.1/c`,
  `x/https:intranet/c`) still names no address at `eb434e03`;
- **the guards' reach**: queries the comments guard does not follow (a conditional or `??` initialiser, a name bound
  again in another scope), and gaps in the CI workflow guard;
- **the source readers' memory**: two slow 20 MiB uploads still take the whole admission charge, so a small text
  upload is refused behind them;
- **the model layer**: the guard's middle view folds the line terminators to a newline where the reading before A-15
  saw a space, so a rule with a space in it can miss an escaped CR between its words.

`CLAUDE.md`, as the docs commits leave it, describes the code at `eb434e03`; each of those four fixes has to bring
it in line with its own change when it lands (the special-scheme sentence, the comments guard's forms, the upload
admission, the guard's views and `GUARD_RULES_VERSION`). The findings, the verifiers' notes and the owner's answers were working files of the
session and are not committed; this note is their record.

Three themes ran through most groups, each fixed in more than one way:

- **Work done before its bound.** Several paths decrypted, parsed, priced, rendered or matched the whole of what they
  were given before checking its size. The fixes differ by case. The bible export is measured by stored size in SQL
  and refused by name (`EXPORT_TOO_LARGE`, `BIBLE_TOO_LARGE`) before anything is decrypted; a share link measures the
  stored bytes of the fields first, decrypts at most its bound and names the cut. The freeform sanitiser's parse work
  and HTML nesting are counted first and refused by name. The DOCX and PDF readers are admitted and pooled within the
  web container's memory (`SOURCE_READER_BUSY` past it), the DTD scan was made linear, and no archive is rebuilt for a
  DOCX any more: mammoth reads the checked entries, moved to its worker. Source pricing moved out of the upload's
  transaction: each chunk's share is priced once and stored, and a dispatch prices from the stored shares. The guard's
  matchers were made linear and given no cap (owner decision 2).
- **A pool, a slot or a lock held by one party.** One workspace could fill every worker slot, the export queue, a
  connection pool through an authorization denial, or a process's parse workers. The worker slots, the export queue
  and the parse workers now each have a per-workspace or per-process bound, a workspace-wide one counted where a
  collaborator's narrowed view cannot under-count it (a SECURITY DEFINER function). The pool needed no bound: the
  denial is now recorded after the transaction rolls back, so it never waits for a second connection (A-120).
- **A collaborator reaching the workspace's own data.** Series facts, the author bio in a stored export, and series
  source questions reached people the spec says may not have them. A series fact is now decided only by a full member
  (`workspace.shared`), from the Facts page or the member's own interview answer. A stored bible export never carries
  the bio, and one built before is served without it to a viewer without `workspace.shared`. A series source
  question's text is withheld from a reader without `series.view`, and answering one needs `workspace.shared`.

## Files

| Area | What changed |
| --- | --- |
| `src/proxy.ts`, `src/lib/errors/api.ts`, `src/lib/security/same-origin.ts`, `src/lib/auth/redirect-path.ts` | the same-origin check on mutations; the mutation tier keyed on the session user; redirect paths judged after dot segments resolve; the read tier keyed only on a claimed slug |
| `src/app-layer/usecases/comments.ts`, `src/lib/collaboration/comment-shares.ts` | per-thread reads, one budget per listing, thread and book caps, the owner's deletion, denials outside the transaction |
| `src/app-layer/jobs/`, `src/app-layer/usecases/long-jobs.ts` | the long and nightly queues, the workspace bound on long jobs, the shutdown signal for every long job, SMTP deadlines |
| `src/lib/sources/`, `src/lib/archive/zip.ts`, `src/lib/launch/web-memory-budget.ts` | upload admission, the readers' pools, paced ZIP reads, sliced scans and block reads, stored price shares, the web-memory gate |
| `src/lib/bible/`, `src/app-layer/usecases/bible-export.ts`, `src/lib/canvas/` | stored-byte bounds before export, a sliced bundle build, PDF page and character bounds, the bible build gate, a sealed list cursor, freeform sanitiser work budgets |
| `src/app-layer/usecases/exports.ts`, `export-retention.ts`, `prisma/migrations/` | the workspace's export bound, snapshot structure ids, the cover cap and retention, no author bio in a stored export |
| `src/app-layer/usecases/workspace-export.ts`, `scene-purge.ts`, `workspace-deletion.ts` | numbered book folders, every table of author data, purges that drain by cursor and budget |
| `src/app-layer/usecases/research-*.ts`, `src/lib/research/` | the egress index over all the author's text, egress lists from rows, the scope picker's search and cap |
| `src/app-layer/usecases/source-*.ts`, `continuity-check.ts`, `draft-read.ts`, `src/lib/draft-facts/` | series facts decided by full members, pair order, the cursor kept on a late failure, name links past 200, the prefill fold |
| `src/app-layer/usecases/interview-*.ts`, `enrichment-*.ts`, `src/lib/text/url-mentions.ts` | audit last, the rephrase's gates, long sessions, pair-only reconcile, bulk and relation-end views, every URL scheme |
| `src/lib/ai/guard/`, `src/lib/ai/prompt-frame.ts`, `src/lib/redteam/` | the guard's three views, linear matchers, every line terminator, the request frame's hash, an honest red-team verdict |
| `src/components/manuscript/`, `src/lib/security/html-nesting.ts` | the HTML nesting bound, the scene editor's counts, restores, card and note edits, the draft buffer's comparison |
| `deploy/`, `.github/workflows/`, `.secret-patterns` | backups with the running release's script, record before roll, the symlink lock, staged mounts, encrypted Mac dumps, the deploy root outside git, pinned actions, new secret patterns |
| `src/lib/launch/`, `src/lib/legal/`, `tests/guards/`, `tests/unit/ci-workflow.test.ts` | the launch checklist reading what is committed and the env schema, the sub-processor wording, guards that reach the regressions they name |

## Decisions

The owner's decisions, all of 2026-12-22:

1. **Comments.** The workspace OWNER may delete any comment, audited and through the undo toast. A thread holds at
   most 200 comments (409 `THREAD_FULL`) and a book at most 500 threads (409 `BOOK_THREADS_FULL`). Edits stay the
   writer's alone.
2. **No cap on a data block's length.** The guard's matchers are linear, and every feature bounds what it sends.
3. **The research egress index** covers interview answers and submission materials (answers and drafts) as well as
   the bible and the manuscript: they are the author's own words. Comments (other people's words) and source chunks
   (third-party text) stay out, each with its reason in `tests/guards/research-egress-index-coverage.test.ts`.
4. **Web memory.** The web container's limit is raised so the readers fit, and the launch checklist's `web-memory`
   gate must pass on the committed compose files. The DOCX bound stays at least 512 MB heap and 768 MB memory, enough
   for a 150,000-word Word manuscript. The committed figures depart from the decision's on both hosts, because the
   DOCX floor takes 192 MB more than the budget the decision's figures were sized against, and the owner is asked to
   confirm both: the VM's web is 2240m (heap 1024) against about 2048m; the Mac Mini's is 2112m (heap 896) against
   about 1952m, its raise of 832 MB taken from the worker (192 MB, to 1088m) and ClamAV (384 MB, to 2176m), 576 MB
   against the decision's about 420 MB, and from 256 MB of the cap that was spare. The Mac compose file and
   `docs/deployment.md` record both.
5. **Covers.** A removed cover is deleted once no export naming it can still be rebuilt, and a book keeps at most 20
   stored covers. Past that the oldest removed cover goes, and a rebuild of an export naming it fails `COVER_GONE`.
6. **Long jobs.** `LONG_JOBS_IN_FLIGHT_MAX` is 2 across a workspace's ingestions, research runs and stress tests,
   together, every book counted.
7. **Nightly jobs.** `NIGHTLY_JOB_CONCURRENCY` is 3.
8. **Mac Mini dumps** before a migration are always encrypted: an apply without a recipients file is refused. Each
   apply deletes dumps older than 35 days before it keeps the newest three.
9. **ClamAV on the Mac Mini.** Concurrent database reload is turned off, so the daily reload holds one database
   inside the container's limit. Scanning pauses for about a minute during the reload, and an upload in that minute
   waits or is refused. At `eb434e03` the mounted configuration is not yet in the compose file; it must be before the
   next Mac Mini apply.

The main trade-offs:

- **Refuse, never cut.** Where a bound was added (a bible too large for one PDF, a document with too many blocks, a
  bundle with too many relations, a full thread), the request is refused by name. Nothing is cut silently, because a
  cut export or a cut index would look complete.
- **A workspace bound is counted by a SECURITY DEFINER function.** A collaborator's transaction sees only its granted
  books, so a count made there would under-count a workspace-wide bound. Two functions (`export_workspace_in_flight`,
  `long_jobs_in_flight`) each return one integer for the bound workspace and refuse any other. A nested owning-client
  read inside a locked transaction was rejected: it needs a second pooled connection, which is the pool starvation
  A-120 found.
- **Never await a denial inside a transaction.** An `AUTHZ_DENIED` row needs a connection of its own, so a refusal
  found inside a transaction is thrown out of it and recorded after the rollback.
- **Readers in the web process.** Source files are still read in the web process, on worker threads, rather than
  moved to the worker container. Moving them would have changed the upload flow, and every author uploads; the
  readers' memory is held to the container's limit by the admission, the pools and the gate instead.
- **The guard reads three views.** A decode that could hide a match was replaced by matching over several views of
  the text, so decoding only adds matches. The cost is up to three passes per rule, each linear.
- **Purges drain by cursor and time.** A fixed daily batch could leave deleted data past its promised window. Each
  daily run now drains due rows until its time budget is spent, and the next day's run continues from its cursor. A
  backlog larger than one run's budget still takes as many days as it needs; nothing runs again sooner.
- **The deploy records before it rolls.** A failure after the roll then leaves a record that names what runs, and a
  rollback goes one release back, not two. The rollback itself records only after its roll is up.
