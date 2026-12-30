# SPDX-License-Identifier: GPL-3.0-or-later
"""`export.fbx`: one FBX of a still model, as Unity or as Unreal is said to want it.

WHICH WAY IS UP AND FORWARD IN THE ENGINE IS NOT KNOWN HERE. The two presets are what each engine's documentation and other
people's trials name, and nobody has looked at the file in the engine yet. Bringing it back into Blender cannot tell either:
its importer undoes whatever its exporter did.

UNITY: Blender's own axes for the exporter (forward -Z, up Y), the units written into the file as a scale of all.
UNREAL: forward Y, up Z, no scale: Blender's exporter then writes centimetres.
Both have the turn baked into the points, so that no part of the file is turned or scaled. That option is known to be broken
for a skeleton, so a model with one is refused.

The pictures stay out: an FBX would name their files by a path. The GLB beside it carries them.

What was written is read again from its own bytes (`fbx.py`): how many triangles, and that nothing is in it that has no
business there. `contentSha256` is the same for the same model at any hour; the file's own hash is not.
"""

import contextlib
from collections.abc import Iterator, Mapping
from typing import Any, Final

import bpy

from .. import exporting, fbx, flesh, ops, scene
from ..result import Report
from ..stop import Stop

_PRESETS: Final[Mapping[str, Mapping[str, object]]] = {
    "UNITY": {"apply_scale_options": "FBX_SCALE_ALL", "axis_forward": "-Z", "axis_up": "Y"},
    "UNREAL": {"apply_scale_options": "FBX_SCALE_NONE", "axis_forward": "Y", "axis_up": "Z"},
}


@contextlib.contextmanager
def _no_pictures(objects: Mapping[str, Any]) -> Iterator[None]:
    held = [(n, n.image) for m in exporting.materials_of(objects) if m.node_tree is not None for n in m.node_tree.nodes if n.type == "TEX_IMAGE"]
    for node, _ in held:
        node.image = None
    try:
        yield
    finally:
        for node, image in held:
            node.image = image


def _has_larger_faces(objects: Mapping[str, Any]) -> bool:
    """The exporter cuts faces up in a copy, and the copy's name goes into the file. What came from a GLB is cut already."""
    return any(len(p.vertices) > 3 for o in objects.values() if o.type == "MESH" for p in o.data.polygons)


def run(place: scene.Place, params: Mapping[str, Any], report: Report) -> None:
    flesh.still_meshes(place)
    objects = exporting.chosen(place, params, report)
    if objects is None:
        return
    objects = {one: o for one, o in objects.items() if o.type in exporting.CARRIED}
    held = scene.triangle_count(objects.values())
    exporting.select(objects)
    with exporting.staged(place, params["file"]) as path:
        with _no_pictures(objects):
            ops.call(
                "export_scene.fbx",
                bpy.ops.export_scene.fbx,
                report,
                filepath=path,
                check_existing=False,
                use_selection=True,
                object_types=set(exporting.CARRIED),
                **_PRESETS[params["preset"]],
                global_scale=1.0,
                apply_unit_scale=True,
                use_space_transform=True,
                bake_space_transform=True,
                use_mesh_modifiers=False,
                mesh_smooth_type="FACE",
                use_tspace=exporting.bends_light(objects),
                use_triangles=_has_larger_faces(objects),
                use_custom_props=True,  # what carries `ink_id`
                add_leaf_bones=False,
                bake_anim=False,
                path_mode="STRIP",
                embed_textures=False,
            )
        try:
            top = fbx.read(path)
            fbx.refuse_what_is_not_ours(top)
            written = fbx.triangles(top)
        except (OSError, fbx.NotOurs) as fault:
            raise Stop("OUTPUT_MISSING", f"the exporter wrote no FBX of ours: {fault if isinstance(fault, fbx.NotOurs) else 'none'}") from None
        if written != held or fbx.models(top) != len(objects):
            raise Stop("OUTPUT_MISSING", "the FBX does not hold what was asked for")
        report.metrics.update(triangles=written, contentSha256=fbx.content_sha256(top))
