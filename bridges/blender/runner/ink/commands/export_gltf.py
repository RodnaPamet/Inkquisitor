# SPDX-License-Identifier: GPL-3.0-or-later
"""`export.gltf`: one GLB of the objects asked for. No compression, no camera, no lamp and no animation.

With a `level` it writes one version of the model that `mesh.lods` made: 0 is the model itself, its collision shapes with
it. A level that was not made leaves no file, and the command says so: `written` is false, and why.

With `names` the parts, materials and pictures are called what the job says. A WebP picture is written as a PNG: engines
read PNG and JPEG alone. A model with a picture of normals is written with its tangents.

The exporter says FINISHED over an empty selection too, and writes a file of 132 bytes. So the selection is read back
before, and the triangles in the file are counted after.
"""

from collections.abc import Mapping
from typing import Any

import bpy

from .. import exporting, glb, ops, scene
from ..result import Report
from ..stop import Stop


def _no_webp(objects: Mapping[str, Any]) -> None:
    """The exporter goes by the ending of a picture's path when it has one, and turns bytes of another kind into that."""
    for material in exporting.materials_of(objects):
        for node in material.node_tree.nodes if material.node_tree is not None else ():
            image = node.image if node.type == "TEX_IMAGE" else None
            if image is not None and image.packed_file is not None and bytes(image.packed_file.data[8:12]) == b"WEBP":
                image.filepath_raw = "//picture.png"


def run(place: scene.Place, params: Mapping[str, Any], report: Report) -> None:
    objects = exporting.chosen(place, params, report)
    if objects is None:
        return
    held = scene.triangle_count(objects.values())
    exporting.select(objects)
    _no_webp(objects)
    with exporting.staged(place, params["file"]) as path:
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
            export_tangents=exporting.bends_light(objects),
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
