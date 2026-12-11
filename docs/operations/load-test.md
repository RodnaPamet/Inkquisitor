# The load test: a hundred authors, streams included

Subphase 7.H-b (7.H item 3; owner decision 2026-12-11). Expected launch concurrency is about ten authors, so the load
test runs **one hundred concurrent authors**, each streaming interview rounds, and checks that the stream capacity is
enforced cleanly. The launch checklist's `load-test` gate records the run.

## What it does

`npm run load:http` (`scripts/load-test/`) starts N virtual authors, spread over a ramp. Each one:

1. signs in through the **test sign-in** (a new account and workspace each),
2. creates a book and a character, reads the book's board page, saves a bible field,
3. starts an interview whose first round **streams**, answers every question, closes the round (its reconcile is a
   model call) and streams the next round, answering that too,
4. adds a chapter and a scene, saves the scene's text, and runs a word search.

It reports, per step, the requests, the successes and their p50 / p95 / p99 / max in milliseconds, every refusal by
its code, and what became of every stream: asked, accepted, completed, refused for capacity (by the bound the server
named), never served, broken, and how many were open at once. It prints no author text.

A stream refused `429 STREAM_CAPACITY` is retried, as an author would click again: after `Retry-After` when the
server sends one (it does: `STREAM_RETRY_AFTER_SECONDS`, 5, since 7.H-b), else a back-off of 1, 2, 4, 8, 16, 16 …
seconds with jitter, up to `--stream-retries` (10) times. The interview page itself does the same, a bounded number of
times (`src/components/interview/stream-retry.ts`), saying it is waiting for a free slot.

**It passes** only when every refusal was one the product names (a 429 with a code), every accepted stream ended with
`done` after its round was committed, no request failed or hung (a 5xx, any other 4xx, a timeout, a network error, a
refusal event inside an accepted stream), every author was served a stream, and every author finished. Exit 0 passes,
1 fails, 2 could not start.

## What it may target

A **loopback** server only (`localhost`, `127.0.0.0/8`, `::1`). `--allow-remote` permits another host, but **never the
production host**: the operator's domain and every name under it are refused whatever the flags say. The harness signs
in through the test sign-in, which a server registers only when its `APP_URL` and `NEXTAUTH_URL` are loopback, so the
deployed service would refuse it anyway. The deployed service is never load-tested.

## Running it at a hundred

On the Mac Mini (or any machine like it), against a production build of the commit being launched:

```bash
npm ci && npm run build
# Postgres with pgvector and a password-protected Redis, as the compose stack runs them; then:
npm run migrate:deploy

APP_URL=http://127.0.0.1:3100 NEXTAUTH_URL=http://127.0.0.1:3100 \
AUTH_TEST_SIGN_IN=1 AI_MODEL_STUB=1 AI_DISABLED=0 AI_MODEL_STUB_LATENCY_MS=15000 \
DATABASE_URL=… REDIS_URL=… AUTH_SECRET=<random> DATA_ENCRYPTION_KEY=<random> \
AV_SCAN_MODE=disabled FILE_STORAGE_ROOT=<a scratch folder> LOG_LEVEL=warn \
  npx next start -H 127.0.0.1 -p 3100

npm run load:http -- --target http://127.0.0.1:3100 --authors 100 --ramp-seconds 10 --out load-report.json
```

- **`AI_MODEL_STUB_LATENCY_MS`** sets how long the stubbed model takes to answer (default 250 ms, at most 120000).
  Set a real model's latency (15000 is a fair balanced-tier figure): a round makes two calls, so its stream is held
  about 30 s, as a real round holds it. At the default a round is over in a few seconds and the stream capacity is
  barely met, which tests nothing about it.
- **Rate limits stay on.** Each virtual author sends its own `X-Forwarded-For` address (from `198.18.0.0/15`, the
  benchmarking range), the address the one trusted proxy writes in production (`TRUSTED_PROXY_HOPS=1`), so each
  author is its own client to every tier, as real authors are. `--no-forwarded-for` makes them all one client.
