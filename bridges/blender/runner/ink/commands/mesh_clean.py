# SPDX-License-Identifier: GPL-3.0-or-later
"""`mesh.clean`: points that stand within a distance of each other become one, and what has no area goes.

A GLB writes a point once for every face that has another normal or another place in the picture, so what looks closed
comes in as loose sheets. Welded, it is one surface, and the corners keep their normals and their UVs. With OUTWARD every
face is made to look out of its part.
"""

from collections.abc import Mapping
from typing import Any, Final

import bmesh

from .. import flesh, scene
from ..result import Report
from ..stop import Stop

_NO_AREA: Final = 1e-12
"""Square metres: a millionth of a millimetre by a metre."""


def _clean(mesh: Any, distance: float, outward: bool) -> int:
    """How many of its points went."""
    before = len(mesh.vertices)
    flesh.write_down_normals(mesh)
    b = bmesh.new()
    try:
        b.from_mesh(mesh)
        bmesh.ops.remove_doubles(b, verts=b.verts[:], dist=distance)
        bmesh.ops.delete(b, geom=[f for f in b.faces if f.calc_area() <= _NO_AREA], context="FACES_ONLY")
        bmesh.ops.delete(b, geom=[e for e in b.edges if not e.link_faces], context="EDGES")
        bmesh.ops.delete(b, geom=[v for v in b.verts if not v.link_faces], context="VERTS")
        if outward:
            bmesh.ops.recalc_face_normals(b, faces=b.faces[:])
        b.to_mesh(mesh)
    finally:
        b.free()
    mesh.update()
    flesh.set_normals_again(mesh, outward)
    return before - len(mesh.vertices)


def run(place: scene.Place, params: Mapping[str, Any], report: Report) -> None:
    parts = flesh.still_meshes(place)
    before = scene.triangle_count(parts.values())
    gone = sum(_clean(o.data, params["mergeMetres"], params["normals"] == "OUTWARD") for o in parts.values())
    after = scene.triangle_count(parts.values())
    if after == 0:
        raise Stop("OBJECT_NOT_FOUND", "nothing of the model is larger than what is welded together")
    report.metrics.update(parts=len(parts), pointsMerged=gone, trianglesBefore=before, triangles=after)
