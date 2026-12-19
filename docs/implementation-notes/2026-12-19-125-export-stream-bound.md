# 2026-12-19 — Exports get their own bound inside the stream capacity (#125)

## Design

The stream cap of 128 a process (7.H-b) was measured with interview rounds only. The workspace export took slots from
the same capacity and had never been measured. It has now been measured on a loopback production build
(`docs/operations/load-test.md`, "Exports").

An export costs about the memory of a round: about 2.5 MB at 150,000 words, so 128 at once peaked at 962 MB. A round
spends its slot waiting on the model. An export reads the database page after page without pausing, so 128 exports
hold the process's 10 connections and every other request waits behind them: a read beside them waited 7.5 s at
p95. With 8 exports, it waited about 0.3 s.

The owner decided on 8 exports a process. `acquireStreamSlot(workspaceId, kind)` takes a `StreamKind`. An `'export'`
counts against `MAX_EXPORT_STREAMS_GLOBAL` (8) as well as the process bound and its workspace's bound. The bounds are
asked process first, then exports, then workspace. The ninth concurrent export is refused with the bound
`EXPORTS_AT_CAPACITY`, through the same 429 `STREAM_CAPACITY` and `Retry-After` as before. That happens before
anything is read or audited, and the export dialog already words it.

## Files

| File | Role |
| --- | --- |
| `src/lib/http/stream-capacity.ts` | `MAX_EXPORT_STREAMS_GLOBAL`, `StreamKind`, the export counter; the snapshot reports it |
| `src/app-layer/usecases/workspace-export.ts` | asks for an `'export'` slot |
| `tests/unit/platform/stream-capacity.test.ts` | the bound, across workspaces, beside other streams, released once |
| `tests/integration/workspace-export.test.ts` | the usecase is refused past the bound and frees its slot when the archive ends |
| `docs/operations/load-test.md` | the measurements and the decision |

## Decisions

- **A sub-bound, not a smaller global cap.** Rounds and research runs keep all 128 slots. Exports were the only
  kind whose cost is the database rather than the model.
- **Eight.** At eight, a read beside the exports stayed under 0.3 s at p95. At the expected launch concurrency of about
  ten authors, an export almost never waits.
- **The same refusal.** The client already words `STREAM_CAPACITY`, so a new code would only need new wording. The
  `bound` names the reason for operators.
- **In-process, like the others.** The bound protects this process's connection pool, so a second web process admits
  its own eight.
