# SPDX-License-Identifier: GPL-3.0-or-later
"""`transform.normalise`: every part ends with no turn and a scale of one, with nothing above it, where it stood before.

The points take the part's turn and scale, and a part that was mirrored has its faces turned round, so that they look
outward again. KEEP leaves each part's own origin where it is. BASE_CENTRE moves the whole model so that the middle of its
base is at the scene's origin, and puts every part's origin there.
"""

from collections.abc import Mapping
from typing import Any

import bpy
import numpy as np
from mathutils import Matrix

from .. import flesh, scene
from ..result import Report
from ..stop import Stop


def _above(o: Any) -> set[Any]:
    found = set()
    while o.parent is not None:
        o = o.parent
        found.add(o)
    return found


def run(place: scene.Place, params: Mapping[str, Any], report: Report) -> None:
    parts = flesh.still_meshes(place)
    bpy.context.view_layer.update()
    stands = {o: o.matrix_world.copy() for o in place.objects.values()}
    moved = Matrix.Identity(4)
    if params["pivot"] == "BASE_CENTRE":
        box = scene.bounds(flesh.shown(parts).values() or parts.values())
        if box is None:
            raise Stop("OBJECT_NOT_FOUND", "there is no point to find the middle of")
        (low, high) = box
        moved = Matrix.Translation((-(low[0] + high[0]) / 2, -(low[1] + high[1]) / 2, -low[2]))

    holders = set().union(*(_above(o) for o in parts.values())) - set(parts.values())
    mirrored = 0
    for o in place.objects.values():
        o.parent = None
    for o in parts.values():
        full = moved @ stands[o]
        origin = Matrix.Identity(4) if params["pivot"] == "BASE_CENTRE" else Matrix.Translation(stands[o].translation)
        own = origin.inverted() @ full
        turn = np.array(own, dtype=np.float64)[:3, :3]
        across: scene.Floats = np.linalg.pinv(turn).T.astype(np.float64)  # what a normal turns by, where a side of no length turns nothing
        flesh.write_down_normals(o.data, across)
        o.data.transform(own)
        if np.linalg.det(turn) < 0:
            o.data.flip_normals()
            mirrored += 1
        flesh.set_normals_again(o.data)
        o.data.update()
        o.matrix_world = origin
    # A group's only work was to hold its parts, and they stand by themselves now. Anything else keeps its place and turn.
    for one, o in list(place.objects.items()):
        if o in holders and o.type == "EMPTY":
            del place.objects[one]
            flesh.drop(o)
        elif o not in parts.values():
            where, turned, _ = (moved @ stands[o]).decompose()
            o.matrix_world = Matrix.LocRotScale(where, turned, None)
    bpy.context.view_layer.update()

    after = scene.bounds(parts.values())
    size = [0.0] * 3 if after is None else after[1] - after[0]
    report.metrics.update(parts=len(parts), mirrored=mirrored, groups=len(holders), sizeMetres=scene.rounded(size))
