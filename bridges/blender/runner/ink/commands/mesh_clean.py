# SPDX-License-Identifier: GPL-3.0-or-later
"""`mesh.clean`: points that stand within a distance of each other become one, and what has no area goes.

A GLB writes a point once for every face that has another normal or another place in the picture, so what looks closed
comes in as loose sheets. Welded, it is one surface, and the corners keep their normals and their UVs. With OUTWARD every
face is made to look out of its piece; a closed piece inside another closed one (a room in a house) keeps the way it stood
to the one around it, so a hollow stays a hollow. A normal is turned only with its face: one that was put somewhere else
on purpose, as on the leaves of a tree, stays.

Neither may cost the model anything that is seen. A leaf or a flag is often written twice, once for each side, and Blender
drops the second of two faces on the same points: so a face that lies on another one and looks the other way keeps points
of its own. And a triangle of no area may be what closes a surface, where a point stands on the side of its neighbour: so
it is taken up by its neighbours, and never cut out.
"""

import math
from collections.abc import Mapping
from typing import Any, Final

import bmesh
import numpy as np

from .. import flesh, scene
from ..result import Report
from ..stop import Stop

_SIDE: Final = "ink_side"
_NO_WIDTH: Final = 2e-6
"""Metres. A triangle that is nowhere wider has no area to speak of."""
_NO_AREA: Final = 1e-12
"""Square metres: a square of a thousandth of a millimetre a side."""
_NESTING_WORK_MAX: Final = 20_000_000
"""Triangles that are looked at to find which closed piece lies inside which."""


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


def _pieces(faces: list[Any]) -> list[list[Any]]:
    """The faces that hang together by their sides, each such piece by itself, in the order they stand in."""
    left = set(faces)
    pieces = []
    for face in faces:
        if face not in left:
            continue
        left.discard(face)
        piece, at = [face], 0
        while at < len(piece):
            for edge in piece[at].edges:
                for other in edge.link_faces:
                    if other in left:
                        left.discard(other)
                        piece.append(other)
            at += 1
        pieces.append(piece)
    return pieces


def _between_two(edge: Any, side: Any) -> bool:
    """Whether a side lies between exactly two faces, neither of them one of a pair that is seen from both sides."""
    return len(edge.link_faces) == 2 and all(face[side] == 0 for face in edge.link_faces)


def _holds(corners: scene.Floats, point: scene.Floats) -> bool:
    """Whether a closed surface is all round a point: its triangles fill the whole sky seen from there, and from outside none of it."""
    a, b, c = (corners[:, k] - point for k in range(3))
    far_a, far_b, far_c = (np.linalg.norm(v, axis=1) for v in (a, b, c))
    over = np.einsum("ij,ij->i", a, np.cross(b, c))
    under = far_a * far_b * far_c + np.einsum("ij,ij->i", a, b) * far_c + np.einsum("ij,ij->i", a, c) * far_b + np.einsum("ij,ij->i", b, c) * far_a
    return abs(float(np.sum(np.arctan2(over, under)))) > math.pi  # all round it is 2 pi, as arctan2 counts halves; none of it is 0


def _turn_with_what_is_round_them(b: Any, plain: list[Any], side: Any, turned: Any) -> bool:
    """Blender turns every piece to look out of itself. A hollow inside a closed thing (a room in a house, the inside of a
    glass ball) is a closed piece too, and looks into itself on purpose: turned outward, the room has no walls from within.
    So a closed piece that lies inside another one is turned exactly when the one around it was, and so stands to it as it
    did. Answers whether there was more to look at than `_NESTING_WORK_MAX`: the pieces left over stay as Blender turned them.
    """
    if not any(face[turned] for face in plain):
        return False  # nothing was turned, so nothing stands otherwise to anything
    closed = [piece for piece in _pieces(plain) if all(_between_two(e, side) for face in piece for e in face.edges)]
    if len(closed) < 2:
        return False
    corners = [np.array([[v.co[:] for v in face.verts] for face in piece], dtype=np.float64) for piece in closed]
    was_turned, size, boxes = [], [], []
    for piece, own in zip(closed, corners, strict=True):
        a, b_, c = (own[:, k] - own[0, 0] for k in range(3))
        each = np.einsum("ij,ij->i", a, np.cross(b_, c))
        before = np.where(np.array([face[turned] for face in piece]) > 0, -each, each)
        # by how much of it: one face of a closed piece that looked the wrong way does not make the piece a hollow
        was_turned.append(float(each.sum()) * float(before.sum()) < 0)
        size.append(abs(float(each.sum())))
        boxes.append((own.min(axis=(0, 1)), own.max(axis=(0, 1))))
    # the larger ones first: what is round a piece is larger than it
    order = sorted(range(len(closed)), key=lambda i: -size[i])
    ends_turned: dict[int, bool] = {}
    work, more = 0, False
    for at, one in enumerate(order):
        ends_turned[one] = was_turned[one]
        low, high = boxes[one]
        # the smallest one that is round it is the one next to it
        around = [i for i in reversed(order[:at]) if np.all(boxes[i][0] <= low) and np.all(boxes[i][1] >= high)]
        if all(ends_turned[i] == was_turned[one] for i in around):
            continue  # whichever of them is round it, it stays as it is
        for i in around:
            work += len(corners[i])
            if work > _NESTING_WORK_MAX:
                more = True
                break
            if _holds(corners[i], corners[one][0].mean(axis=0)):
                ends_turned[one] = ends_turned[i]
                break
        if ends_turned[one] != was_turned[one]:
            bmesh.ops.reverse_faces(b, faces=closed[one])
            for face in closed[one]:
                face[turned] = 1 - face[turned]
    return more


def _clean(mesh: Any, distance: float, outward: bool) -> tuple[int, bool]:
    """How many of its points went; and whether it had more closed pieces inside one another than were looked at."""
    before = len(mesh.vertices)
    more = False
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
        if outward:
            # made before the other layer is asked for: a new layer moves the ones that are there
            turned = b.faces.layers.int.new(flesh.TURNED)
        side = b.faces.layers.int[_SIDE]
        if outward:
            # one that is seen from both sides has a face for each already
            plain = [f for f in b.faces if f[side] == 0]
            b.normal_update()
            looked = [f.normal.copy() for f in plain]
            bmesh.ops.recalc_face_normals(b, faces=plain)
            b.normal_update()
            for face, way in zip(plain, looked, strict=True):
                face[turned] = int(face.normal.dot(way) < 0)
            more = _turn_with_what_is_round_them(b, plain, side, turned)
        b.faces.layers.int.remove(side)
        b.to_mesh(mesh)
    finally:
        b.free()
    mesh.update()
    flesh.set_normals_again(mesh)
    return before - len(mesh.vertices), more


def run(place: scene.Place, params: Mapping[str, Any], report: Report) -> None:
    parts = flesh.still_meshes(place)
    before = scene.triangle_count(parts.values())
    cleaned = [_clean(o.data, params["mergeMetres"], params["normals"] == "OUTWARD") for o in parts.values()]
    after = scene.triangle_count(parts.values())
    if after == 0:
        raise Stop("OBJECT_NOT_FOUND", "nothing of the model is larger than what is welded together")
    if any(more for _, more in cleaned):
        report.warn("more closed pieces lie inside one another than were looked at: some may look the wrong way")
    report.metrics.update(parts=len(parts), pointsMerged=sum(gone for gone, _ in cleaned), trianglesBefore=before, triangles=after)
