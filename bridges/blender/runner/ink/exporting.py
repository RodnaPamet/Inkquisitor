# SPDX-License-Identifier: GPL-3.0-or-later AND MIT
"""What the two exports share: which objects a file gets, what they are called in it, and how the file comes to its place.

`staged` is ported from `examples/library/game_export.py` of djeada/blender-mcp-server 0.5.0, commit
28867c7bdf9f48116d62e9b56c3196c7c4e54d24: the exporter writes into a folder of its own, the file is read there, and only then
is it moved to where it was asked for. So nothing half written ever stands under the name of an output. Its licence goes
with it:

    MIT License

    Copyright (c) 2026 Adam Djellouli

    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all
    copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.
"""

import contextlib
import os
import re
import tempfile
from collections.abc import Iterator, Mapping
from typing import Any, Final

import bpy

from . import flesh, scene
from .result import Report
from .stop import Stop

_SHAPE: Final = re.compile(r"(?:UCX|UBX|UCP|USP)_(.+?)(?:_[0-9]+)?", re.IGNORECASE)
CARRIED: Final = ("MESH", "EMPTY")
"""What goes into a file. A camera or a lamp the model brought stays out."""
_SOCKET: Final = re.compile(r"SOCKET_[A-Za-z0-9_]{1,56}")


def chosen(place: scene.Place, params: Mapping[str, Any], report: Report) -> Mapping[str, Any] | None:
    """What the file gets: objects by name, all of them, or one version of the model that `mesh.lods` made. None for a version
    that was not made: the command then writes nothing, and its metrics say why."""
    number: int = params.get("level", 0)
    level = place.levels[number - 1] if number else None
    report.metrics["written"] = level is None or level.why_not is None
    if level is not None and level.why_not is not None:
        report.metrics["reason"] = level.why_not
        report.left_out.append(params["file"])
        return None
    objects = place.chosen(params) if level is None else level.objects
    if scene.triangle_count(objects.values()) == 0:
        raise Stop("OBJECT_NOT_FOUND", "there is no triangle to export")
    if bpy.data.actions:
        report.warn("the model's animation is left out")
    if "names" in params:
        _rename(place, params["names"])
    return objects


def select(objects: Mapping[str, Any]) -> None:
    """An exporter says FINISHED over an empty selection too, so the selection is read back."""
    layer = bpy.context.view_layer
    for o in layer.objects:
        o.select_set(False)
    for o in objects.values():
        o.select_set(True)
    layer.objects.active = next(iter(objects.values()))
    if {o for o in layer.objects if o.select_get()} != set(objects.values()):
        raise Stop("OBJECT_NOT_FOUND", "not every object asked for can be selected")


def materials_of(objects: Mapping[str, Any]) -> list[Any]:
    """Each once, in the order the parts wear them."""
    worn = (m for o in objects.values() if o.type == "MESH" for m in o.data.materials if m is not None)
    return list(dict.fromkeys(worn))


def bends_light(objects: Mapping[str, Any]) -> bool:
    """A picture of normals needs its tangents: an engine that works them out by its own way bends the light."""
    return any(n.type == "NORMAL_MAP" for m in materials_of(objects) if m.node_tree is not None for n in m.node_tree.nodes)


@contextlib.contextmanager
def staged(place: scene.Place, file: str) -> Iterator[str]:
    """A path to write to. What stands there at the end is moved to the output's own place."""
    with tempfile.TemporaryDirectory(dir=place.scratch) as own:
        path = os.path.join(own, os.path.basename(file))
        yield path
        os.replace(path, place.path(file))


def _call(things: Any, wanted: Mapping[Any, str]) -> None:
    """Gives each its name. Blender puts a number behind a name that is taken, so what has it now makes room first."""
    for name in wanted.values():
        holder = things.get(name)
        if holder is not None:
            holder.name = "ink_other"
    for one, name in wanted.items():
        one.name = name
        if one.name != name:
            raise Stop("INTERNAL", "a name that is taken")


