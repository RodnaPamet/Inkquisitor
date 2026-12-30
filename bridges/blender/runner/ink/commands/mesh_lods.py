# SPDX-License-Identifier: GPL-3.0-or-later AND MIT
"""`mesh.lods`: smaller versions of the whole model, each for a greater distance.

Ported from `examples/library/generate_lods.py` of djeada/blender-mcp-server 0.5.0, commit
28867c7bdf9f48116d62e9b56c3196c7c4e54d24: the loop that thins a copy out with a collapse modifier, takes the evaluated mesh
and names it `_LOD1` and on. Its measure of what was lost is left out: it goes one way only, so a level that lost a limb
passes it. Inkquisitor measures the written files itself, both ways. What is new is when a level is NOT made: a model that
would go under 64 triangles, or that did not get smaller by enough, has none, and the command says which. Its licence goes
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

from collections.abc import Mapping
from typing import Any, Final

import bpy

from .. import flesh, scene
from ..result import Report
from ..stop import Stop

TRIANGLES_MIN: Final = 64
"""No level is smaller than this, and no part of one is thinned out below it."""
_AIM: Final = TRIANGLES_MIN + 1
"""What a part is thinned out to at the most: one step takes up to two triangles, and stops at or under what was asked for."""
SHARE_MAX: Final = 0.6
"""A level has at most this part of the triangles of the one before it, or it is not worth a file."""


def _thinned(o: Any, name: str, ratio: float) -> Any:
    """A new object with fewer triangles than `o`, where it stands."""
    mesh = o.data.copy()
    flesh.write_down_normals(mesh)
    holder = bpy.data.objects.new("ink_holder", mesh)
    bpy.context.scene.collection.objects.link(holder)
    try:
        thin = holder.modifiers.new("ink_thin", "DECIMATE")
        thin.decimate_type = "COLLAPSE"
        thin.ratio = ratio
        thin.use_collapse_triangulate = True
        bpy.context.view_layer.update()
        graph = bpy.context.evaluated_depsgraph_get()
        made = bpy.data.meshes.new_from_object(holder.evaluated_get(graph), depsgraph=graph)
    finally:
        flesh.drop(holder)
    flesh.set_normals_again(made)
    made.name = name
    level = bpy.data.objects.new(name, made)
    bpy.context.scene.collection.objects.link(level)
    level.matrix_world = o.matrix_world.copy()
    return level


def _made(parts: Mapping[str, Any], level: int, ratio: float) -> dict[str, Any]:
    out = {}
    for one, o in parts.items():
        own = scene.triangle_count([o])
        out[one] = _thinned(o, f"{o.name[:56]}_LOD{level}", 1.0 if own <= _AIM else max(ratio, _AIM / own))
    return out


def run(place: scene.Place, params: Mapping[str, Any], report: Report) -> None:
    parts = flesh.shown(flesh.still_meshes(place))
    whole = before = scene.triangle_count(parts.values())
    ratios: list[float] = params["ratios"]
    if sum(whole * r for r in [1.0, *ratios]) > place.triangles_max:
        raise Stop("BUDGET_EXCEEDED", "the model and its smaller versions hold more triangles than the job may")
    why: str | None = "HAS_LEVELS" if any(int(m.group(1)) for o in parts.values() if (m := flesh.LEVEL_NAME.search(o.name))) else None
    for level, ratio in enumerate(ratios, 1):
        objects: dict[str, Any] = {}
        triangles = None
        if why is None and before * SHARE_MAX < _AIM:
            why = "TOO_SMALL"
        if why is None:
            objects = _made(parts, level, ratio)
            triangles = scene.triangle_count(objects.values())
            # the modifier may stop early, so what it was asked for says nothing
            why = "TOO_SMALL" if triangles < TRIANGLES_MIN else "DID_NOT_REDUCE" if triangles > before * SHARE_MAX else None
            if why is not None:
                for o in objects.values():
                    flesh.drop(o)
                objects = {}
        # a level that is not there leaves none for the next one to be measured against
        place.levels.append(scene.Level(objects, why))
        before = triangles if why is None and triangles is not None else before
        report.metrics.setdefault("levels", []).append({"level": level, "ratio": ratio, "triangles": triangles, "made": why is None, "reason": why})
    report.metrics["triangles"] = whole
    bpy.context.view_layer.update()
