# SPDX-License-Identifier: GPL-3.0-or-later
"""What the job has brought into Blender so far, and how a command names it."""

import os
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

import bpy
import numpy as np
from numpy.typing import NDArray

from .names import Ids
from .stop import Stop

Floats = NDArray[np.float64]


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
