# SPDX-License-Identifier: GPL-3.0-or-later
"""Pictures for a person to look at: a scene of its own round what is shown, one picture after another, one sheet.

Cycles, on the processor: EEVEE and Workbench end the whole process where there is no graphics library, and nothing here
could catch that.
"""

import math
import os
from collections.abc import Mapping, Sequence
from typing import Any, Final

import bpy
import numpy as np
from mathutils import Vector
from numpy.typing import NDArray

from . import ops, scene
from .result import Report
from .stop import Stop

FLAT_WITHIN: Final = 4 / 255
"""Two pixels no further apart than this look the same."""


def studio(objects: Mapping[str, Any], pixels: int, samples: int) -> Any:
    """A scene of its own round the same objects, so that nothing of it is ever exported."""
    made = bpy.data.scenes.new("ink-sheet")
    for o in objects.values():
        made.collection.objects.link(o)
    made.render.engine = "CYCLES"
    made.cycles.device = "CPU"
    made.cycles.samples = samples
    made.cycles.seed = 0
    made.cycles.use_adaptive_sampling = False
    made.cycles.use_denoising = False
    made.render.resolution_x = made.render.resolution_y = pixels
    made.render.resolution_percentage = 100
    made.render.image_settings.file_format = "PNG"
    made.render.image_settings.color_mode = "RGB"
    made.view_settings.view_transform = "Standard"

    made.world = bpy.data.worlds.new("ink-sheet")
    made.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.4, 0.4, 0.4, 1.0)
    sun = bpy.data.objects.new("ink-sun", bpy.data.lights.new("ink-sun", "SUN"))
    sun.data.energy = 2.5
    sun.rotation_euler = (math.radians(40), math.radians(15), math.radians(25))
    made.collection.objects.link(sun)
    made.camera = bpy.data.objects.new("ink-camera", bpy.data.cameras.new("ink-camera"))
    made.camera.data.type = "ORTHO"
    made.collection.objects.link(made.camera)
    return made


def aim(camera: Any, centre: scene.Floats, radius: float, towards: tuple[float, float, float]) -> None:
    out = Vector(towards).normalized()
    camera.location = Vector(centre) + out * radius * 3
    camera.rotation_euler = (-out).to_track_quat("-Z", "Y").to_euler()
    camera.data.ortho_scale = radius * 2.1
    camera.data.clip_start = radius * 0.01
    camera.data.clip_end = radius * 6


def shoot(made: Any, place: scene.Place, name: str, pixels: int, report: Report) -> NDArray[np.float32]:
    made.render.filepath = os.path.join(place.scratch, f"{name}.png")
    ops.call("render.render", bpy.ops.render.render, report, write_still=True, scene=made.name)
    image = bpy.data.images.load(made.render.filepath)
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


def write(path: str, cells: Sequence[NDArray[np.float32]], views: Sequence[str], columns: int) -> dict[str, object]:
    """The pictures side by side, the first at the top left, and where each one is. Rows of pixels run upwards."""
    if all(is_flat(cell) for cell in cells):
        raise Stop("OUTPUT_MISSING", "the sheet is one flat colour")
    pixels, across = cells[0].shape[0], min(columns, len(cells))
    down = math.ceil(len(cells) / across)
    whole = np.zeros((down * pixels, across * pixels, 4), dtype=np.float32)
    whole[:, :, 3] = 1.0
    placed = []
    for index, (cell, view) in enumerate(zip(cells, views, strict=True)):
        x, y = index % across * pixels, index // across * pixels
        whole[whole.shape[0] - y - pixels : whole.shape[0] - y, x : x + pixels] = cell
        placed.append({"view": view, "x": x, "y": y, "width": pixels, "height": pixels})
    image = bpy.data.images.new("ink-sheet", width=whole.shape[1], height=whole.shape[0], alpha=False)
    image.pixels.foreach_set(whole.ravel())
    image.file_format = "PNG"
    image.save(filepath=path)
    bpy.data.images.remove(image)
    return {"width": whole.shape[1], "height": whole.shape[0], "cells": placed}
