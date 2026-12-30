# SPDX-License-Identifier: GPL-3.0-or-later
"""What the job has brought into Blender so far, and how a command names it."""

import os
import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any, Final

import bpy
import numpy as np
from mathutils import Matrix
from numpy.typing import NDArray

from . import glb, ops, pictures
from .names import Ids
from .result import Report
from .stop import Stop

Floats = NDArray[np.float64]

INK_ID: Final = "ink_id"
"""The property that says a thing is ours, and which one."""
INK_KIND: Final = "ink_kind"
INK_LAYOUT: Final = "ink_layout_sha256"
_ID = re.compile(r"[a-z0-9]{8,40}")


@dataclass(frozen=True)
class Level:
    """One smaller version of the model: its objects by the id of the part each was made from, or why there is none."""

    objects: Mapping[str, Any]
    why_not: str | None


@dataclass
class Place:
    """One job's scene. `objects` is what its commands may name: only what they themselves brought in."""

    folder: str
    scratch: str
    triangles_max: int
    held_bytes: int
    """About how much Blender makes of the job's models, their pictures left out (`glb.py`)."""
    ids: Ids = field(default_factory=Ids)
    objects: dict[str, Any] = field(default_factory=dict)
    pixels: int = 0
    """Of all the pictures the job has brought in."""
    levels: list[Level] = field(default_factory=list)
    """What `mesh.lods` made of it, the first one first."""

    def take_pictures(self, sizes: Iterable[tuple[int, int]]) -> None:
        """Room for pictures of these sizes beside everything the job holds already, asked before one is unpacked."""
        known = list(sizes)
        self.pixels += sum(width * height for width, height in known)
        too_many = self.pixels * 4 > pictures.BYTES_MAX or self.held_bytes + self.pixels * pictures.PIXEL_BYTES > glb.HELD_BYTES_MAX
        if too_many or any(max(size) > pictures.SIDE_MAX for size in known):
            raise Stop("BUDGET_EXCEEDED", "the job's pictures are larger than Blender has room for")

    def path(self, file: str) -> str:
        return os.path.join(self.folder, *file.split("/"))

    def chosen(self, params: Mapping[str, Any]) -> dict[str, Any]:
        """The objects a command names, or everything the job brought in when it names none."""
        asked: Sequence[str] = params.get("objects") or list(self.objects)
        for index, one in enumerate(asked):
            if one not in self.objects:
                raise Stop("OBJECT_NOT_FOUND", f"objects/{index} is nothing this job brought in")
        if not any(self.objects[one].type == "MESH" for one in asked):
            raise Stop("OBJECT_NOT_FOUND", "there is no mesh to work on")
        return {one: self.objects[one] for one in asked}


def meshes(objects: Mapping[str, Any]) -> dict[str, Any]:
    return {one: o for one, o in objects.items() if o.type == "MESH"}


def triangle_count(objects: Iterable[Any]) -> int:
    """The triangles of each object, a mesh that two of them share counted for both."""
    total = 0
    for o in objects:
        if o.type == "MESH":
            o.data.calc_loop_triangles()
            total += len(o.data.loop_triangles)
    return total


def world_points(o: Any) -> Floats:
    """The points of a mesh, one row each, where they stand in the scene: metres, Z up."""
    points = np.empty(len(o.data.vertices) * 3, dtype=np.float32)
    o.data.vertices.foreach_get("co", points)
    matrix = np.array(o.matrix_world, dtype=np.float64)
    out: Floats = points.reshape(-1, 3).astype(np.float64) @ matrix[:3, :3].T + matrix[:3, 3]
    return out


def bounds(objects: Iterable[Any]) -> tuple[Floats, Floats] | None:
    """The two far corners of everything with a point in it."""
    clouds = [p for p in (world_points(o) for o in objects if o.type == "MESH") if len(p)]
    if not clouds:
        return None
    return np.min([p.min(axis=0) for p in clouds], axis=0), np.max([p.max(axis=0) for p in clouds], axis=0)


def rounded(values: Iterable[float]) -> list[float]:
    """To a tenth of a millimetre, with no minus zero."""
    return [round(float(v), 4) + 0.0 for v in values]


