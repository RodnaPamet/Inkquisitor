# SPDX-License-Identifier: GPL-3.0-or-later
"""`asset.validate`: the checks a GLB cannot show once it is written. Everything else is measured on the file itself, by
Inkquisitor's own code outside this folder.
"""

from collections.abc import Mapping
from typing import Any, Final

import numpy as np

from .. import measure, scene
from ..result import NOT_ASSESSED, PASS, WARN, Check, Report

DEFAULTS: Final[Mapping[str, float]] = {
    "looseVertices": 0,
    "rotationDeg": 0.01,
    "scaleError": 0.0001,
    "pivotMetres": 0.01,
    "floatingGapFraction": 0.01,
}


def _with_parents(objects: Mapping[str, Any], id_of: Mapping[Any, str]) -> dict[Any, str | None]:
    """The objects, and everything above them: a parent's turn is the mesh's too."""
    out: dict[Any, str | None] = {}
    waiting = list(objects.values())
    while waiting:
        o = waiting.pop(0)
        if o not in out:
            out[o] = id_of.get(o)
            if o.parent is not None:
                waiting.append(o.parent)
    return out


def _transform(o: Any, one: str | None) -> measure.Transform:
    # `matrix_local`, not the rotation fields: it reads the same whichever way the object says its rotation
    return measure.transform_of(one, np.array(o.matrix_local, dtype=np.float64)[:3, :3], o.parent is not None)


def _loose(o: Any) -> int:
    """Points that no edge and no face uses."""
    used = np.zeros(len(o.data.vertices), dtype=bool)
    ends = np.empty(len(o.data.edges) * 2, dtype=np.int32)
    o.data.edges.foreach_get("vertices", ends)
    used[ends] = True
    return int(np.count_nonzero(~used))


def _parts(o: Any) -> scene.Floats:
    o.data.calc_loop_triangles()
    triangles = np.empty(len(o.data.loop_triangles) * 3, dtype=np.int32)
    o.data.loop_triangles.foreach_get("vertices", triangles)
    if not len(triangles):
        return np.empty((0, 6))
    return measure.part_boxes(scene.world_points(o), triangles.reshape(-1, 3).astype(np.int64))


def run(place: scene.Place, params: Mapping[str, Any], report: Report) -> None:
    limits = {**DEFAULTS, **params["limits"]}
    chosen = place.chosen(params)
    solid = scene.meshes(chosen)
    id_of = {o: one for one, o in place.objects.items()}
    family = _with_parents(chosen, id_of)

    loose = sum(_loose(o) for o in solid.values())
    report.checks.append(Check("loose-points", WARN if loose > limits["looseVertices"] else PASS, float(loose), float(limits["looseVertices"])))
    report.checks += measure.check_transforms([_transform(o, one) for o, one in family.items()], limits["rotationDeg"], limits["scaleError"])

    box = scene.bounds(solid.values())
    boxes = np.concatenate([_parts(o) for o in solid.values()])
    if box is None or not len(boxes):
        report.checks += [Check(one, NOT_ASSESSED, reason="NO_TRIANGLES") for one in ("pivot", "floating-parts")]
        return
    roots = {one: np.array(o.matrix_world.translation, dtype=np.float64) for o, one in family.items() if o.parent is None}
    report.checks.append(measure.check_pivot(measure.find_pivot(roots), *box, limits["pivotMetres"]))
    report.checks.append(measure.check_assembly(boxes, limits["floatingGapFraction"]))
    report.metrics["parts"] = len(boxes)
    report.metrics["triangles"] = scene.triangle_count(solid.values())
