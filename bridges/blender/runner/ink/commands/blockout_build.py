# SPDX-License-Identifier: GPL-3.0-or-later
"""`blockout.build`: a grey level from a list of places, as a `.blend`, a GLB and a contact sheet.

Every thing on the list becomes one object of the collection `INK_Greybox`: a shape with its origin in the middle of its
base, at its true size and a scale of 1, or, for a marker, an empty with its type in its name. It carries `ink_id`, what
kind it is, and the hash of the layout it was last built from. Those go into the GLB too.

OVER AN EARLIER FILE only what the caller asks for is touched. A place that says `keep` stays exactly as it is in the
file. A thing of ours that is not on the list is taken out, unless its id is in `release`: then it stays, without the id,
and is the author's from there on. So are copies somebody made of our things. An object with no id of ours is never read
for more than its place in the list of objects, and never changed: one that hangs on a thing we take out stays where it
stands.

THE FILE IS SAVED FIRST. The GLB and the pictures are made of the open scene afterwards, once everything that is not ours
is out of it and our own greys are on our things, so a picture that an author hung on a wall is never opened.

THE SHEET: the level from above without its walls, then what is seen from each VIEWPOINT. Markers are empties and show in
no picture, so for the sheet alone each gets a pin that points to its front.
"""

import math
from collections.abc import Mapping
from typing import Any, Final

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from numpy.typing import NDArray

from .. import ops, scene, shapes, sheet
from ..job import SHAPES
from ..result import Report
from ..stop import Stop
from . import export_gltf

COLLECTION: Final = "INK_Greybox"
CELL_PIXELS: Final = 384
SAMPLES: Final = 16
VIEWPOINTS_MAX: Final = 8
"""Views from inside the level that one sheet holds. The rest are counted."""
COLUMNS: Final = 3
EYE_METRES: Final = 1.6
LENS_DEGREES: Final = 80
SAME_METRES, SAME_TURN = 1e-4, 1e-5

GREYS: Final[Mapping[str, float]] = {"FLOOR": 0.30, "WALL": 0.50, "THING": 0.12, "MARKER": 0.85}
# A flat arrow on the ground that points along -Y, and a mast over its tail, for a marker in the sheet.
_PIN: Final[shapes.Shape] = (
    [(-0.3, 0.3, 0.02), (0.3, 0.3, 0.02), (0.0, -0.5, 0.02), (0.0, 0.2, 1.6)],
    [(0, 2, 1), (0, 1, 3), (1, 2, 3), (2, 0, 3)],
)


def _grey(tone: str) -> Any:
    material = bpy.data.materials.new(f"INK_{tone}")
    material.use_backface_culling = True  # the GLB says one-sided
    material.diffuse_color = (*(GREYS[tone],) * 3, 1.0)
    nodes, links = material.node_tree.nodes, material.node_tree.links
    nodes.clear()
    surface = nodes.new("ShaderNodeBsdfPrincipled")
    surface.inputs["Base Color"].default_value = (*(GREYS[tone],) * 3, 1.0)
    surface.inputs["Roughness"].default_value = 1.0
    links.new(surface.outputs[0], nodes.new("ShaderNodeOutputMaterial").inputs["Surface"])
    return material


def _of_tone(tone: str) -> Any:
    """The grey the file has already, or a new one."""
    return bpy.data.materials.get(f"INK_{tone}") or _grey(tone)


def _mesh(name: str, shape: shapes.Shape, material: Any) -> Any:
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(shape[0], [], shape[1])
    mesh.materials.append(material)
    mesh.update()
    return mesh


def _collection() -> Any:
    found = bpy.data.collections.get(COLLECTION) or bpy.data.collections.new(COLLECTION)
    if not any(found in s.collection.children_recursive for s in bpy.data.scenes):
        bpy.context.scene.collection.children.link(found)
    return found


def _stand(o: Any, place: Mapping[str, Any]) -> None:
    turn = place["rotation"]
    matrix = Matrix.LocRotScale(Vector(place["position"]), Quaternion((turn["w"], turn["x"], turn["y"], turn["z"])).normalized(), None)
    if o.parent is None:
        o.matrix_basis = matrix
    else:  # it hangs on something: where it stands is what counts
        o.matrix_basis = (scene.world(o.parent) @ o.matrix_parent_inverse).inverted_safe() @ matrix