def _turns(parts: Mapping[str, Any], levelled: bool) -> dict[str, tuple[int, str]]:
    """Each part's number, and what stands behind it: the level it says it is, where the model brought smaller versions of its
    own. Two levels of one part have one number, or an engine would show them both at once."""
    turns: dict[str, int] = {}
    found: dict[str, tuple[int, str]] = {}
    for one, o in parts.items():
        level = flesh.LEVEL_NAME.search(o.name)
        stem = o.name[: level.start()] if level else o.name
        tail = f"_LOD{int(level.group(1))}" if level and not levelled else ""
        if stem not in turns or (turns[stem], tail) in found.values():
            turns[stem] = max(turns.values(), default=0) + 1
        found[one] = (turns[stem], tail)
    return found


def _rename(place: scene.Place, names: Mapping[str, str]) -> None:
    """The parts, their meshes, their materials and pictures get names made from the job's, never from the file's own.

    `SM_Crate`, and `SM_Crate_02` for the second part; `_LOD0` and on behind it once a smaller version was made, or where the
    model brought its own; a shape to bump into is `UCX_`, the exact name of the part it is for, and a number. What else it
    holds, a point that marks a place or a line, is `SM_Crate_EXTRA_01`. A `SOCKET_` keeps its name: an engine goes by it. The
    same names come of it however often it is asked, so every file of a job has them. What a shape or a line wears is named
    after what the parts wear, and counted on from there.
    """
    parts = flesh.shown(scene.meshes(place.objects))
    versions = [parts, *(level.objects for level in place.levels if level.why_not is None)]
    turns = [0, *(n for n, level in enumerate(place.levels, 1) if level.why_not is None)]
    before = {o.name: one for one, o in parts.items()}
    places = _turns(parts, len(versions) > 1)

    def called(one: str, version: int) -> str:
        number, own = places[one]
        name = names["mesh"] + (f"_{number:02d}" if number > 1 else "")
        level = f"_LOD{version}" if len(versions) > 1 else own
        # A key may end as a level does (`wall_lod1`): without a level of its own behind it, the part would be read as that
        # level by whatever reads the file, and by this very function the next time a file of the job is written.
        return name + (level or ("_LOD0" if flesh.LEVEL_NAME.search(name) else ""))

    wanted = {o: called(one, version) for version, objects in zip(turns, versions, strict=True) for one, o in objects.items()}
    shapes: dict[str, int] = {}
    extra = 0
    sockets = []
    for o in place.objects.values():
        if o in wanted or o.type not in CARRIED:
            continue
        if _SOCKET.fullmatch(o.name):
            sockets.append(o)
        elif o.type == "MESH" and flesh.is_collision(o):
            if not parts:  # a shape for nothing: it keeps saying what it is
                continue
            found = _SHAPE.fullmatch(o.name)
            one = before.get(found.group(1) if found else "", next(iter(parts)))
            wanted[o] = f"UCX_{called(one, 0)}_{shapes.setdefault(one, 0):02d}"
            shapes[one] += 1
        else:
            extra += 1
            wanted[o] = f"{names['mesh']}_EXTRA_{extra:02d}"
    _call(bpy.data.objects, wanted)
    # A mesh goes by its object's name. One of a `SOCKET_` too: its object keeps the name, and its mesh takes it.
    _call(bpy.data.meshes, {o.data: name for o, name in [*wanted.items(), *((o, o.name) for o in sockets)] if o.type == "MESH"})

    # Those of the parts first, so that they have the same numbers whatever else the file holds; then those of anything else
    # that goes into a file: a shape to bump into or a line may wear one too, and it would keep the name the file gave it.
    materials = list(dict.fromkeys([*materials_of(parts), *materials_of({o.name: o for o in [*wanted, *sockets]})]))
    _call(bpy.data.materials, {m: names["material"] + (f"_{i:02d}" if i > 1 else "") for i, m in enumerate(materials, 1)})
    pictures = dict.fromkeys(n.image for m in materials if m.node_tree is not None for n in m.node_tree.nodes if n.type == "TEX_IMAGE" and n.image is not None)
    _call(bpy.data.images, {image: f"{names['texture']}_{i:02d}" for i, image in enumerate(pictures, 1)})