- Use a scratch database: the run creates a hundred accounts and workspaces.
- Record the run in `docs/launch-reviews/launch-record.json` under `load-test`: `ranAt`, `trafficMultiple` (10),
  `concurrentStreams` (the most open at once), `streamCapacityEnforced: true`, and the report as evidence.

The E2E job runs the harness at five authors against its stub server on every pull request
(`tests/e2e/load-smoke.spec.ts`), and `tests/unit/load-test-harness.test.ts` holds its rules.

## What was measured (2026-12-11, 7.H-b)

One `next start` process, Postgres 16 with pgvector connected directly (no PgBouncer), Redis, and the harness, all on
one 4-vCPU, 15 GB Linux VM; a hundred authors over a 10 s ramp. These are not the Mac Mini's figures: run it there.

| Run | Model latency | Stream cap | Result |
| --- | --- | --- | --- |
| A | 250 ms | 32 (as shipped) | PASS. 2,606 requests, no error; 200 of 200 streams completed, at most 30 open; 6 refused `PROCESS_AT_CAPACITY`, all served on retry. Stream p95 5.5 s; the other steps' p95 1.5–2.8 s, the process CPU-bound. |
| B | 15 s | 32 (as shipped) | **FAIL**. No error, no broken stream, every refusal a clean 429 `STREAM_CAPACITY` (`PROCESS_AT_CAPACITY`, 892 of them); at most 32 open; **21 of 100 authors were never served** after ten retries (about 107 s of waiting). |
| C | 15 s | 128 (a scratch build, not shipped) | PASS. 2,600 requests, no error; 200 of 200 streams, 100 open at once, none refused; a round's stream took its model time (p95 31.9 s); the other steps' p95 0.2–1.9 s; the process's resident memory peaked at 950 MB (282 MB at start). |

**What that meant, and what was decided.** The capacity was enforced exactly as designed: past 32 open streams a
process refused with a named 429 and never a 500 or a hang, and a stream it accepted completed. But **32 streams a
process could not serve a hundred authors streaming at once** at a real model's latency: a round holds its slot about
30 s, so a hundred authors need about a hundred slots at the peak, and a third of them waited out every retry.

**The owner decided (2026-12-11):** 128 streams a process (`MAX_STREAMS_GLOBAL`), 4 a workspace unchanged, a
`Retry-After` on every `STREAM_CAPACITY` 429 (`STREAM_RETRY_AFTER_SECONDS`, 5), and the interview page waiting it out
on its own, a bounded number of times, before it shows the refusal. Run again with that build, the web process's
heap capped as on the Mac Mini (`NODE_OPTIONS=--max-old-space-size=896`):

| Run | Authors | Model latency | Stream cap | Result |
| --- | --- | --- | --- | --- |
| D | 100 | 15 s | 128 (shipped) | **PASS**. 2,600 requests, no error; 200 of 200 streams completed, 100 open at once, none refused; round p95 32.2 s; the other steps' p95 0.2–2.3 s; resident memory peaked at **569 MB** (282 MB at start). |
| E | 140 (past the cap) | 15 s | 128 (shipped) | **PASS**. 3,691 requests, no error; 280 of 280 streams completed, **128** open at once; 51 clean 429 `PROCESS_AT_CAPACITY`, every one served after its `Retry-After`; no author unserved; resident memory peaked at **638 MB**. |

**Memory on the Mac Mini.** The web service's limit there is 1,280 MB with an 896 MB heap
(`deploy/docker-compose.mac.yml`). With the heap capped, 128 open streams peaked at 638 MB resident, about 640 MB under
the limit; run C's 950 MB was a process with no heap cap, whose collector simply ran later. The limit is not raised:
the Mac's limits already sum to 11,008 MB of the 11,264 MB the compose test allows, so there is 256 MB to give and
nothing measured asks for it. A real stream also holds an HTTPS connection to the model provider, which these runs do
not (the model is stubbed in process).

**Before launch, run it on the Mac Mini** (the launch checklist's `load-test` gate is a RECORD): these are one Linux
VM's figures, with the harness on the same machine.
