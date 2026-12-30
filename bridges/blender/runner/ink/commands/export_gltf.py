# SPDX-License-Identifier: GPL-3.0-or-later
"""`export.gltf`: one GLB of the objects asked for. No compression, no camera, no lamp and no animation.

With a `level` it writes one version of the model that `mesh.lods` made: 0 is the model itself, its collision shapes with
it. A level that was not made leaves no file, and the command says so: `written` is false, and why.

A model with a picture of normals is written with its tangents: an engine that works them out by its own way bends the light.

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


def _bends_light(objects: Mapping[str, Any]) -> bool:
    materials = {m for o in objects.values() if o.type == "MESH" for m in o.data.materials if m is not None and m.node_tree is not None}
    return any(n.type == "NORMAL_MAP" for m in materials for n in m.node_tree.nodes)


def run(place: scene.Place, params: Mapping[str, Any], report: Report) -> None:
    level = place.levels[params["level"] - 1] if params.get("level") else None
    report.metrics["written"] = level is None or level.why_not is None
    if level is not None and level.why_not is not None:
        report.metrics["reason"] = level.why_not
        report.left_out.append(params["file"])
        return
    objects = place.chosen(params) if level is None else level.objects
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
        export_tangents=_bends_light(objects),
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
