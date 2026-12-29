# SPDX-License-Identifier: GPL-3.0-or-later
"""`export.gltf`: one GLB of the objects asked for. No compression, no camera, no lamp and no animation.

The exporter says FINISHED over an empty selection too, and writes a file of 132 bytes. So the selection is read back
before, and the triangles in the file are counted after.
"""

from collections.abc import Mapping
from typing import Any

import bpy

from .. import glb, ops, scene
from ..result import Report
from ..stop import Stop


def _select(objects: Mapping[str, Any]) -> None:
    layer = bpy.context.view_layer
    for o in layer.objects:
        o.select_set(False)
    for o in objects.values():
        o.select_set(True)
    layer.objects.active = next(iter(objects.values()))
    if {o for o in layer.objects if o.select_get()} != set(objects.values()):
        raise Stop("OBJECT_NOT_FOUND", "not every object asked for can be selected")


def run(place: scene.Place, params: Mapping[str, Any], report: Report) -> None:
    objects = place.chosen(params)
    held = scene.triangle_count(objects.values())
    if held == 0:
        raise Stop("OBJECT_NOT_FOUND", "there is no triangle to export")
    if bpy.data.actions:
        report.warn("the model's animation is left out")
    _select(objects)
    path = place.path(params["file"])
    ops.call(
        "export_scene.gltf",
        bpy.ops.export_scene.gltf,
        report,
        filepath=path,
        check_existing=False,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_extras=True,  # what carries `ink_id`
        export_animations=False,
        export_cameras=False,
        export_lights=False,
        export_draco_mesh_compression_enable=False,
        export_meshopt_compression_enable=False,
        export_use_gltfpack=False,
    )
    try:
        written = glb.triangles(glb.read_json(path))
    except (OSError, glb.NotGlb):
        raise Stop("OUTPUT_MISSING", "the exporter wrote no GLB") from None
    if written == 0:
        raise Stop("OUTPUT_MISSING", "the exported file holds no triangle")
    if written != held:
        report.warn(f"the scene holds {held} triangles and the file {written}")
    report.metrics["triangles"] = written
