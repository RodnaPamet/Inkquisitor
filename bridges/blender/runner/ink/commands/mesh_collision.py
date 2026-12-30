# SPDX-License-Identifier: GPL-3.0-or-later AND MIT
"""`mesh.collision`: one closed, convex shape round the whole model, which a game bumps into instead of the model.

BOX is the box round it. CONVEX is its hull, thinned out to at most 124 triangles, which is 64 points, and then grown until
every point of the model is inside again. A flat model has no hull, and gets a box a thousandth of its size thick. So does one
no hull came of that is closed and convex: the metrics say which it is.

Ported from `examples/library/collision_proxy.py` of djeada/blender-mcp-server 0.5.0, commit
28867c7bdf9f48116d62e9b56c3196c7c4e54d24: the box with its least thickness, the hull, the thinning, and the growing. What is
new: one shape for all the parts together, 124 triangles where it allows 128, a shape that is measured again from the points
as they are stored, and the shapes the model brought are taken away. Its spheres, capsules and concave shapes are left out,
and so is one shape for each piece. Its licence goes with it:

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

from collections.abc import Mapping, Sequence
from typing import Any, Final

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

from .. import flesh, scene
from ..result import Report
from ..stop import Stop

TRIANGLES_MAX: Final = 124
"""A closed shape of 64 points, which is what an engine takes, has 124."""
_OUTSIDE_MAX: Final = 5e-5
"""How far a point may lie outside a face of its own shape, as a part of its size: half of what an engine is said to forgive."""
_THIN: Final = 1e-3


def _box(points: scene.Floats) -> scene.Floats:
    low, high = points.min(axis=0), points.max(axis=0)
    thin = np.maximum(_THIN * float((high - low).max()) - (high - low), 0) / 2  # a plane still needs a box with some depth
    ends = (low - thin, high + thin)
    return np.array([(ends[i][0], ends[j][1], ends[k][2]) for i in (0, 1) for j in (0, 1) for k in (0, 1)], dtype=np.float64)


def _planes(bm: Any) -> tuple[scene.Floats, scene.Floats]:
    """Outward unit normals and offsets of a closed convex shape of triangles, worked out here: Blender's own are as coarse as
    its points, and those of a long thin face point anywhere."""
    corners = np.array([[v.co[:] for v in f.verts] for f in bm.faces], dtype=np.float64)
    across = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    normals: scene.Floats = np.asarray(across / np.maximum(np.linalg.norm(across, axis=1, keepdims=True), 1e-300), dtype=np.float64)
    offsets: scene.Floats = np.einsum("ij,ij->i", normals, corners[:, 0])
    return normals, offsets


_FLAT: Final = 1e-6
"""A hull that holds less than this part of the cube round it is none: its points lie in one plane, or on one line."""


def _hull(points: scene.Floats, least: float = _FLAT) -> Any:
    """The hull in triangles, which the caller frees; or None where the points lie in one plane."""
    size = float((points.max(axis=0) - points.min(axis=0)).max())
    bm = bmesh.new()
    for point in points:
        bm.verts.new(point)
    made = bmesh.ops.convex_hull(bm, input=list(bm.verts))
    unused = {item for key in ("geom_interior", "geom_unused") for item in made[key]}
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v in unused or not v.link_faces], context="VERTS")
    bmesh.ops.triangulate(bm, faces=list(bm.faces))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.normal_update()
    bm.verts.index_update()
    if len(bm.faces) < 4 or abs(bm.calc_volume()) < least * size**3:
        bm.free()
        return None
    if bm.calc_volume(signed=True) < 0:
        bmesh.ops.reverse_faces(bm, faces=list(bm.faces))
        bm.normal_update()
    return bm


def _grown(points: scene.Floats, model: scene.Floats) -> Any:
    """The hull of `points`, scaled about its middle until every point of the model is inside."""
    bm = _hull(points)
    if bm is None:
        return None
    middle: scene.Floats = np.array([v.co[:] for v in bm.verts], dtype=np.float64).mean(axis=0)
    normals, offsets = _planes(bm)
    reach = offsets - normals @ middle
    factor = 1.0
    for start in range(0, len(model), 65536):
        beyond = (model[start : start + 65536] - middle) @ normals.T
        factor = max(factor, float((beyond / np.maximum(reach, 1e-12)).max()))
    if factor > 1 + 1e-6:
        for vertex in bm.verts:
            vertex.co = Vector(middle + (np.array(vertex.co[:]) - middle) * factor)
        bm.normal_update()
    return bm


def _thinned(corners: scene.Floats, faces: Sequence[tuple[int, ...]], limit: int) -> scene.Floats:
    """The points that are left of a hull once it is thinned out to about `limit` triangles."""
    mesh = bpy.data.meshes.new("ink_hull")
    mesh.from_pydata([tuple(map(float, c)) for c in corners], [], faces)
    mesh.update()
    holder = bpy.data.objects.new("ink_hull", mesh)
    bpy.context.scene.collection.objects.link(holder)
    try:
        thin = holder.modifiers.new("ink_thin", "DECIMATE")
        thin.use_collapse_triangulate = True
        thin.ratio = min(1.0, limit / len(faces))
        bpy.context.view_layer.update()
        evaluated = holder.evaluated_get(bpy.context.evaluated_depsgraph_get())
        left = np.array([v.co[:] for v in evaluated.to_mesh().vertices], dtype=np.float64)
        evaluated.to_mesh_clear()
    finally:
        flesh.drop(holder)
    return left


def _round(points: scene.Floats) -> Any:
    """A hull of at most `TRIANGLES_MAX` triangles that holds every point, or None.

    What Blender's hull makes of points that lie almost in one plane is a side with a shallow dent in it now and then: a crate
    with rounded edges has six such sides. Another number of triangles is another set of points, so the next one is tried.
    """
    bm = _hull(points)
    if bm is None or (len(bm.faces) <= TRIANGLES_MAX and _holds(bm, points)):
        return bm
    corners = np.array([v.co[:] for v in bm.verts], dtype=np.float64)
    faces = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    target = min(TRIANGLES_MAX, len(faces))
    while target >= 4:  # the hull of what is left may have a few faces more than what is left
        bm = _grown(_thinned(corners, faces, target), points)
        if bm is None or (len(bm.faces) <= TRIANGLES_MAX and _holds(bm, points)):
            return bm
        target -= max(len(bm.faces) - TRIANGLES_MAX, 2)
        bm.free()
    return None


def _holds(bm: Any, points: scene.Floats) -> bool:
    """Closed, convex and round every point, by the points as they are stored."""
    if not all(edge.is_manifold and edge.is_contiguous for edge in bm.edges):
        return False
    normals, offsets = _planes(bm)
    corners = np.array([v.co[:] for v in bm.verts], dtype=np.float64)
    room = _OUTSIDE_MAX * float((corners.max(axis=0) - corners.min(axis=0)).max())
    for cloud in (corners, *(points[start : start + 65536] for start in range(0, len(points), 65536))):
        if float((cloud @ normals.T - offsets).max()) > room:
            return False
    return True


def run(place: scene.Place, params: Mapping[str, Any], report: Report) -> None:
    found = flesh.still_meshes(place)
    parts = flesh.shown(found)
    if not parts:
        raise Stop("OBJECT_NOT_FOUND", "there is no surface to put a shape round")
    first = next(iter(parts.values()))
    where, turned, _ = first.matrix_world.decompose()
    frame = Matrix.LocRotScale(where, turned, None)
    back = np.array(frame.inverted(), dtype=np.float64)
    points: scene.Floats = np.concatenate([scene.world_points(o) for o in parts.values()]) @ back[:3, :3].T + back[:3, 3]
    if float((points.max(axis=0) - points.min(axis=0)).max()) <= 1e-6:
        raise Stop("OBJECT_NOT_FOUND", "the model has no size to put a shape round")

    shape: str = params["shape"]
    bm = _round(points) if shape == "CONVEX" else None
    if bm is None:
        # Our own box has its depth by how it was made: one round a mast or a rope is as thin as `_FLAT` asks, and is a box still.
        shape, bm = "BOX", _hull(_box(points), _FLAT * _THIN)
    try:
        if bm is None or not _holds(bm, points):
            raise Stop("OUTPUT_MISSING", "no closed and convex shape came of it")
        mesh = bpy.data.meshes.new("ink_shape")
        bm.to_mesh(mesh)
    finally:
        if bm is not None:
            bm.free()

    brought = [one for one, o in found.items() if flesh.is_collision(o)]
    for one in brought:
        flesh.drop(place.objects.pop(one))
    made = bpy.data.objects.new(f"UCX_{first.name[:56]}_00", mesh)
    bpy.context.scene.collection.objects.link(made)
    made.matrix_world = frame
    place.objects[place.ids.give(made.name)] = made
    bpy.context.view_layer.update()
    report.metrics.update(shape=shape, triangles=scene.triangle_count([made]), points=len(mesh.vertices), replaced=len(brought))
