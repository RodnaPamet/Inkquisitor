# Tests hand the tool host its engine records (2026-12-30)

## The fault

The first real engine record (Blender 5.2.6 on Linux, pull request #248) made two integration tests fail, and nothing
else: `tests/integration/level-builds.test.ts` ("it says why it was not built…") and
`tests/integration/blender-host.test.ts` ("a change waits for an engine record of this very version…"). Both expected
`ENGINE_NOT_CHECKED` and got `WAITING_APPROVAL`.

Both replaced `engineChecked` with `recorded || real.engineChecked(…)`. "A record is there" was the test's own word,
but "no record" was whatever `docs/engine-records` held on the day: the real function read the repository's folder.
While the folder was empty that was the same thing. With a current record of the very Blender the two tests make up
(5.2.6, Linux), the product did what it is for and opened the write, and the tests' "nobody has checked this" was no
longer true of what the code under test saw.

## The change

The product is unchanged in what it decides: `recordStateFor` still reads `docs/engine-records` in service, and a
landed current record still opens writes. One seam was missing. `proposeToolCall` already took the records to ask
(`records`, "Tests: the engine records to ask") and `getTools` did too, but the tool host built its plan without
them, so a test that drives the host's own jobs had no way to hand any over. `ToolHostDeps` now has an optional
`records`, which `run.ts` passes to `proposeToolCall`; `scripts/tool-host.ts` sets none, so in service the default
stands.

The tests:

- `tests/helpers/engine-records.ts` gains `NO_RECORDS` and `seenToWork(tool, version, commands, over?)`: a record of
  those commands on this computer, true to `factsOf`'s made-up hashes. The real `recordStateFor` and `engineChecked`
  judge them; nothing is mocked.
- `tests/helpers/tool-host.ts`: `hostDeps` hands `NO_RECORDS` unless the test says otherwise, so no host test reads the
  repository's folder by default.
- `blender-host.test.ts`: the mock is gone. The case states six ways of "not this one" (no record; the version before;
  another command; another tool; an older add-on; a record that says FAIL), each refused `ENGINE_NOT_CHECKED` with no
  question asked and nothing written, and then a record of this version, with which the change is asked, copied,
  written and proved as before.
- `level-builds.test.ts`: the mock is gone. Every case runs on a stated record of Blender 5.2.6 building a level; the
  "nobody has checked" case states three (none, the version before, this version for another command).
- `tool-runs.test.ts`: its `ENGINE_NOT_CHECKED` case passed already, on a version no record will ever name ("0.0.1");
  it now says `NO_RECORDS`, and a record of another version too.
- `tools-found.test.ts`: the Tools page's "seen to work" count was asserted as 0 from the real folder; it is now counted
  from stated records (none, another version, another tool, this version: 0, 0, 0, 2).

`tests/guards/engine-records-current.test.ts` still reads the real folder, and is the only test that does.

## Decisions and trade-offs

- A seam in `ToolHostDeps` rather than a better mock: the host's deps are how every other test fact reaches it (the
  computer, the runner, the copies, the clock), and a mocked `engineChecked` skips the code that reads a record.
- `hostDeps` defaults to no records rather than to the folder. A host test that wants a change carried out by a real
  adapter must now say which record allows it; the fake tool is unaffected (it counts as checked on a test server).
- The record file itself is not part of this change: it lands by #248.
- What reads the real folder in a running server is not handed records by any test: the local edition's browser tests
  start `scripts/tool-host.ts` and the web server as they are. They use the fake tool, or a made-up "Blender 9.8.7"
  no record names, and assert nothing about a real version's record; they were read, not run, for this change.
