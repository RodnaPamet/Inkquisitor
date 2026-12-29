# SPDX-License-Identifier: GPL-3.0-or-later
"""`scene.describe`: what the scene holds. Metres, in Blender's own axes: Z is up and a model's front looks along -Y."""

import re
from collections.abc import Mapping
from typing import Any

from .. import scene
from ..result import Report
from ..stop import Stop

_INK_ID = re.compile(r"[a-z0-9]{8,40}")


def _ink_id(o: Any) -> str | None:
    """The id Inkquisitor gave the thing, where it carries one."""
    found = o.get("ink_id")
    return found if isinstance(found, str) and _INK_ID.fullmatch(found) else None


def _describe(one: str, o: Any, id_of: Mapping[Any, str]) -> dict[str, object]:
    turn = o.matrix_world.to_quaternion()
    out: dict[str, object] = {
        "id": one,
        "name": o.name,
        "type": o.type,
        "inkId": _ink_id(o),
        "parent": id_of.get(o.parent),
        "position": scene.rounded(o.matrix_world.translation),
        "rotation": {axis: round(getattr(turn, axis), 6) + 0.0 for axis in "xyzw"},
        "scale": scene.rounded(o.matrix_world.to_scale()),
    }
    if o.type == "MESH":
        out["triangles"] = scene.triangle_count([o])
        out["materials"] = len(o.data.materials)
        box = scene.bounds([o])
        out["bounds"] = None if box is None else {"min": scene.rounded(box[0]), "max": scene.rounded(box[1])}
    return out


def run(place: scene.Place, params: Mapping[str, Any], report: Report) -> None:
    if not place.objects:
        raise Stop("NOTHING_IMPORTED", "the scene is empty")
    id_of = {o: one for one, o in place.objects.items()}
    box = scene.bounds(place.objects.values())
    report.metrics["objects"] = [_describe(one, o, id_of) for one, o in place.objects.items()]
    report.metrics["triangles"] = scene.triangle_count(place.objects.values())
    report.metrics["sizeMetres"] = None if box is None else scene.rounded(box[1] - box[0])
