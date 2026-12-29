# SPDX-License-Identifier: GPL-3.0-or-later
"""`render.sheet`: one picture of a model from fixed places, for a person to look at.

Five views in a row: front, right, back and three-quarter in one mid grey under a weak sun, then the three-quarter view
again with every face coloured by which way it looks, blue for outward and red for inward.
"""

from collections.abc import Mapping
from typing import Any, Final

import bpy
import numpy as np

from .. import scene, sheet
from ..result import Report
from ..stop import Stop

VIEWS: Final[Mapping[str, tuple[float, float, float]]] = {
    # where the camera stands, seen from the model; its front looks along -Y, and "right" is a viewer's right before it
    "FRONT": (0.0, -1.0, 0.0),
    "RIGHT": (1.0, 0.0, 0.0),
    "BACK": (0.0, 1.0, 0.0),
    "THREE_QUARTER": (1.0, -1.0, 0.8),
    "FACES": (1.0, -1.0, 0.8),
}
CELL_PIXELS: Final = 256
SAMPLES: Final = 8


def _grey() -> Any:
    material = bpy.data.materials.new("ink-grey")
    nodes, links = material.node_tree.nodes, material.node_tree.links
    nodes.clear()
    diffuse = nodes.new("ShaderNodeBsdfDiffuse")
    diffuse.inputs["Color"].default_value = (0.18, 0.18, 0.18, 1.0)
    links.new(diffuse.outputs[0], nodes.new("ShaderNodeOutputMaterial").inputs["Surface"])
    return material


def _by_direction() -> Any:
    material = bpy.data.materials.new("ink-faces")
    nodes, links = material.node_tree.nodes, material.node_tree.links
    nodes.clear()
    outward, inward = nodes.new("ShaderNodeEmission"), nodes.new("ShaderNodeEmission")
    outward.inputs["Color"].default_value = (0.05, 0.2, 0.8, 1.0)
    inward.inputs["Color"].default_value = (0.8, 0.05, 0.03, 1.0)
    mix = nodes.new("ShaderNodeMixShader")
    links.new(nodes.new("ShaderNodeNewGeometry").outputs["Backfacing"], mix.inputs[0])
    links.new(outward.outputs[0], mix.inputs[1])
    links.new(inward.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], nodes.new("ShaderNodeOutputMaterial").inputs["Surface"])
    return material


def run(place: scene.Place, params: Mapping[str, Any], report: Report) -> None:
    objects = scene.meshes(place.chosen(params))
    box = scene.bounds(objects.values())
    if box is None:
        raise Stop("OBJECT_NOT_FOUND", "there is nothing to draw")
    pixels = params.get("cellPixels", CELL_PIXELS)
    studio = sheet.studio(objects, pixels, params.get("samples", SAMPLES))
    radius = max(float(np.linalg.norm(box[1] - box[0])) / 2, 1e-4)
    materials = {"FACES": _by_direction()}
    grey = _grey()

    cells = []
    for view, towards in VIEWS.items():
        sheet.aim(studio.camera, (box[0] + box[1]) / 2, radius, towards)
        studio.view_layers[0].material_override = materials.get(view, grey)
        cells.append(sheet.shoot(studio, place, view, pixels, report))
    bpy.data.scenes.remove(studio)
    report.metrics.update(sheet.write(place.path(params["file"]), cells, list(VIEWS), len(VIEWS)))
