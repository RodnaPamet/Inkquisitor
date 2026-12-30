# SPDX-License-Identifier: GPL-3.0-or-later AND MIT
"""`uv.auto`: lays the parts out flat for a picture, all of them in one square with a margin between the pieces.

Ported from `examples/library/uv_unwrap.py` and `uv_inspect.py` of djeada/blender-mcp-server 0.5.0, commit
28867c7bdf9f48116d62e9b56c3196c7c4e54d24: the way in and out of Edit Mode around `smart_project`, the count of islands, and
the look for a layer that is not there or has no area. What is new: the parts are laid out together, since they share one
picture; and the unwrap is believed only when every part has a layer with area in it afterwards, because the operator warns
and says FINISHED over a part it could do nothing with. Its licence goes with it:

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

import math
from collections.abc import Iterable, Mapping
from typing import Any, Final

import bmesh
import bpy
import numpy as np

from .. import flesh, ops, scene
from ..result import Report
from ..stop import Stop

ISLANDS_COUNTED_MAX: Final = 200_000
"""Faces. Above it the islands are not counted: it is a figure to read, and no rule."""
_SAME: Final = 1e-6


def _area(mesh: Any) -> float:
    """Of its first layer, in parts of the square; nothing where there is no layer or no number."""
    if not mesh.uv_layers:
        return 0.0
    mesh.calc_loop_triangles()
    flat = np.empty(len(mesh.loops) * 2, dtype=np.float32)
    mesh.uv_layers[0].uv.foreach_get("vector", flat)
    corners = np.empty(len(mesh.loop_triangles) * 3, dtype=np.int32)
    mesh.loop_triangles.foreach_get("loops", corners)
    a, b, c = (flat.reshape(-1, 2).astype(np.float64)[corners[i::3]] for i in range(3))
    total = float(np.sum(np.abs((b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (b[:, 1] - a[:, 1])))) / 2
    return total if math.isfinite(total) else 0.0


def _islands(mesh: Any) -> int:
    b = bmesh.new()
    try:
        b.from_mesh(mesh)
        layer = b.loops.layers.uv[0]
        parent = list(range(len(b.faces)))

        def find(i: int) -> int:
            while parent[i] != i:
                parent[i] = parent[parent[i]]
                i = parent[i]
            return i

        for edge in b.edges:
            if len(edge.link_loops) != 2:
                continue
            ends = [{end.vert.index: end[layer].uv for end in (loop, loop.link_loop_next)} for loop in edge.link_loops]
            if all((ends[0][k] - ends[1][k]).length < _SAME for k in ends[0]):
                parent[find(edge.link_loops[0].face.index)] = find(edge.link_loops[1].face.index)
        return len({find(face.index) for face in b.faces})
    finally:
        b.free()


def _unwrap(objects: Iterable[Any], angle: float, margin: float, report: Report) -> None:
    layer = bpy.context.view_layer
    for o in layer.objects:
        o.select_set(False)
    for o in objects:
        if not o.data.uv_layers:
            o.data.uv_layers.new(name="UVMap")
        o.data.uv_layers.active = o.data.uv_layers[0]
        o.select_set(True)
        layer.objects.active = o
    ops.call("object.mode_set", bpy.ops.object.mode_set, report, mode="EDIT")
    try:
        ops.call("mesh.select_mode", bpy.ops.mesh.select_mode, report, type="FACE")
        ops.call("mesh.select_all", bpy.ops.mesh.select_all, report, action="SELECT")
        ops.call("uv.smart_project", bpy.ops.uv.smart_project, report, angle_limit=math.radians(angle), island_margin=margin)
    finally:
        ops.call("object.mode_set", bpy.ops.object.mode_set, report, mode="OBJECT")


def run(place: scene.Place, params: Mapping[str, Any], report: Report) -> None:
    parts = flesh.shown(flesh.still_meshes(place))
    work = [o for o in parts.values() if params["where"] == "ALL" or _area(o.data) == 0]
    if work:
        _unwrap(work, params["angleDegrees"], params["margin"], report)
    without = sum(1 for o in work if _area(o.data) == 0)
    if without:
        raise Stop("OUTPUT_MISSING", f"{without} parts have no UVs after the unwrap")
    counted = sum(len(o.data.polygons) for o in work) <= ISLANDS_COUNTED_MAX
    report.metrics.update(parts=len(work), kept=len(parts) - len(work), islands=sum(_islands(o.data) for o in work) if counted else None)
