# SPDX-License-Identifier: GPL-3.0-or-later
"""`scene.describe`: what the scene holds. Metres, in Blender's own axes: Z is up and a model's front looks along -Y.

With a `file` it opens that `.blend` first and describes everything in it. A copy somebody made of a thing of ours carries
the same id; it is named as a copy, and has none.
"""

from collections.abc import Mapping
from typing import Any

import bpy

from .. import scene
from ..result import Report
from ..stop import Stop


def _describe(one: str, o: Any, id_of: Mapping[Any, str], copies: Mapping[Any, str]) -> dict[str, object]:
    turn = o.matrix_world.to_quaternion()
    stands = scene.standing(o)
    kind = o.get(scene.INK_KIND)
    out: dict[str, object] = {
        "id": one,
        "name": o.name,
        "type": o.type,
        "inkId": None if o in copies else scene.ink_id(o),
        "copyOf": copies.get(o),
        "kind": kind[:64] if isinstance(kind, str) else None,
        "parent": id_of.get(o.parent),
        "position": scene.rounded(o.matrix_world.translation),
        "rotation": {axis: round(getattr(turn, axis), 6) + 0.0 for axis in "xyzw"},
        "scale": scene.rounded(o.matrix_world.to_scale()),
        "base": scene.rounded(stands.position),
        "size": None if stands.size is None else scene.rounded(stands.size),
    }
    if o.type == "MESH":
        out["triangles"] = scene.triangle_count([o])
        out["materials"] = len(o.data.materials)
        box = scene.bounds([o])
        out["bounds"] = None if box is None else {"min": scene.rounded(box[0]), "max": scene.rounded(box[1])}
    return out


def run(place: scene.Place, params: Mapping[str, Any], report: Report) -> None:
    if "file" in params:
        scene.open_blend(place, params["file"], report)
        place.objects = {place.ids.give(o.name): o for o in bpy.data.objects}
    if not place.objects:
        raise Stop("NOTHING_IMPORTED", "the scene is empty")
    id_of = {o: one for one, o in place.objects.items()}
    box = scene.bounds(place.objects.values())
    _, copies = scene.ours()
    report.metrics["objects"] = [_describe(one, o, id_of, copies) for one, o in place.objects.items()]
    report.metrics["triangles"] = scene.triangle_count(place.objects.values())
    report.metrics["sizeMetres"] = None if box is None else scene.rounded(box[1] - box[0])
