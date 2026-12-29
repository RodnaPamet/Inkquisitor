# SPDX-License-Identifier: GPL-3.0-or-later
"""`asset.import`: brings one GLB in, gives each of its objects an id, and says which name each id stands for.

What the file's own claims could not tell is looked at here: the triangles, the pictures, and how large it all stands.
"""

from collections.abc import Mapping
from typing import Any, Final

import bpy
import numpy as np

from .. import glb, ops, pictures, scene
from ..result import Report
from ..stop import Stop

METRES_MAX: Final = 1e7
"""Past this Blender's half-precision places are metres apart, and further on they are no numbers at all."""


def _unreadable(place: scene.Place, images: list[Any]) -> int:
    """How many pictures Blender cannot open. It says so on its own stdout alone, and goes on with a pink model.

    Nothing is unpacked before its size is known, and nothing stays unpacked.
    """
    sizes = {image: pictures.size_of(image.packed_file.data) if image.packed_file else None for image in images}
    known = {image: size for image, size in sizes.items() if size is not None}
    place.pixels += sum(width * height for width, height in known.values())
    too_many = place.pixels * 4 > pictures.BYTES_MAX or place.held_bytes + place.pixels * pictures.PIXEL_BYTES > glb.HELD_BYTES_MAX
    if too_many or any(max(size) > pictures.SIDE_MAX for size in known.values()):
        raise Stop("BUDGET_EXCEEDED", "the model's pictures are larger than Blender has room for")
    opened = 0
    for image in known:
        opened += image.size[0] > 0
        image.buffers_free()
    return len(images) - opened


def _stands_too_far(objects: list[Any]) -> bool:
    places = np.array([o.matrix_world for o in objects], dtype=np.float64)
    box = scene.bounds(objects)
    return not (np.all(np.abs(places) <= METRES_MAX) and (box is None or np.all(np.abs(box) <= METRES_MAX)))


def run(place: scene.Place, params: Mapping[str, Any], report: Report) -> None:
    before, images = set(bpy.data.objects), set(bpy.data.images)
    ops.call(
        "import_scene.gltf",
        bpy.ops.import_scene.gltf,
        report,
        filepath=place.path(params["file"]),
        import_pack_images=True,
        merge_vertices=False,
        disable_bone_shape=True,  # else the importer adds a mesh of its own beside a skeleton
        import_scene_as_collection=False,
    )
    bpy.context.view_layer.update()
    # in the file's own order, which the importer makes them in; `bpy.data.objects` would sort them by name
    brought = [o for o in bpy.context.scene.objects if o not in before]
    if not any(o.type == "MESH" and len(o.data.polygons) for o in brought):
        raise Stop("NOTHING_IMPORTED", "the model holds no triangle")
    if len(place.objects) + len(brought) > glb.OBJECTS_MAX:
        raise Stop("BUDGET_EXCEEDED", f"the scene holds more than {glb.OBJECTS_MAX} objects")
    triangles = scene.triangle_count([*place.objects.values(), *brought])
    if triangles > place.triangles_max:
        raise Stop("BUDGET_EXCEEDED", "the scene holds more triangles than the job may")

    if _stands_too_far(brought):
        raise Stop("BUDGET_EXCEEDED", "the model is larger, or stands further off, than can be measured")
    unreadable = _unreadable(place, [image for image in bpy.data.images if image not in images])
    if unreadable:
        report.warn(f"{unreadable} of the model's images cannot be read")
    left_out = sum(1 for o in bpy.data.objects if o not in before) - len(brought)
    if left_out:
        report.warn(f"left out, because another scene of the model holds them: {left_out} objects")

    named = {place.ids.give(o.name): o for o in brought}
    place.objects.update(named)
    report.metrics["objects"] = [{"id": one, "name": o.name, "type": o.type} for one, o in named.items()]
    report.metrics["triangles"] = scene.triangle_count(brought)
