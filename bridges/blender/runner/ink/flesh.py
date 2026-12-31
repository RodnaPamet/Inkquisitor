# SPDX-License-Identifier: GPL-3.0-or-later
"""What the commands that change a mesh share: which meshes they work on, and how a mesh keeps its corners' normals.

A mesh from a GLB carries a normal of its own at every corner of every face. Blender holds them in a form that turns with
the face, so that a face that is welded, flipped or thinned out would bend them. So they are written down as plain
directions first, travel with the corners through the change, and are set again afterwards.
"""

import re
from collections.abc import Mapping
from typing import Any, Final

import bpy
import numpy as np

from . import scene
from .stop import Stop

_KEPT: Final = "ink_kept_normals"
TURNED: Final = "ink_turned"
"""A number at each face while a mesh is cleaned: 1 where the face was turned round."""
_COLLISION: Final = re.compile(r"(?:UCX|UBX|UCP|USP)_", re.IGNORECASE)
"""How a shape is named that is bumped into and never seen."""
LEVEL_NAME: Final = re.compile(r"_LOD([0-9]{1,2})$", re.IGNORECASE)


def is_collision(o: Any) -> bool:
    return _COLLISION.match(o.name) is not None


def still_meshes(place: scene.Place) -> dict[str, Any]:
    """Every mesh the job brought in, each with a mesh of its own. A model that moves by bones or by shapes is refused: what
    these commands do to its points would tear it from them. So is one whose parts are moved by keys: Blender stands such a
    part where its motion begins, and goes on moving it after its place was worked into its points."""
    found = scene.meshes(place.chosen({}))
    rigged = any(o.type == "ARMATURE" for o in place.objects.values()) or any(
        o.data.shape_keys is not None or o.vertex_groups or any(m.type == "ARMATURE" for m in o.modifiers) for o in found.values()
    )
    keyed = any(o.animation_data is not None and (o.animation_data.action is not None or len(o.animation_data.nla_tracks) > 0) for o in place.objects.values())
    if rigged or keyed:
        raise Stop("RIGGED_MODEL", "the model has bones, moving shapes or parts that are moved, and only a still one can be prepared")
    for o in found.values():
        if o.data.users > 1:
            o.data = o.data.copy()
    return found


def shown(objects: Mapping[str, Any]) -> dict[str, Any]:
    """Those that are seen. A part of lines alone, or one that was nothing but triangles without area, has no surface to work on."""
    return {one: o for one, o in objects.items() if len(o.data.polygons) and not is_collision(o)}


def write_down_normals(mesh: Any, turned: scene.Floats | None = None) -> None:
    """Puts each corner's normal beside it, turned by a 3 x 3 matrix where one is given."""
    if not mesh.has_custom_normals:
        return
    normals = np.empty(len(mesh.loops) * 3, dtype=np.float32)
    mesh.corner_normals.foreach_get("vector", normals)
    directions = normals.reshape(-1, 3).astype(np.float64)
    if turned is not None:
        directions = directions @ turned.T
    mesh.attributes.new(_KEPT, "FLOAT_VECTOR", "CORNER").data.foreach_set("vector", _length_one(directions).astype(np.float32).ravel())


def set_normals_again(mesh: Any) -> None:
    """Where a face says that it was turned round (`TURNED`), the normals at its corners that looked with it are turned too.
    No other normal is: one that an artist pointed somewhere else than its face looks (every leaf of a tree upward) stays."""
    kept, said = mesh.attributes.get(_KEPT), mesh.attributes.get(TURNED)
    flat = np.empty(len(mesh.loops) * 3 if kept is not None else 0, dtype=np.float32)
    turned = np.zeros(len(mesh.polygons), dtype=np.int32)
    if kept is not None:
        kept.data.foreach_get("vector", flat)
    if said is not None:
        said.data.foreach_get("value", turned)
    # by name, and one after the other: taking one away moves the others
    for name in (_KEPT, TURNED):
        if name in mesh.attributes:
            mesh.attributes.remove(mesh.attributes[name])
    if kept is None or not len(mesh.loops):
        return
    directions = flat.reshape(-1, 3).astype(np.float64)
    faces = np.empty(len(mesh.polygons) * 3, dtype=np.float32)
    mesh.polygons.foreach_get("normal", faces)
    corners = np.empty(len(mesh.polygons), dtype=np.int32)
    mesh.polygons.foreach_get("loop_total", corners)
    looks = np.repeat(faces.reshape(-1, 3).astype(np.float64), corners, axis=0)
    # one that looked the right way while its face did not (a model that was wound the wrong way round) stays as well
    with_old_face = (np.repeat(turned, corners)[:, None] > 0) & (np.sum(directions * looks, axis=1, keepdims=True) < 0)
    directions = np.where(with_old_face, -directions, directions)
    # what was thinned out to nothing takes its face's own direction
    directions = np.where(np.linalg.norm(directions, axis=1, keepdims=True) < 1e-6, looks, directions)
    mesh.normals_split_custom_set(_length_one(directions).tolist())


def _length_one(directions: scene.Floats) -> scene.Floats:
    length = np.linalg.norm(directions, axis=1, keepdims=True)
    out: scene.Floats = np.divide(directions, length, out=np.zeros_like(directions), where=length > 1e-12)
    return out


def drop(o: Any) -> None:
    """Takes an object away, and its mesh when nothing else wears it."""
    mesh = o.data if o.type == "MESH" else None
    bpy.data.objects.remove(o, do_unlink=True)
    if mesh is not None and mesh.users == 0:
        bpy.data.meshes.remove(mesh)
