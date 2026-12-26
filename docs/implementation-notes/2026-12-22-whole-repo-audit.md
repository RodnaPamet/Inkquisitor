# 2026-12-22 — The whole-repository audit and its fixes

**Commits:** the 55 `fix(…)` and `feat(…)` commits from `8fa3d71d` to `eb434e03`, on top of `c693dacb`; the round-3
fixes and the round-4 work from `f4b88334` to `9e8e7e5c` (with the docs commits `68228752`, `f9f252d6` and `1c209e47`
among them); then the final review's sweep, one fix branch an area, and the docs commit that brings `CLAUDE.md`, the
operator docs, the help pages and this note in line with all of it ("Round 4, round 5 and the final sweep").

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
round-3 fixes landed after `eb434e03`, in commits of their own (`f4b88334` to `033a8520`):

- **enrichment**: a special scheme with a single colon is now an address wherever it starts at a word boundary, after
  punctuation inside a word included (`letters—https:10.0.0.1/c`, `x/https:intranet/c`);
- **the guards' reach**: the comments guard follows a query chosen by a conditional, `??`, `||` or `&&`, a name bound
  again in another scope and a relation method taken off a query; the CI workflow guard holds every step, the
  service containers and npm's lifecycle scripts, and reads `ci.yml` as the runner parses it too;
- **the source readers' memory**: a small-upload reserve, so two slow 20 MiB uploads no longer refuse a small text
  upload, and ClamAV's reload is not concurrent on the Mac Mini (decision 9);
- **the model layer**: the guard reads four views, the reading before A-15 byte for byte among them, so a rule with a
  space in it still matches across an escaped CR.

The findings, the verifiers' notes and the owner's answers were working files of the session and are not committed;
this note is their record.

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

### Round 4, round 5 and the final sweep

Round 4 asked the owner how to bound the uploads that arrive at once (decision 10). The upload routes left the
proxy's matcher (`7e4a9c41`), so Next never copies their bodies, and `next.config.mjs` stamps their security headers
with a policy of their own. Its review found that the exclusion, written to match any case, sent `…/exports/Cover`
(the GET of `exports/[exportId]`) past the read tier and the gate; the exclusion is now exact lower case with
`experimental.caseSensitiveRoutes` on (`2fe720c5`), and every read of a request's body but `readBoundedBytes` is
refused by the TypeScript checker (`8d1e8d5b`). The remaining round-4 commits close the guards' residuals
(`a998263c`, `3cad5bbe`, `9e8e7e5c`): the model guard's documented views, and the CI guard holding every package npm
ci links from the lock's keys.

The final review read the merged change again by area, and each area's finding became a fix branch merged after
`a306fbf2`:

- **sources**: an admitted upload must keep a pace and be in within two minutes, or is refused `UPLOAD_TOO_SLOW`, its
  workspace cooled down; one block's text is built a piece at a time; the chunk sanitiser yields; the old upload paths
  answer a 307 to the new ones for one release;
- **exports**: a freeform leaf is charged the passes it really takes; a stored bundle's bio strip reads the central
  directory first and runs paced under an export slot; a map share link names the relation-note cut; a cover-gone
  rebuild is written once per original;
- **interviews and research**: the egress index is built in pieces with one segmenter pass a text, and a run with no
  separator is cut at a hard bound (`INDEX_PIECE_CHARS`) with `HARD_CUT_WINDOW_CHARS` either side read again whole, so
  a 400,000-character unpunctuated scene indexes without a `RangeError` and a quotation across the cut is still found;
  a co-author's close leaves a series source question unanswered; the linear-time tests count work instead of timing
  it;
- **facts**: a stress test's citation of, and a weak point citing, a series source are withheld from readers without
  the series library, from a marker stored on each citation when the weak point is written and taken from the canon
  the model was shown, so the withholding outlives the series source's removal, also during the run (an older weak
  point citing a fact or passage that is gone is withheld as possibly series); the withholding goes by citation only
  (decision 13), and series citations are kept first when a weak point's citations are cut; blank-filler thread titles
  are refused;
- **collaboration**: every name-derived workspace slug is renamed to a neutral one and kept as an alias (A-118); the
  entry redirects address a workspace at a slug the session's own cookie admits; the read tier keys a workspace's
  budget on the claim's workspace id, so both slugs spend one budget under any cookie; a page reached at the alias moves
  to the new slug only once a read there is admitted;
- **manuscript**: a buffered draft on offer survives an Accept, a restored version and text typed before the offer;
- **jobs**: a long or nightly job for a deleted workspace does nothing; a new queue ships in two deploys;
- **database**: `SourceChunk`'s share CHECK is validated off the exclusive lock, and every SECURITY DEFINER function is
  held to one shape by a census;
- **deployment**: the apply lock is visible to an older release's lock code; heartbeat URLs and Sentry DSNs are secret
  patterns;
- **the guards**: the CI guard holds every command the lock links, every lock entry's source, exactly which entries
  carry an install script (`LOCK_INSTALL_SCRIPTS`), and the scripts a step runs; the import graph reads an output
  extension as its source; the body-read, cross-origin and comments guards reach further (the comments guard's
  upstream census, `COMMENT_PATH`); the cross-origin exemption is a symbol, `CROSS_ORIGIN_ALLOWED`, which only an
  import can hold, and the guard censuses the modules that import it; no JavaScript module sits under `src/` or
  `packages/ui/src/`; the egress index's classification is shared with an integration test that plants every indexed
  column. The lock checks then moved into `scripts/check-lock.js`, which every installing CI job runs before `npm ci`
  (decision 15), and each guard the reviews tightened says what it defends against (decision 14); the shapes the
  reviews built past them are issue #194.

