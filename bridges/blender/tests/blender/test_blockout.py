# SPDX-License-Identifier: GPL-3.0-or-later
"""`blockout.build` in a real Blender, and what a second Blender reads out of the file it saved."""

import math
from collections.abc import Mapping
from pathlib import Path
from typing import Any, cast

import pytest
from ink import shapes
from support import launch, levels, models
from support.folders import Outcome, command, document, lay_out

DESCRIBE = command("scene.describe", "look", file="in/level.blend")


def run(folder: Path, *commands: Mapping[str, object], blend: bytes | None = None) -> Outcome:
    given = {} if blend is None else {"level.blend": blend}
    outcome = launch.run(lay_out(folder, document(given, *commands), given))
    assert "Traceback" not in outcome.said
    return outcome


def saved(outcome: Outcome) -> bytes:
    outcome.done("build")
    return (outcome.folder / "out" / "level.blend").read_bytes()


def described(folder: Path, blend: bytes) -> list[dict[str, Any]]:
    found: list[dict[str, Any]] = run(folder, DESCRIBE, blend=blend).done("look")["metrics"]["objects"]
    return found


def by_id(objects: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    named = [o for o in objects if o["inkId"]]
    assert len({o["inkId"] for o in named}) == len(named)
    return {o["inkId"]: o for o in named}


def edited(folder: Path, blend: bytes, script: str) -> bytes:
    """The file after somebody worked in it."""
    folder.mkdir()
    (folder / "level.blend").write_bytes(blend)
    launch.scripted(folder, f"bpy.ops.wm.open_mainfile(filepath=HERE + '/level.blend')\nD = bpy.data\n{script}\nbpy.ops.wm.save_mainfile()")
    return (folder / "level.blend").read_bytes()


def assert_stands(there: Mapping[str, Any], asked: Mapping[str, Any]) -> None:
    assert there["base"] == pytest.approx(asked["position"], abs=1e-3)
    turn, want = there["rotation"], asked["rotation"]
    apart = 2 * math.degrees(math.acos(min(1.0, abs(sum(turn[k] * want[k] for k in "xyzw")))))
    assert apart < 0.1
    assert (there["size"] is None) == (asked["size"] is None)
    if asked["size"] is not None:
        assert there["size"] == pytest.approx(asked["size"], abs=1e-3)
        assert there["scale"] == pytest.approx([1, 1, 1])


@pytest.fixture(scope="module")
def first(tmp_path_factory: pytest.TempPathFactory) -> Outcome:
    return run(tmp_path_factory.mktemp("first") / "job", levels.build(levels.level()))


def test_a_second_blender_reads_every_thing_once_where_it_was_asked_for(first: Outcome, tmp_path: Path) -> None:
    there = by_id(described(tmp_path / "job", saved(first)))
    asked = {p["inkId"]: p for p in levels.level()}
    assert set(there) == set(asked)
    for one, place in asked.items():
        assert_stands(there[one], place)
        assert (there[one]["kind"], there[one]["name"]) == (place["kind"], place["name"])
        assert there[one]["type"] == ("MESH" if place["size"] else "EMPTY")


def test_the_block_that_has_no_mirror_image_has_its_three_ends_where_they_belong(first: Outcome) -> None:
    """(2, 0, 3) of our frame, turned by +30 degrees. Read out of the GLB, which has our axes, and laid into Blender's."""
    points = models.read((first.folder / "out" / "level.glb").read_bytes()).points
    cos, sin = math.cos(math.radians(30)), math.sin(math.radians(30))
    for name, (x, y, z) in shapes.MARKER_ENDS.items():
        # the corners of that end, a quarter of a metre round its middle
        across = {"left": ((0, 1, 0), (0, 0, 1)), "top": ((1, 0, 0), (0, 1, 0)), "front": ((1, 0, 0), (0, 0, 1))}[name]
        for a in (-0.25, 0.25):
            for b in (-0.25, 0.25):
                px, py, pz = (v + a * across[0][i] + b * across[1][i] for i, v in enumerate((x, y, z)))
                at = (2 + px * cos - py * sin, -3 + px * sin + py * cos, pz)
                assert any(p == pytest.approx(at, abs=1e-3) for p in points), name


def test_the_glb_says_whose_each_thing_is(first: Outcome) -> None:
    document = models.read((first.folder / "out" / "level.glb").read_bytes()).document
    nodes: Any = document["nodes"]
    said = {n["extras"]["ink_id"]: (n["extras"]["ink_kind"], n["extras"]["ink_layout_sha256"], "mesh" in n) for n in nodes}
    assert said == {p["inkId"]: (p["kind"], levels.LAYOUT, p["size"] is not None) for p in levels.level()}
    materials: Any = document["materials"]
    assert {m["name"] for m in materials} == {"INK_FLOOR", "INK_WALL", "INK_THING", "INK_MARKER"}


def test_the_sheet_shows_the_level_from_above_and_from_each_viewpoint(first: Outcome) -> None:
    sheet = first.done("build")["metrics"]["sheet"]
    assert [c["view"] for c in sheet["cells"]] == ["TOP", "viewone00000", "viewtwo00000"]
    assert (sheet["width"], sheet["height"]) == (3 * 64, 64)


def test_only_what_is_named_changes(first: Outcome, tmp_path: Path) -> None:
    places = levels.level()
    before = by_id(described(tmp_path / "before", saved(first)))
    larger = [{**p, "size": [2, 1.5, 1]} if p["name"] == "BOX_crate" else p for p in places]
    again = run(tmp_path / "job", levels.build(levels.kept(larger, "crate"), earlier="in/level.blend", layoutSha256="2" * 64), blend=saved(first))
    assert {k: again.done("build")["metrics"][k] for k in ("created", "updated", "kept", "removed", "released")} == {
        "created": 0,
        "updated": 1,
        "kept": 10,
        "removed": 0,
        "released": 0,
    }
    after = by_id(described(tmp_path / "after", saved(again)))
    assert {one for one in after if after[one] != before[one]} == {"crate0000000"}
    assert after["crate0000000"]["size"] == pytest.approx([2, 1.5, 1])


def test_a_thing_that_is_not_asked_for_any_more_goes_and_a_new_one_comes(first: Outcome, tmp_path: Path) -> None:
    places = [p for p in levels.kept(levels.level()) if p["name"] != "BOX_crate"]
    again = run(tmp_path / "job", levels.build([*places, levels.place("urn", "CYLINDER", (1, 1, 0), (1, 1, 1))], earlier="in/level.blend"), blend=saved(first))
    there = by_id(described(tmp_path / "after", saved(again)))
    assert ("crate0000000" in there, "urn000000000" in there) == (False, True)


AT_WORK = """
crate = D.objects['BOX_crate']
crate.location.x += 0.5
lamp = D.objects.new('My lamp', D.lights.new('My lamp', 'POINT'))
lamp.location = (1, 2, 3)
mesh = D.meshes.new('My rock')
mesh.from_pydata([(0, 0, 0), (1, 0, 0), (0, 1, 0), (0, 0, 1)], [], [(0, 2, 1), (0, 1, 3), (1, 2, 3), (2, 0, 3)])
rock = D.objects.new('My rock', mesh)
flag = D.objects.new('My flag', mesh)
flag.parent = D.objects['CYLINDER_barrel']
flag.location = (0, 0, 2)
for o in (lamp, rock, flag):
    bpy.context.scene.collection.objects.link(o)
copy = D.objects['RAMP_ramp'].copy()
copy.location = (0, 0, 5)
bpy.context.scene.collection.objects.link(copy)
"""


def test_the_author_s_own_things_stay_whatever_becomes_of_ours(first: Outcome, tmp_path: Path) -> None:
    worked = edited(tmp_path / "edit", saved(first), AT_WORK)
    before = described(tmp_path / "before", worked)
    crate = by_id(before)["crate0000000"]
    assert crate["base"] == pytest.approx([-2.5, 1, 0])
    copy = next(o for o in before if o["copyOf"])
    assert (copy["copyOf"], copy["inkId"], copy["name"]) == ("ramp00000000", None, "RAMP_ramp.001")

    # the crate is put back, the barrel goes with the flag still on it, and the stairs are let go
    places = [p for p in levels.kept(levels.level(), "crate") if p["kind"] not in ("CYLINDER", "STAIRS")]
    again = run(tmp_path / "job", levels.build(places, earlier="in/level.blend", release=["stairs000000"]), blend=worked)
    after = described(tmp_path / "after", saved(again))
    assert by_id(after)["crate0000000"]["base"] == pytest.approx([-3, 1, 0])
    named = {o["name"]: o for o in after}
    for own in ("My lamp", "My rock", "My flag", "RAMP_ramp.001"):
        was = next(o for o in before if o["name"] == own)
        assert {k: named[own][k] for k in ("base", "rotation", "size", "type")} == {k: was[k] for k in ("base", "rotation", "size", "type")}
        assert (named[own]["inkId"], named[own]["copyOf"]) == (None, None)
    assert "CYLINDER_barrel" not in named
    assert named["STAIRS_stairs"]["inkId"] is None
    # and none of it is in the files the level goes out in
    assert not {"My lamp", "My rock", "My flag", "RAMP_ramp.001"} & set(models.read((again.folder / "out" / "level.glb").read_bytes()).names)


def test_what_is_hidden_or_moved_inside_itself_is_still_seen_where_it_is(first: Outcome, tmp_path: Path) -> None:
    script = """
hidden = D.objects['BOX_crate']
hidden.location.z = 4
hidden.rotation_mode, hidden.rotation_euler = 'XYZ', (0, 0, 1)
hidden.hide_set(True)
hidden.hide_viewport = True
away = D.collections.new('away')
bpy.context.scene.collection.children.link(away)
ramp = D.objects['RAMP_ramp']
D.collections['INK_Greybox'].objects.unlink(ramp)
away.objects.link(ramp)
ramp.location.x = 7
ramp.rotation_mode, ramp.rotation_euler = 'XYZ', (0, 0, 1)
bpy.context.view_layer.layer_collection.children['away'].exclude = True
for v in D.objects['CYLINDER_barrel'].data.vertices:
    v.co.x += 1
D.objects['STAIRS_stairs'].scale.y = 2
"""
    there = by_id(described(tmp_path / "job", edited(tmp_path / "edit", saved(first), script)))
    assert there["crate0000000"]["base"] == pytest.approx([-3, 1, 4])
    assert there["ramp00000000"]["base"] == pytest.approx([7, 2, 0])
    for one in ("crate0000000", "ramp00000000"):
        assert there[one]["rotation"] == pytest.approx({"x": 0, "y": 0, "z": math.sin(0.5), "w": math.cos(0.5)}, abs=1e-5)
    assert there["barrel000000"]["base"] == pytest.approx([1, -1, 0])
    assert there["stairs000000"]["size"] == pytest.approx([1, 4, 1])


def test_what_was_made_other_by_hand_comes_back_whole(first: Outcome, tmp_path: Path) -> None:
    script = """
D.objects['STAIRS_stairs'].scale.y = 2
for v in D.objects['CYLINDER_barrel'].data.vertices:
    v.co.x += 1
"""
    blend = edited(tmp_path / "edit", saved(first), script)
    again = run(tmp_path / "job", levels.build(levels.kept(levels.level(), "stairs", "barrel"), earlier="in/level.blend"), blend=blend)
    there = by_id(described(tmp_path / "after", saved(again)))
    for place in levels.level():
        assert_stands(there[place["inkId"]], place)


def test_what_was_stretched_mirrored_or_moved_inside_itself_and_kept_is_in_the_model_as_it_stands(first: Outcome, tmp_path: Path) -> None:
    script = """
D.objects['BOX_crate'].scale = (2, 1, 1)
D.objects['STAIRS_stairs'].scale.x = -1
for v in D.objects['CYLINDER_barrel'].data.vertices:
    v.co.x += 1
D.objects['RAMP_ramp'].scale.z = 0
D.objects['VIEWPOINT_viewone'].scale = (3, 3, 3)
"""
    blend = edited(tmp_path / "edit", saved(first), script)
    again = run(tmp_path / "job", levels.build(levels.kept(levels.level()), earlier="in/level.blend"), blend=blend)
    there = by_id(described(tmp_path / "after", saved(again)))
    before, model = (models.read((o.folder / "out" / "level.glb").read_bytes()) for o in (first, again))
    nodes, meshes, boxes = cast(tuple[Any, Any, Any], tuple(model.document[k] for k in ("nodes", "meshes", "accessors")))
    assert there["crate0000000"]["size"] == pytest.approx([2, 1.5, 1]), "it stays stretched in the scene"
    for node in nodes:
        stands = there[node["extras"]["ink_id"]]
        x, y, z = node.get("translation", (0, 0, 0))
        assert (x, -z, y) == pytest.approx(stands["base"], abs=1e-3)
        qx, qy, qz, qw = node.get("rotation", (0, 0, 0, 1))
        assert abs(sum(a * b for a, b in zip((qx, -qz, qy, qw), (stands["rotation"][k] for k in "xyzw"), strict=True))) == pytest.approx(1, abs=1e-5)
        if "mesh" in node:
            box = boxes[meshes[node["mesh"]]["primitives"][0]["attributes"]["POSITION"]]
            assert [low + high for low, high in zip(box["min"], box["max"], strict=True)] == pytest.approx([0, stands["size"][2], 0], abs=1e-3)
            assert [high - low for low, high in zip(box["min"], box["max"], strict=True)] == pytest.approx([stands["size"][i] for i in (0, 2, 1)], abs=1e-3)
            assert box["min"][1] == pytest.approx(0, abs=1e-4)
    # the crate is twice what it was and the ramp is nothing; what was mirrored still shows its outside
    assert model.volume == pytest.approx(before.volume + 1.5 - 0.5, rel=1e-4)


def test_a_thing_to_keep_that_is_not_there_stops_the_job(first: Outcome, tmp_path: Path) -> None:
    blend = edited(tmp_path / "edit", saved(first), "D.objects.remove(D.objects['BOX_crate'])")
    assert run(tmp_path / "job", levels.build(levels.kept(levels.level()), earlier="in/level.blend"), blend=blend).code == "OBJECT_NOT_FOUND"
