# SPDX-License-Identifier: GPL-3.0-or-later
"""`render.sheet`: one picture of a model from fixed places, for a person to look at.

Five views in a row: front, right, back and three-quarter in one mid grey under a weak sun, then the three-quarter view
again with every face coloured by which way it looks, blue for outward and red for inward. Cycles, on the processor:
EEVEE and Workbench end the whole process where there is no graphics library, and nothing here could catch that.
"""

import math
import os
from collections.abc import Mapping
from typing import Any, Final

import bpy
import numpy as np
from mathutils import Vector
from numpy.typing import NDArray

from .. import ops, scene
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
FLAT_WITHIN: Final = 4 / 255
"""Two pixels no further apart than this look the same."""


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


def _studio(objects: Mapping[str, Any], pixels: int, samples: int) -> Any:
    """A scene of its own round the same objects, so that nothing of it is ever exported."""
    studio = bpy.data.scenes.new("ink-sheet")
    for o in objects.values():
        studio.collection.objects.link(o)
    studio.render.engine = "CYCLES"
    studio.cycles.device = "CPU"
    studio.cycles.samples = samples
    studio.cycles.seed = 0
    studio.cycles.use_adaptive_sampling = False
    studio.cycles.use_denoising = False
    studio.render.resolution_x = studio.render.resolution_y = pixels
    studio.render.resolution_percentage = 100
    studio.render.image_settings.file_format = "PNG"
    studio.render.image_settings.color_mode = "RGB"
    studio.view_settings.view_transform = "Standard"

    studio.world = bpy.data.worlds.new("ink-sheet")
    studio.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.4, 0.4, 0.4, 1.0)
    sun = bpy.data.objects.new("ink-sun", bpy.data.lights.new("ink-sun", "SUN"))
    sun.data.energy = 2.5
    sun.rotation_euler = (math.radians(40), math.radians(15), math.radians(25))
    studio.collection.objects.link(sun)
    studio.camera = bpy.data.objects.new("ink-camera", bpy.data.cameras.new("ink-camera"))
    studio.camera.data.type = "ORTHO"
    studio.collection.objects.link(studio.camera)
    return studio


def _aim(camera: Any, centre: scene.Floats, radius: float, towards: tuple[float, float, float]) -> None:
    out = Vector(towards).normalized()
    camera.location = Vector(centre) + out * radius * 3
    camera.rotation_euler = (-out).to_track_quat("-Z", "Y").to_euler()
    camera.data.ortho_scale = radius * 2.1
    camera.data.clip_start = radius * 0.01
    camera.data.clip_end = radius * 6


def _pixels(path: str, pixels: int) -> NDArray[np.float32]:
    image = bpy.data.images.load(path)
    try:
        if tuple(image.size) != (pixels, pixels):
            raise Stop("OUTPUT_MISSING", "a view was not drawn")
        out = np.empty(pixels * pixels * 4, dtype=np.float32)
        image.pixels.foreach_get(out)
        return out.reshape(pixels, pixels, 4)
    finally:
        bpy.data.images.remove(image)


def is_flat(sheet: NDArray[np.float32]) -> bool:
    """One colour all over: nothing was in front of any camera."""
    colours = sheet.reshape(-1, sheet.shape[-1])
    return bool(np.all(colours.max(axis=0) - colours.min(axis=0) <= FLAT_WITHIN))


def run(place: scene.Place, params: Mapping[str, Any], report: Report) -> None:
    objects = scene.meshes(place.chosen(params))
    box = scene.bounds(objects.values())
    if box is None:
        raise Stop("OBJECT_NOT_FOUND", "there is nothing to draw")
    pixels = params.get("cellPixels", CELL_PIXELS)
    studio = _studio(objects, pixels, params.get("samples", SAMPLES))
    radius = max(float(np.linalg.norm(box[1] - box[0])) / 2, 1e-4)
    materials = {"FACES": _by_direction()}
    grey = _grey()

    cells = []
    for view, towards in VIEWS.items():
        _aim(studio.camera, (box[0] + box[1]) / 2, radius, towards)
        studio.view_layers[0].material_override = materials.get(view, grey)
        studio.render.filepath = os.path.join(place.scratch, f"{view}.png")
        ops.call("render.render", bpy.ops.render.render, report, write_still=True, scene=studio.name)
        cells.append(_pixels(studio.render.filepath, pixels))
    bpy.data.scenes.remove(studio)

    row = np.concatenate(cells, axis=1)
    if is_flat(row):
        raise Stop("OUTPUT_MISSING", "the sheet is one flat colour")
    sheet = bpy.data.images.new("ink-sheet", width=row.shape[1], height=row.shape[0], alpha=False)
    sheet.pixels.foreach_set(row.ravel())
    sheet.file_format = "PNG"
    sheet.save(filepath=place.path(params["file"]))
    bpy.data.images.remove(sheet)
    report.metrics["width"], report.metrics["height"] = row.shape[1], row.shape[0]
    report.metrics["cells"] = [{"view": view, "x": i * pixels, "y": 0, "width": pixels, "height": pixels} for i, view in enumerate(VIEWS)]
