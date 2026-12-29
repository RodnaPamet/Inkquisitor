# SPDX-License-Identifier: GPL-3.0-or-later
"""`asset.import`: brings one GLB in, gives each of its objects an id, and says which name each id stands for."""

from collections.abc import Mapping
from typing import Any

import bpy

from .. import glb, ops, scene
from ..result import Report
from ..stop import Stop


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

    # Blender says this on its own stdout alone, and goes on with a pink model
    unreadable = sum(1 for image in bpy.data.images if image not in images and image.size[0] == 0)
    if unreadable:
        report.warn(f"{unreadable} of the model's images cannot be read")

    named = {place.ids.give(o.name): o for o in brought}
    place.objects.update(named)
    report.metrics["objects"] = [{"id": one, "name": o.name, "type": o.type} for one, o in named.items()]
    report.metrics["triangles"] = scene.triangle_count(brought)