The fixes for these residuals went through the same find, fix and adversarial check, and stopped at three owner
decisions (13 to 15) where the next round would have been a choice rather than a fix.

## Files

| Area | What changed |
| --- | --- |
| `src/proxy.ts`, `src/lib/errors/api.ts`, `src/lib/security/same-origin.ts`, `src/lib/auth/redirect-path.ts` | the same-origin check on mutations, opted out of only with the `CROSS_ORIGIN_ALLOWED` symbol; the mutation tier keyed on the session user; redirect paths judged after dot segments resolve; the read tier keyed only on a claimed slug, an alias on its workspace's own |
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
| `src/proxy.ts`, `next.config.mjs`, `src/lib/security/csp.ts`, `tests/helpers/upload-routes.ts`, `tests/guards/incoming-request-body-reads.test.ts` | the upload routes outside the proxy, their headers and policy, every other body read refused (decision 10) |
| `deploy/clamav/clamd.conf`, `deploy/docker-compose.mac.yml`, `deploy/vm-apply/remote.sh` | ClamAV's reload not concurrent on the Mac Mini, staged and bound like every mounted file (decision 9) |
| `src/lib/workspace/slug-alias.ts`, `prisma/migrations/20261226050000_workspace_slug_alias/`, `src/lib/auth/workspace-gate.ts`, `src/app-layer/usecases/entry-redirect.ts` | every workspace slug neutral, the old one kept as an alias; the entry redirects address a slug the session's claims admit |

## Decisions

The owner's decisions: 1 to 12 of 2026-12-22, 13 to 15 of 2026-12-23, and 16 of 2026-12-26.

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
   DOCX floor takes 192 MB more than the budget the decision's figures were sized against, and decision 12 confirms
   both: the VM's web is 2240m (heap 1024) against about 2048m; the Mac Mini's is 2112m (heap 896) against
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
   waits or is refused. `deploy/clamav/clamd.conf` (the pinned image's settings and `ConcurrentDatabaseReload no`) is
   bound read-only into the clamav service on the Mac Mini alone (`f4b88334`).
10. **Uploads arriving at once.** The upload routes (sources, the manuscript import and its preview, research brief
   files, the bible bundle and concept-note imports, export covers: every route that reads a large body) are taken out
   of the proxy's matcher, so Next never copies their bodies before the route runs. Each keeps its own
   authentication, workspace and admission checks, gets its security headers from `next.config.mjs`, and stamps its
   own `x-request-id`; the partition test and the security-headers E2E stay complete. A security-middleware change,
   shipped with a risk assessment and a rollback plan.
11. **freshclam's `TestDatabases` on the Mac Mini: measure it first.** Before the next Mac Mini apply the operator
   reads ClamAV's memory peak after a signature update (the command is in `docs/deployment.md`, "Memory"); if it
   passes the 2176 MB cap, `TestDatabases` is turned off then. No configuration change now.
12. **The committed memory limits stand**: the VM's web 2240m; the Mac Mini's web 2112m, worker 1088m and ClamAV
   2176m, larger than decision 4's "about" figures and sized for a 150,000-word Word manuscript. The launch checklist's
   memory gate passes on both hosts.
13. **Stress-test weak points and the series library: by citation only.** A weak point is withheld from a reader
   without `series.view` (an editor or beta-reader collaborator, D46 answer 12) when it cites a series fact or passage,
   from the stored marker. A word-overlap check that tried to catch a weak point restating a series fact while citing
   only the book was measured, hid half of a book's own weak points, missed paraphrase and inflection and told editors
   something false, and was dropped. Model-written wording, in weak points and in interview questions, may draw on
   series sources, and the collaboration guide says so.
14. **Structural guards defend against honest mistakes.** A guard catches the ordinary code an honest contributor or
   an assistant might write. A deliberate author with commit access, who could as well edit the guard, is caught by
   review and the merge rules. The guards stay as they stand; the deliberate-evasion shapes found are issue #194.
15. **CI checks the lock before installing.** `node scripts/check-lock.js`, with nothing installed, runs before every
   install in every required job (the Docker job's image builds included), so a lock or package.json edit cannot run an
   install script, a native build or a stub command before the check that would refuse it.
16. **The Mac Mini's caps sum to 11.25 GB.** Merging main brought TEI's measured 2304m (its 2560-token bound was killed
   at 2048m under load) beside this branch's web, worker and ClamAV caps (decisions 4, 9 and 12). Both had spent the
   same spare 256 MB, so every cap stays and the total moves from 11 GB to 11.25 GB of OrbStack's 12, leaving its own
   Linux about 768 MB if every container sat at its cap at once.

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
- **The guard reads four views.** A decode that could hide a match was replaced by matching over several views of
  the text, so decoding only adds matches and every match the guard made before A-15 is still made. The cost is up to
  four passes per rule, each linear.
- **Upload routes outside the proxy.** Taking them out (decision 10) means the proxy's pre-filter, its read tier and
  its request id no longer run for them; each route holds only mutations, checks the membership in the database
  itself (the proxy's gate was only ever a pre-filter), and supplies its own request id. The cost is that a body read
  any other way than `readBoundedBytes` would hide a new upload route behind the proxy's 3 MiB copy, which is why that
  read is refused by the type checker everywhere under `src/`.
- **Purges drain by cursor and time.** A fixed daily batch could leave deleted data past its promised window. Each
  daily run now drains due rows until its time budget is spent, and the next day's run continues from its cursor. A
  backlog larger than one run's budget still takes as many days as it needs; nothing runs again sooner.
- **The deploy records before it rolls.** A failure after the roll then leaves a record that names what runs, and a
  rollback goes one release back, not two. The rollback itself records only after its roll is up.