def _is_as_asked(o: Any, place: Mapping[str, Any]) -> bool:
    """Whether its shape can stay: the same kind and size, with its origin where a shape of ours has it."""
    now = scene.standing(o)
    if o.get(scene.INK_KIND) != place["kind"] or now.size is None or np.abs(now.size - place["size"]).max() > SAME_METRES:
        return False
    matrix = np.array(scene.world(o), dtype=np.float64)
    unscaled = np.abs(np.linalg.norm(matrix[:3, :3], axis=0) - 1).max() <= SAME_TURN
    return bool(unscaled and np.abs(now.position - matrix[:3, 3]).max() <= SAME_METRES)


def _release(o: Any) -> None:
    for key in (scene.INK_ID, scene.INK_KIND, scene.INK_LAYOUT):
        if key in o:
            del o[key]


def _take_out(o: Any) -> None:
    for child in o.children:
        stands = scene.world(child).copy()
        child.parent = None
        child.matrix_basis = stands
    data = o.data
    bpy.data.objects.remove(o, do_unlink=True)
    if isinstance(data, bpy.types.Mesh) and data.users == 0:
        bpy.data.meshes.remove(data)


def _build(place: Mapping[str, Any], old: Any | None, home: Any, layout: str) -> Any:
    is_shape = place["kind"] in SHAPES
    if old is not None and (old.type == "MESH") != is_shape:
        _take_out(old)
        old = None
    if is_shape:
        if old is None:
            o = bpy.data.objects.new(place["name"], _mesh(place["name"], shapes.of(place["kind"], place["size"]), _of_tone(place["tone"])))
        else:
            o = old
            if not _is_as_asked(o, place):
                before, o.data = o.data, _mesh(place["name"], shapes.of(place["kind"], place["size"]), _of_tone(place["tone"]))
                if before.users == 0:
                    bpy.data.meshes.remove(before)
    else:
        o = old or bpy.data.objects.new(place["name"], None)
        o.empty_display_type, o.empty_display_size = "ARROWS", 0.5
    if old is None:
        home.objects.link(o)
    elif o.get(scene.INK_KIND) != place["kind"]:
        o.name = place["name"]
    o[scene.INK_ID], o[scene.INK_KIND], o[scene.INK_LAYOUT] = place["inkId"], place["kind"], layout
    _stand(o, place)
    return o


def _clear_for_export(things: Mapping[str, Any], tones: Mapping[str, str]) -> None:
    """Leaves nothing in memory but our things, in our greys, each standing alone. The file is saved already.

    One that somebody stretched, mirrored or moved off its origin gets what they made of it into its points, so that
    every thing in the GLB has a scale of 1 and its origin in the middle of its base.
    """
    stands = {one: (scene.world(o).copy(), scene.standing(o)) for one, o in things.items()}
    keep = set(things.values())
    for o in list(bpy.data.objects):
        if o not in keep:
            bpy.data.objects.remove(o, do_unlink=True)
    for material in [m for m in bpy.data.materials if m.name.startswith("INK_")]:
        bpy.data.materials.remove(material)
    greys = {tone: _grey(tone) for tone in GREYS}
    home = bpy.data.collections.new("ink-export")
    bpy.context.scene.collection.children.link(home)
    for one, o in things.items():
        for holder in list(o.users_collection):
            holder.objects.unlink(o)
        home.objects.link(o)
        o.parent = None
        o.constraints.clear()
        o.animation_data_clear()
        o.modifiers.clear()
        stood, now = stands[one]
        x, y, z, w = now.rotation
        o.matrix_basis = Matrix.LocRotScale(Vector(now.position), Quaternion((w, x, y, z)), None)
        shaped = o.matrix_basis.inverted() @ stood
        o.hide_viewport = o.hide_render = o.hide_select = False
        o.hide_set(False)
        if o.type == "MESH":
            if o.data.users > 1:
                o.data = o.data.copy()
            if o.data.shape_keys:
                o.shape_key_clear()
            if np.abs(np.array(shaped) - np.eye(4)).max() > SAME_TURN:
                o.data.transform(shaped)
                if shaped.determinant() < 0:
                    o.data.flip_normals()
            o.data.materials.clear()
            o.data.materials.append(greys[tones[one]])
            o.data.polygons.foreach_set("material_index", [0] * len(o.data.polygons))
    bpy.context.view_layer.update()


def _look_from(studio: Any, stands: Any) -> None:
    """From the eyes of somebody who stands there, along their front."""
    turn = stands.to_quaternion().to_matrix()
    across, back, up = turn.col[0], turn.col[1], turn.col[2]
    matrix = Matrix((-across, up, back)).transposed().to_4x4()
    matrix.translation = stands.translation + up * EYE_METRES
    studio.camera.matrix_basis = matrix
    studio.camera.data.type, studio.camera.data.angle = "PERSP", math.radians(LENS_DEGREES)
    studio.camera.data.clip_start, studio.camera.data.clip_end = 0.05, 20_000


