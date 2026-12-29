# SPDX-License-Identifier: GPL-3.0-or-later
"""`mesh.clean`: points that stand within a distance of each other become one, and what has no area goes.

A GLB writes a point once for every face that has another normal or another place in the picture, so what looks closed
comes in as loose sheets. Welded, it is one surface, and the corners keep their normals and their UVs. With OUTWARD every
face is made to look out of its part.

Neither may cost the model anything that is seen. A leaf or a flag is often written twice, once for each side, and Blender
drops the second of two faces on the same points: so a face that lies on another one and looks the other way keeps points
of its own. And a triangle of no area may be what closes a surface, where a point stands on the side of its neighbour: so
it is taken up by its neighbours, and never cut out.
"""

from collections.abc import Mapping
from typing import Any, Final

import bmesh

from .. import flesh, scene
from ..result import Report
from ..stop import Stop

_SIDE: Final = "ink_side"
_NO_WIDTH: Final = 2e-6
"""Metres. A triangle that is nowhere wider has no area to speak of."""
_NO_AREA: Final = 1e-12
"""Square metres: a square of a thousandth of a millimetre a side."""


def _backs(b: Any, distance: float) -> tuple[list[Any], list[Any]]:
    """The faces that lie on another one and look the other way, once points within a distance are one; and both of each two."""
    onto = bmesh.ops.find_doubles(b, verts=b.verts[:], dist=distance)["targetmap"]
    b.verts.index_update()
    first: dict[frozenset[int], tuple[Any, tuple[int, ...]]] = {}
    backs, both = [], []
    for face in b.faces:
        around = [onto.get(v, v).index for v in face.verts]
        if len(set(around)) < 3:
            continue
        start = around.index(min(around))
        turned = tuple(around[start:] + around[:start])
        other, its = first.setdefault(frozenset(around), (face, turned))
        if its != turned:
            backs.append(face)
            both += [face, other]
    return backs, both


def _weld(b: Any, distance: float) -> None:
    """Welds each side of what has two by itself, and marks both sides in the layer `ink_side`."""
    side = b.faces.layers.int.new(_SIDE)
    backs, both = _backs(b, distance)
    for face in both:
        face[side] = 1
    for face in backs:
        face[side] = 2
    if backs:
        bmesh.ops.split(b, geom=backs)
    # in the order they stand in, so that the same model is welded the same way each time
    sides: tuple[list[Any], list[Any]] = ([], [])
    for v in b.verts:
        sides[any(face[side] == 2 for face in v.link_faces)].append(v)
    for points in sides:
        if points:
            bmesh.ops.remove_doubles(b, verts=points, dist=distance)


def _clean(mesh: Any, distance: float, outward: bool) -> int:
    """How many of its points went."""
    before = len(mesh.vertices)
    flesh.write_down_normals(mesh)
    b = bmesh.new()
    try:
        b.from_mesh(mesh)
        _weld(b, distance)
        bmesh.ops.dissolve_degenerate(b, dist=_NO_WIDTH, edges=b.edges[:])
        bmesh.ops.triangulate(b, faces=[f for f in b.faces if len(f.verts) > 3])
        # what is left of no area is no part of a surface, or it stays: cut out, it would leave a hole
        bmesh.ops.delete(b, geom=[f for f in b.faces if f.calc_area() <= _NO_AREA and all(len(e.link_faces) == 1 for e in f.edges)], context="FACES_ONLY")
        bmesh.ops.delete(b, geom=[e for e in b.edges if not e.link_faces], context="EDGES")
        bmesh.ops.delete(b, geom=[v for v in b.verts if not v.link_faces], context="VERTS")
        side = b.faces.layers.int[_SIDE]
        if outward:
            # one that is seen from both sides has a face for each already
            bmesh.ops.recalc_face_normals(b, faces=[f for f in b.faces if f[side] == 0])
        b.faces.layers.int.remove(side)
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
