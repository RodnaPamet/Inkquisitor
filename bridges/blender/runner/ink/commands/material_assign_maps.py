# SPDX-License-Identifier: GPL-3.0-or-later
"""`material.assign_maps`: one new material over every part that is seen, from up to three pictures.

The packed picture is glTF's own: how much light a corner gets in red, how rough in green, how metallic in blue. The colour is
read as a colour (sRGB) and the two others as plain figures: read as colours they come out wrong, and nobody is told. The
normal picture has its green pointing up, as glTF has it.
"""

import os
from collections.abc import Mapping
from typing import Any, Final

import bpy

from .. import flesh, pictures, scene
from ..result import Report
from ..stop import Stop

_OCCLUSION_GROUP: Final = "glTF Material Output"
"""The exporter looks for a group of this name: Blender's own material has no place for occlusion."""


def _open(place: scene.Place, file: str, colour: bool) -> Any:
    path = place.path(file)
    with open(path, "rb") as f:
        size = pictures.size_of(f.read(pictures.HEAD_BYTES))
    place.take_pictures([size] if size else [])
    image = bpy.data.images.load(path, check_existing=False)
    image.colorspace_settings.name = "sRGB" if colour else "Non-Color"
    image.name = os.path.splitext(os.path.basename(file))[0]
    if size is None or tuple(image.size) != size:
        raise Stop("INPUT_MISMATCH", "a picture that cannot be read")
    image.pack()
    image.buffers_free()
    return image


def _occlusion() -> Any:
    group = bpy.data.node_groups.get(_OCCLUSION_GROUP) or bpy.data.node_groups.new(_OCCLUSION_GROUP, "ShaderNodeTree")
    if not len(group.interface.items_tree):
        group.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
        group.nodes.new("NodeGroupInput")
    return group


def _material(place: scene.Place, params: Mapping[str, Any]) -> Any:
    material = bpy.data.materials.new("Prepared")
    nodes, links = material.node_tree.nodes, material.node_tree.links
    surface = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")

    def picture(key: str) -> Any:
        node = nodes.new("ShaderNodeTexImage")
        node.image = _open(place, params[key], key == "baseColour")
        return node

    if "baseColour" in params:
        links.new(picture("baseColour").outputs["Color"], surface.inputs["Base Color"])
    if "normal" in params:
        bent = nodes.new("ShaderNodeNormalMap")
        links.new(picture("normal").outputs["Color"], bent.inputs["Color"])
        links.new(bent.outputs["Normal"], surface.inputs["Normal"])
    if "packed" in params:
        apart = nodes.new("ShaderNodeSeparateColor")
        links.new(picture("packed").outputs["Color"], apart.inputs["Color"])
        links.new(apart.outputs["Green"], surface.inputs["Roughness"])
        links.new(apart.outputs["Blue"], surface.inputs["Metallic"])
        shade = nodes.new("ShaderNodeGroup")
        shade.node_tree = _occlusion()
        links.new(apart.outputs["Red"], shade.inputs["Occlusion"])
    return material


def run(place: scene.Place, params: Mapping[str, Any], report: Report) -> None:
    parts = flesh.shown(flesh.still_meshes(place))
    bare = sum(1 for o in parts.values() if not o.data.uv_layers)
    if bare:
        raise Stop("OBJECT_NOT_FOUND", f"{bare} parts have no UVs to lay a picture on")
    material = _material(place, params)
    for o in parts.values():
        o.data.materials.clear()
        o.data.materials.append(material)
        o.data.polygons.foreach_set("material_index", [0] * len(o.data.polygons))
        o.data.update()
    report.metrics.update(parts=len(parts), pictures=len(params))
