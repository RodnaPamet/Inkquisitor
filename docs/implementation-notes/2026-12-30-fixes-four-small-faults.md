# Four small faults found on 2026-12-30

One pull request, four faults, each with a test that fails without its fix. Nothing else was changed.

## 1. A WebP picture lost its name on the way out (`bridges/blender`)

`export.gltf` writes a WebP picture as a PNG, since engines read PNG and JPEG alone. It did so by giving the picture a
path that ends in `.png`, and every such picture got the same path, `//picture.png`. Blender's exporter names an image
by its path when it has one, so in the exported GLB the picture was called `picture`, whatever the job's `names` said,
and two of them shared the name.

The path is now made of the picture's own name, read as the exporter reads a name (what stands before its last dot).
That name is the job's by then (`T_<Key>_<nn>`: `_rename` runs first), or the model's own where the job gave none. A
path separator in a name becomes `_`, since the exporter would take only what follows it. No two such pictures get one
path, nor the name of a picture that keeps its own: the second is `<name>-2`, without regard to case.

`tests/blender/test_engine_files.py` holds it, with two WebP pictures of Blender's own making on one material: by the
job's rule, by their own names, with a separator in a name, and with two names that differ only after the dot. It was
seen failing first (`['picture', 'picture']`) in the program under bubblewrap and in the `bpy` wheel.

This edits the runner's folder, so it moves the hash an engine record holds of it. No record is on this branch
(`docs/engine-records/` holds its README alone), so the guard's `STALE` list has nothing to name.

## 2. A game's conditions were read through a join (`game-snapshot.ts`)

The fault as it was reported names `readGameSnapshot` and `listOfKeys`. The code says otherwise, and the code is the
truth: `listOfKeys` was called by `readSpecProblems`, in the same module (what a spec's request asks before it writes a
row). `readGameSnapshot` asked by ids already, but two hundred at a time. Both were measured on a game the planner had
no statistics for, and both were at fault:

- `readSpecProblems`: Prisma wrote the filter on the entry as a join. Over 1,300 entries and 1,700 links the plan read
  605,500 entry tuples and 1,118,459 link tuples to find 600 and 1,494 fields: a pass over the entries for every field.
- `readGameSnapshot`: with the workspace estimated at one row, each batch of two hundred ids was answered by an index
  scan on the workspace alone, the ids a filter: every field the workspace holds, once a batch. Ten passes over the
  links' fields here, and a hundred at the bundle's bound of 20,000 links.

Both now read the entries and the links first and ask for their fields ONCE, by all those ids, as 12.7's
`readStructureGame` does (`valuesOfKeys`; the snapshot keeps `listForElements` and `listForRelations`, with every id
in one statement, and the version numbers likewise). At the worst that is one pass a table. The bounds a recorded game
already has (2,000 entries, 20,000 links) keep the list of ids within what one statement takes.

What did not change: the ONE MOMENT rule (the callers' one `RepeatableRead` transaction; the test counts it), and the
bytes. The snapshot fills the same maps and sorts as before; `tests/integration/game-spec-export.test.ts` and the worked
example pass untouched.

What changed in `readSpecProblems`, said plainly:

- Its bound was on the condition FIELDS it found (more than 2,000 on entries, or 20,000 on links, was
  `EXPORT_TOO_LARGE`). It is now on the entries of the kinds that hold a condition, and on the links of the types that
  do. A game past either is one the exporter refuses as too large anyway (`readGameSnapshot` has the same two bounds
  over all entries and links), so the request now says so where the build would have.
- The problems are listed in id order, then by key, compared in code; before, the database ordered them. For the ids
  the product makes that is the same order.
- It is several statements and no longer one a table, and a request is not a `RepeatableRead` transaction. An end of a
  link that went between two of them took its link with it, so that link's condition is left out; the exporter asks
  again over the recorded game, as it always did.

The two `listOfKeys` methods of `bible.repository.ts` had no other caller and are gone: the join is the fault.

`tests/integration/game-snapshot-plan.test.ts` proves the plan as `search-plan.test.ts` does for word search: the game
is written and read in one transaction after an ANALYZE taken while its workspace held nothing, the test first shows
the planner's estimate is stale, and then each table's tuples read (from the transaction's own statistics) are held to
a small multiple of the rows read for. A second case counts statements: the fields are asked for with no join, one
statement a table, and a game of three entries sends as many statements as one of 1,300.

## 3. The second PDF raced the first (`bible-export-bounds.test.ts`)

The case started a first PDF, waited until the bible build was held, and expected a second to be refused 429. The
second download reads the database before it asks for the build, and on a loaded machine the first finished laying
out in that time: the build was free, and the second was built.

The first build is now held open by what the test already owned: `createPdfDocument` is a mock in that file, and for
this one document its `end` waits for a promise of the test's. So every page of the first is laid out and held, its
build with it, until the second has been refused. Nothing is weaker: the case still asks for the 429 with its bound and
`Retry-After`, that the first completes, and now also that the refused download opened no document, took nothing from
the gate, and that the next download after the first is built. It was run with the second download's first read slowed
by three seconds, and holds.

## 4. Fifty ticks were not enough (`account-emails.test.ts`)

"Pages through every member" let the dispatcher run fifty ticks of 200 workspaces to come round to its workspace, so
it failed on a database of more than about 5,000 workspaces (it needs the workspace twice). The dispatcher's cursor is
"the last workspace reached", so the test now puts it at the workspace whose id comes just before its own, before each
tick: the tick's first workspace is the test's, whatever the database holds. Two ticks are asked for and each is held
exactly: the rest of the members with nothing cut, then the first page again, cut and counted once. No table is
emptied. It was run with 12,000 more workspaces in the database, where the old case fails and this one passes.

Left as it is, and worth the same change: the next case in that file ("the dispatcher queues ids only…") also allows
fifty ticks, and so fails past about 10,000 workspaces.