def _pictures(place: scene.Place, things: Mapping[str, Any], asked: Mapping[str, Mapping[str, Any]], params: Mapping[str, Any], report: Report) -> None:
    meshes = {one: o for one, o in things.items() if o.type == "MESH"}
    walls = [o for one, o in meshes.items() if asked[one]["tone"] == "WALL"]
    pixels = params.get("cellPixels", CELL_PIXELS)
    studio = sheet.studio(meshes, pixels, params.get("samples", SAMPLES))
    pins = {}
    grey = _grey("MARKER")
    for one, o in things.items():
        if o.type != "MESH":
            pins[one] = bpy.data.objects.new("ink-pin", _mesh("ink-pin", _PIN, grey))
            pins[one].matrix_basis = scene.world(o)
            studio.collection.objects.link(pins[one])

    box = scene.bounds(o for o in meshes.values() if o not in walls) or scene.bounds(meshes.values())
    if box is None:
        raise Stop("OBJECT_NOT_FOUND", "there is nothing to draw")
    viewpoints = [one for one, p in asked.items() if p["kind"] == "VIEWPOINT" and one in things]
    cells: list[NDArray[np.float32]] = []
    named: list[str] = []
    for wall in walls:
        wall.hide_render = True
    sheet.aim(studio.camera, (box[0] + box[1]) / 2, max(float(np.linalg.norm(box[1] - box[0])) / 2, 1e-4), (0.0, 0.0, 1.0))
    studio.camera.rotation_euler = (0.0, 0.0, 0.0)  # +Y at the top, as the plan on the Layout tab has it
    cells.append(sheet.shoot(studio, place, "TOP", pixels, report))
    named.append("TOP")
    for wall in walls:
        wall.hide_render = False
    for one in viewpoints[:VIEWPOINTS_MAX]:
        _look_from(studio, scene.world(things[one]))
        pins[one].hide_render = True  # nobody sees the pin they stand on
        cells.append(sheet.shoot(studio, place, f"VIEW-{len(named)}", pixels, report))
        pins[one].hide_render = False
        named.append(one)
    if len(viewpoints) > VIEWPOINTS_MAX:
        report.warn(f"{len(viewpoints) - VIEWPOINTS_MAX} viewpoints are in no picture")
    report.metrics["sheet"] = sheet.write(place.path(params["sheet"]), cells, named, COLUMNS)


def run(place: scene.Place, params: Mapping[str, Any], report: Report) -> None:
    asked: Mapping[str, Mapping[str, Any]] = {p["inkId"]: p for p in params["places"]}
    if "earlier" in params:
        scene.open_blend(place, params["earlier"], report)
    else:
        bpy.context.scene.name = "Greybox"
    home = _collection()
    found, copies = scene.ours()
    for o in copies:
        _release(o)
    for one in params["release"]:
        if one not in found:
            raise Stop("OBJECT_NOT_FOUND", "a thing to be let go is not in the file")
        _release(found.pop(one))
    removed = [one for one in found if one not in asked]
    for one in removed:
        _take_out(found.pop(one))

    things: dict[str, Any] = {}
    counted = {"created": 0, "updated": 0, "kept": 0}
    for one, wanted in asked.items():
        old = found.get(one)
        if wanted["keep"]:
            if old is None or (old.type == "MESH") != (wanted["kind"] in SHAPES):
                raise Stop("OBJECT_NOT_FOUND", "a thing to be kept is not in the file")
            things[one] = old
            counted["kept"] += 1
            continue
        things[one] = _build(wanted, old, home, params["layoutSha256"])
        counted["created" if old is None else "updated"] += 1
    bpy.context.view_layer.update()
    ops.call(
        "wm.save_as_mainfile",
        bpy.ops.wm.save_as_mainfile,
        report,
        filepath=place.path(params["blend"]),
        check_existing=False,
        compress=True,
        relative_remap=False,  # the file goes back to where it came from, so what it says of other files stays as it is
        copy=True,
    )
    report.metrics.update(counted, removed=len(removed), released=len(params["release"]) + len(copies))

    _clear_for_export(things, {one: p["tone"] for one, p in asked.items()})
    place.objects = {place.ids.give(one): o for one, o in things.items()}
    export_gltf.run(place, {"file": params["glb"]}, report)
    _pictures(place, things, asked, params, report)
