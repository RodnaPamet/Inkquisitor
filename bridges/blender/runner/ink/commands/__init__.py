# SPDX-License-Identifier: GPL-3.0-or-later
"""The commands, by name. A job can ask for one of these and for nothing else."""

from collections.abc import Callable, Mapping
from typing import Any, Final

from .. import scene
from ..result import Report
from . import (
    asset_import,
    asset_validate,
    blockout_build,
    export_fbx,
    export_gltf,
    material_assign_maps,
    mesh_clean,
    mesh_collision,
    mesh_lods,
    render_sheet,
    scene_describe,
    transform_normalise,
    uv_auto,
)

COMMANDS: Final[Mapping[str, Callable[[scene.Place, Mapping[str, Any], Report], None]]] = {
    "scene.describe": scene_describe.run,
    "asset.import": asset_import.run,
    "asset.validate": asset_validate.run,
    "render.sheet": render_sheet.run,
    "export.gltf": export_gltf.run,
    "blockout.build": blockout_build.run,
    "transform.normalise": transform_normalise.run,
    "mesh.clean": mesh_clean.run,
    "uv.auto": uv_auto.run,
    "material.assign_maps": material_assign_maps.run,
    "mesh.lods": mesh_lods.run,
    "mesh.collision": mesh_collision.run,
    "export.fbx": export_fbx.run,
}


def start(folder: str, scratch: str, triangles_max: int, held_bytes: int) -> scene.Place:
    scene.empty()
    return scene.Place(folder, scratch, triangles_max, held_bytes)
