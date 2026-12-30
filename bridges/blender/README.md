# Inkquisitor's Blender runner

A small program that runs inside [Blender](https://www.blender.org) 5.2, with no window. It takes a folder with a job in
it and leaves a result there. It imports a 3D model, describes it, checks it, draws a picture of it, makes it ready for an
engine and writes it out as a GLB file, or as an FBX for Unity or Unreal. And it builds a grey level from a list of places.

It runs only the commands below. It takes no code, reads and writes nothing outside the job's folder, and uses no
network. Inkquisitor starts it on the author's own computer, in the Blender installed there.

## Licence

GPL-3.0-or-later, in `LICENSE`: a program that imports Blender's `bpy` module has to be. This folder is a program of its
own. The rest of the repository is under another licence, and neither side imports the other. They exchange files.
`runner/ink/measure.py`, `runner/ink/exporting.py` and, in `runner/ink/commands`, `uv_auto.py`, `mesh_lods.py` and
`mesh_collision.py` hold work under the MIT licence, whose notice is in each of them.

## Starting it

```text
blender --background --factory-startup --disable-autoexec --offline-mode --python-use-system-env \
        --python-exit-code 3 --python runner/runner.py -- --job <folder>
```

The order matters: Blender reads its arguments one by one, and `--python-exit-code` after `--python` comes too late, so
that a Python error ends with 0. `--python-use-system-env` lets in the caller's Python settings. Empty the environment
first, and give only `PATH`, a private `HOME` and `TMPDIR`, `LANG=C.UTF-8`, `TZ=UTC` and `PYTHONHASHSEED=0`.

| Exit | Meaning |
|---|---|
| 0 | Done |
| 2 | Not started: the arguments are wrong |
| 3 | A Python error outside the job, from Blender itself |
| 4 | Refused: nothing of the job was run |
| 5 | A command failed |

An exit code alone proves nothing. Trust `result.json`, which is written last, when its `jobId` is yours and the hash of
every output is right.

## A job

A new folder for each try. One that already holds a `result.json` or an `out/` is refused.

```text
<folder>/job.json       what to do
<folder>/in/a.glb       its input files, each one listed in job.json
<folder>/out/…          what the job writes
<folder>/result.json    what became of it
```

```json
{
  "schema": "blender-job/4",
  "jobId": "job-1",
  "budget": { "seconds": 120, "inputBytes": 100000000, "triangles": 1000000 },
  "inputs": [{ "file": "in/a.glb", "sha256": "…", "bytes": 1234 }],
  "commands": [
    { "id": "load", "name": "asset.import", "version": 2, "params": { "file": "in/a.glb" } },
    { "id": "sheet", "name": "render.sheet", "version": 1, "params": { "file": "out/sheet.png" } }
  ]
}
```

| Command | What it does | Parameters |
|---|---|---|
| `asset.import` (version 2) | Brings in a GLB, or an FBX this program wrote. Its metrics say which name each object's id stands for, and of an FBX its `contentSha256`: the hash of what is in it, without the times. | `file` |
| `scene.describe` (version 2) | Every object: its place, size, triangles, parent and `ink_id`. With a `file` it opens that `.blend` first. | `file` |
| `asset.validate` | Loose points, leftover rotation and scale, a mirror, the pivot, floating parts. | `limits`, `objects` |
| `render.sheet` | Five views in one PNG. | `file`, `objects`, `cellPixels`, `samples` |
| `transform.normalise` | Every part with no turn and a scale of one, under nothing, where it stood. | `pivot` |
| `mesh.clean` | Welds what stands together, and takes out what has no area. | `mergeMetres`, `normals` |
| `uv.auto` | Lays the parts out flat for one picture. | `angleDegrees`, `margin`, `where` |
| `material.assign_maps` | One material from up to three PNG pictures. | `baseColour`, `normal`, `packed` |
| `mesh.lods` | Up to four smaller versions of the model. | `ratios` |
| `mesh.collision` | One closed, convex shape round the whole model, to bump into. | `shape` |
| `export.gltf` (version 3) | One GLB, of the model or of one of its smaller versions. | `file`, `objects` or `level`, `names` |
| `export.fbx` | The same as an FBX. | `file`, `preset`, `objects` or `level`, `names` |
| `blockout.build` (version 2) | A grey level: a `.blend`, a GLB and a contact sheet. | `layoutSha256`, `places`, `release`, `earlier`, `blend`, `glb`, `sheet`, `cellPixels`, `samples` |

`blockout.build` has no version 1: its number, and `scene.describe`'s, are what they are in Inkquisitor's own catalogue. A
command that opens a `.blend` has to be the first of its job.

A model is refused before Blender opens it when it names a file outside itself (in an extension too), says it holds more
than the job may, or is packed with Draco: how large such a mesh is stands only inside the packing.
`EXT_meshopt_compression` is taken. What it says is added up as often as it is used, and once where nothing uses it. A
node that hangs from two places or from itself is refused, and so are a scene that names one twice, a list that changes
more than it holds, and a picture that is none.
Pictures may be 16,384 pixels a side, and one gigabyte unpacked, all together. Of a model
with several scenes only the one it opens on comes in, and a warning counts the objects left out.

### Making a model ready

The six commands work on everything the job brought in, in the order the job gives. A model with bones, moving shapes
or parts that an animation moves is refused with `RIGGED_MODEL`. Parts named `UCX_`, `UBX_`, `UCP_` or `USP_` are shapes for collision: they are moved and
welded with the rest, and get no UVs, no material and no smaller version.

- `transform.normalise`: `BASE_CENTRE` puts the middle of the model's base at the scene's origin, and `KEEP` leaves each
  part's own origin where it is. A mirrored part keeps its faces outward. Groups that only held parts go.
- `mesh.clean`: `mergeMetres` is at most 0.01. The corners keep their normals and UVs. `OUTWARD` makes every face look out
  of its piece, and `KEEP` leaves them as they are. A closed piece inside another closed one stands to it as it did: a
  room in a house goes on looking into the room, and when the house is turned round, so is the room. Which is a room and
  which is a thing standing in it cannot be told, so neither is guessed. A normal is turned only where its face was. A face
  that lies on another and looks the other way is the second side of a leaf, and stays. A triangle of no area is taken up
  by its neighbours, so that no hole is left.
- `uv.auto`: `MISSING` leaves a part that has UVs as it is, and `ALL` lays out every one. Blender may warn, do nothing and
  say it is finished, so the job fails when a part has no UVs afterwards.
- `material.assign_maps`: `packed` is glTF's own picture, with occlusion in red, roughness in green and metal in blue.
- `mesh.lods`: each share of `ratios` is of the whole model's triangles, and smaller than the one before. A level is not
  made when it could end under 64 triangles (`TOO_SMALL`: 60 % of the one before it is under 65) or over 60 % of the level before it (`DID_NOT_REDUCE`), or when
  the model names levels of its own (`HAS_LEVELS`). No level comes after one that was not made.

- `mesh.collision`: `BOX` is the box round the model. `CONVEX` is its hull with at most 124 triangles, which is 64 points,
  grown until every point of the model is inside it. A flat model, one as thin as a mast, and one no closed and convex hull
  came of, gets a box in place of it, at least a thousandth of its length thick, and the metrics name the shape that was made. The shapes the model brought are taken away. There is one shape,
  round all the parts together.

An export with a `level` writes that version, and 0 is the model itself, with its collision shape. For a level that was
not made it writes no file and says `"written": false` with the reason. That is the one output a job that succeeded may
leave out.

`names` has a `mesh`, a `material` and a `texture`, and they take the place of the names the model came with. With
`SM_Crate`, `M_Crate` and `T_Crate` the first part is `SM_Crate`, the second `SM_Crate_02`, and once there are smaller
versions each name ends in `_LOD0`, `_LOD1` and on. Smaller versions the model brought keep their level and share the number
of their part. A `mesh` that itself ends as a level does (`SM_Wall_Lod1`) gets `_LOD0` behind it where there are no smaller
versions, so that nothing reads the part as one. The shape is `UCX_`, the exact name of the part it is for, and `_00`. What
else there is, a point or a line, is `SM_Crate_EXTRA_01`; a point named `SOCKET_` keeps its name, since an engine goes by it.
The materials and pictures of the parts come first, and whatever a shape or a line wears is numbered after them. A WebP
picture is written as a PNG, and is called as any other picture is: `T_Crate_01` with `names`, its own name without. No file
holds a camera or a lamp.

How far a level is from the model, how much of its UVs lies on itself and whether it is closed is not measured here.
Inkquisitor measures the written files.

### An FBX

An FBX is written of a still model alone. `UNITY` is Blender's own axes with the scale put into the unit, and the numbers in
the file are metres. `UNREAL` is forward Y, up Z, with no scale, and the numbers are centimetres. In both the turn is baked
into the points, so no part is turned or stretched.

**Nobody has seen either file in its engine yet.** They follow what others found, and which way the model stands there is not
confirmed. Bringing the file back into Blender cannot tell: its importer undoes what its exporter did.

An FBX holds the mesh, its normals, its UVs and the names of its materials. It holds no picture, since it would name a file
by a path. It says when it was made, so two of the same model differ. `contentSha256` in the metrics leaves the time out, and
is the same for both.

As an input, only an FBX of this kind is taken: `runner/ink/fbx.py` reads the file first, and one with a skeleton, a movement,
a picture or anything else this program never writes is refused with `INPUT_MISMATCH`.

### A grey level

Each place is one object: a `BOX`, `RAMP`, `CYLINDER`, `STAIRS` or `MARKER_MODEL` with a size, or a marker without one,
which becomes an empty. A shape's origin is the middle of its base, its size is its true size, and its scale is 1. Every
object is in the collection `INK_Greybox` and carries `ink_id`, `ink_kind` and `ink_layout_sha256`, in the GLB too. The
greys are floor, wall, thing and marker. The sheet shows the level from above without its walls, then what is seen from
the first eight `VIEWPOINT`s.

With `earlier`, the level is changed in that file. A place that says `keep` stays exactly as it is there. Every other one
is brought to where the job says. A thing of ours that no place names is taken out, or, when its id is in `release`,
loses its id and stays. An object without an `ink_id` is the author's: it is never changed, and it is not in the GLB.
Where somebody copied an object of ours, id and all, the one with the shortest name stays ours and the copies become the
author's.

### A `.blend` as an input

Blender 5.2 opens other files while it opens a `.blend`: a linked library, a font, a volume, the cache of a simulation
or of a moving mesh, a picture or a sound that shapes a mesh, each at whatever path the file names. So
the runner reads the file first (`runner/ink/blend.py`), and one that would open another is refused with
`OPENS_OTHER_FILES`. Scripts, handlers and drivers with code in them are let in and never run: auto-run is off, and the
windows the file was saved with are not loaded. `tests/program` springs each of those traps and shows that it stays
shut. A picture or a sound outside the file is opened when it is drawn or played, which nothing here does.

A job needs at most four gigabytes of memory, and the program that starts Blender should end it past that. What a model
says of itself is priced by what Blender 5.2 was seen to use for it (`runner/ink/glb.py`, `runner/ink/pictures.py`): its
triangles, points, shapes, movements and pictures together. A million triangles with eight lists of points and a set of
three 4096-pixel pictures fit. A million triangles beside a 16,384-pixel picture do not, and neither do five million.

`objects` takes ids from an import. Without it a command works on everything the job brought in. The whole of a job and
of a result, with every bound and every error code, is `runner/ink/blender-job-4.schema.json`. `seconds` is for the
program that starts Blender: the runner cannot stop itself inside an import, so the caller ends it.

Lengths are metres and angles are degrees. Axes are Blender's: Z is up, and the front of a model looks along -Y. `RIGHT`
in a sheet is the view from +X, the right hand of somebody who stands before the model and looks at its front. In the
`FACES` view a face that looks outward is blue and one that looks inward is red.

## In Inkquisitor

Inkquisitor's own side starts this program, checks each job before it and each result after it with code of its own, and
copies an output into the author's project itself. On Linux it runs shut in: its job folder is the only place it can
write. Windows and macOS have no such box, so there Inkquisitor limits its time and memory and says "limited
protection".

With every change to the repository, the required `Security` check reads every package lock under `bridges/` and fails on
a known vulnerability. The packages inside Blender's own Python come with Blender. They are in no lock of ours, and are
not read.

## Changing it

The Python is Blender's own, 3.13. Two sets of checks, from this folder:

```bash
pip install --require-hashes -r ../checks.lock      # no Blender
ruff check . && ruff format --check . && mypy && pytest

pip install --require-hashes -r requirements.lock   # Blender as a Python module
bash ../../scripts/fetch-bpy.sh ../../.tools/bpy && pip install --no-deps --no-index ../../.tools/bpy/bpy-*.whl
pytest tests/unit tests/blender
```

The tests in `tests/program` need the program itself and [bubblewrap](https://github.com/containers/bubblewrap), on
Linux. `INK_BLENDER` and `INK_BWRAP` name them, and `tests/blender` then runs in them too:

```bash
bash ../../scripts/fetch-blender.sh ../../.tools/blender
INK_BLENDER=../../.tools/blender/blender INK_BWRAP=$(which bwrap) pytest tests/blender tests/program
```

If Blender ends before its first line on a Linux without a desktop, `check-libs.sh` names the libraries it misses.

A new command is a module in `runner/ink/commands`, a definition in the schema, and a row above. Three rules hold for
each: call an operator through `ops.call`, look at what came of it, and give back ids, names and figures, never a path.
