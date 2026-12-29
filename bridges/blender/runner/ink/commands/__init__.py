# SPDX-License-Identifier: GPL-3.0-or-later
"""The commands, by name. A job can ask for one of these and for nothing else."""

from collections.abc import Callable, Mapping
from typing import Any, Final

from .. import scene
from ..result import Report
from . import asset_import, asset_validate, blockout_build, export_gltf, render_sheet, scene_describe

COMMANDS: Final[Mapping[str, Callable[[scene.Place, Mapping[str, Any], Report], None]]] = {
    "scene.describe": scene_describe.run,
    "asset.import": asset_import.run,
    "asset.validate": asset_validate.run,
    "render.sheet": render_sheet.run,
    "export.gltf": export_gltf.run,
    "blockout.build": blockout_build.run,
}


def start(folder: str, scratch: str, triangles_max: int, held_bytes: int) -> scene.Place:
    scene.empty()
    return scene.Place(folder, scratch, triangles_max, held_bytes)