def empty() -> None:
    """Blender starts with a cube, a lamp and a camera of its own. The job starts with nothing."""
    bpy.ops.wm.read_factory_settings(use_empty=True)


def open_blend(place: Place, file: str, report: Report) -> None:
    """Opens one of the job's own copies of a `.blend`: its scripts stay off, and the windows it was saved with stay out.

    `blend.py` has read it and found that Blender opens no other file with it.
    """
    ops.call("wm.open_mainfile", bpy.ops.wm.open_mainfile, report, filepath=place.path(file), load_ui=False, use_scripts=False)
    if bpy.context.preferences.filepaths.use_scripts_auto_execute:
        raise Stop("INTERNAL", "scripts are allowed to start by themselves")
    if triangle_count(bpy.data.objects) > place.triangles_max:
        raise Stop("BUDGET_EXCEEDED", "the scene holds more triangles than the job may")
    bpy.context.view_layer.update()


def ink_id(o: Any) -> str | None:
    """The id Inkquisitor gave the thing, where it carries one."""
    found = o.get(INK_ID)
    return found if isinstance(found, str) and _ID.fullmatch(found) else None


def ours() -> tuple[dict[str, Any], dict[Any, str]]:
    """The things that carry an id of ours, by it; and the copies of them, with the id each was copied from.

    Whoever copies a thing in Blender copies its id too, and the copy's name gets a number behind it. So of several with
    one id the one with the shortest name is ours, the first of them by the letters. The others are the author's.
    """
    found: dict[str, Any] = {}
    copies: dict[Any, str] = {}
    for o in sorted(bpy.data.objects, key=lambda o: (len(o.name), o.name)):
        one = ink_id(o)
        if one is None:
            continue
        if one in found:
            copies[o] = one
        else:
            found[one] = o
    return found, copies


@dataclass(frozen=True)
class Standing:
    """Where a thing stands and how large it is: the middle of its base, its turn as (x, y, z, w), and its three sides."""

    position: Floats
    rotation: Floats
    size: Floats | None


def world(o: Any) -> Any:
    """Where the thing stands, as a matrix. Blender works `matrix_world` out for what can be seen alone, so a thing that is
    hidden, or in a collection that is switched off, gets it from its own figures and its parents'."""
    if len(o.constraints) or (o.parent is not None and o.parent_type != "OBJECT"):
        return o.matrix_world
    return o.matrix_basis if o.parent is None else world(o.parent) @ o.matrix_parent_inverse @ o.matrix_basis


def _turn(stands: Any) -> Any:
    """Which way a thing is turned, its scale left out. What was mirrored keeps its top and its front where they are seen; a
    side of no length lies across the two others."""
    sides = [stands.to_3x3().col[i].copy() for i in range(3)]
    for i in range(3):
        if sides[i].length < 1e-9:
            sides[i] = sides[i - 2].cross(sides[i - 1])
    if sides[0].cross(sides[1]).dot(sides[2]) < 0:
        sides[0].negate()
    return Matrix(sides).transposed().to_quaternion().normalized()


def standing(o: Any) -> Standing:
    """Of a mesh, by its points: one that was moved inside its own origin has moved. Of anything else, by its origin."""
    stands = world(o)
    matrix = np.array(stands, dtype=np.float64)
    turn = _turn(stands)
    rotation: Floats = np.array([turn.x, turn.y, turn.z, turn.w], dtype=np.float64)
    if o.type != "MESH" or not len(o.data.vertices):
        return Standing(matrix[:3, 3], rotation, None)
    points = np.empty(len(o.data.vertices) * 3, dtype=np.float32)
    o.data.vertices.foreach_get("co", points)
    box = points.reshape(-1, 3).astype(np.float64)
    low, high = box.min(axis=0), box.max(axis=0)
    base = np.array([(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, low[2]])
    size: Floats = (high - low) * np.linalg.norm(matrix[:3, :3], axis=0)
    position: Floats = matrix[:3, :3] @ base + matrix[:3, 3]
    return Standing(position, rotation, size)
