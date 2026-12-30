# SPDX-License-Identifier: GPL-3.0-or-later
"""The commands that look at a model, or build a level, in a real Blender: the program in its sandbox, or the wheel (`support/launch.py`)."""

import json
import math
from collections.abc import Mapping
from pathlib import Path

import pytest
from ink.schema import load as load_rules
from support import launch, models
from support.folders import BUDGET, Outcome, command, document, lay_out, load

WHOLE_JOB = (
    load(),
    command("scene.describe"),
    command("asset.validate", limits={}),
    command("render.sheet", file="out/sheet.png"),
    command("export.gltf", file="out/model.glb"),
)


def run(folder: Path, inputs: Mapping[str, bytes] | bytes, *commands: Mapping[str, object], **changes: object) -> Outcome:
    given = {"a.glb": inputs} if isinstance(inputs, bytes) else inputs
    outcome = launch.run(lay_out(folder, document(given, *commands, **changes), given))
    load_rules().check(outcome.result, "result")
    assert outcome.result["blender"].startswith("5.2.")
    # the scratch folder goes, and nothing appears that was not asked for
    assert {p.name for p in outcome.folder.iterdir() if p.name.startswith((".ink", "result"))} == {"result.json"}
    return outcome


def failed(outcome: Outcome) -> tuple[int, str, str | None, str | None]:
    result = outcome.result
    assert result["outputs"] == []
    assert str(outcome.folder) not in json.dumps(result)
    return outcome.exit, result["status"], outcome.code, result["error"].get("commandId")


@pytest.fixture(scope="module")
def marker(tmp_path_factory: pytest.TempPathFactory) -> Outcome:
    return run(tmp_path_factory.mktemp("marker") / "job", models.model(models.MARKER, "mixamorig:Hips"), *WHOLE_JOB)


def test_a_model_comes_in_and_goes_out_the_same_size_the_same_way_round(marker: Outcome) -> None:
    marker.done("export-gltf")
    out = models.read((marker.folder / "out" / "model.glb").read_bytes())
    assert out.size == pytest.approx((1, 2, 3))
    assert out.volume == pytest.approx(2.5)  # 2 for the block and half for the tower, and above nothing: faces outward
    # the tower: at the back (+Y) and on the model's right (-X), its top at 3 m. A mirrored axis moves one of the two.
    assert {tuple(round(c, 4) for c in p) for p in out.points if p[2] > 2.9} == {(-0.5, 0.5, 3), (0, 0.5, 3), (-0.5, 1, 3), (0, 1, 3)}


def test_a_name_has_an_id_and_the_file_keeps_the_name(marker: Outcome) -> None:
    assert marker.done("load")["metrics"] == {"objects": [{"id": "mixamorig_Hips", "name": "mixamorig:Hips", "type": "MESH"}], "triangles": 24}
    assert models.read((marker.folder / "out" / "model.glb").read_bytes()).names == ["mixamorig:Hips"]


def test_describe_says_where_everything_is_in_blender_s_axes(marker: Outcome) -> None:
    metrics = marker.done("scene-describe")["metrics"]
    assert (metrics["sizeMetres"], metrics["triangles"]) == ([1, 2, 3], 24)
    assert metrics["objects"][0]["bounds"] == {"min": [-0.5, -1, 0], "max": [0.5, 1, 3]}


def test_a_sound_model_passes_every_check(marker: Outcome) -> None:
    names = ("loose-points", "leftover-rotation", "leftover-scale", "mirrored", "pivot", "floating-parts")
    assert marker.checks("asset-validate") == dict.fromkeys(names, "PASS")


def test_the_sheet_is_five_views_in_a_row(marker: Outcome) -> None:
    metrics = marker.done("render-sheet")["metrics"]
    assert [c["view"] for c in metrics["cells"]] == ["FRONT", "RIGHT", "BACK", "THREE_QUARTER", "FACES"]
    head = (marker.folder / "out" / "sheet.png").read_bytes()[:24]
    assert head[:8] == b"\x89PNG\r\n\x1a\n"
    assert (int.from_bytes(head[16:20]), int.from_bytes(head[20:24])) == (metrics["width"], metrics["height"]) == (1280, 256)


def cell(outcome: Outcome, view: str, file: str = "out/sheet.png") -> list[list[tuple[int, int, int]]]:
    at = next(c for one in outcome.result["commands"] for c in one["metrics"].get("cells", []) if c["view"] == view)
    return [row[at["x"] : at["x"] + at["width"]] for row in models.pixels((outcome.folder / file).read_bytes())[at["y"] : at["y"] + at["height"]]]


def outline(rows: list[list[tuple[int, int, int]]], at: float) -> tuple[int, int]:
    """Where the model begins and ends in one row of a view, `at` of the way from its top to its bottom."""
    empty = rows[0][0]
    drawn = [[x for x, p in enumerate(row) if max(abs(a - b) for a, b in zip(p, empty, strict=True)) > 40] for row in rows]
    lines = [d for d in drawn if d]
    line = lines[int(len(lines) * at)]
    return line[0], line[-1]


def test_each_view_is_from_the_side_it_says(marker: Outcome) -> None:
    # the tower is at the model's back and on its own right: on the left of a viewer who faces the front
    for view, tower in {"FRONT": "left", "RIGHT": "right", "BACK": "right"}.items():
        rows = cell(marker, view)
        (high_from, high_to), (low_from, low_to) = outline(rows, 0.2), outline(rows, 0.9)
        assert high_to - high_from < low_to - low_from
        near = {"left": abs(high_from - low_from), "right": abs(high_to - low_to)}
        assert (view, near[tower] <= 2 < near["left" if tower == "right" else "right"]) == (view, True)
    # the front is 1 m wide and the side 2
    wide = {view: (lambda ends: ends[1] - ends[0])(outline(cell(marker, view), 0.9)) for view in ("FRONT", "RIGHT")}
    assert wide["RIGHT"] == pytest.approx(2 * wide["FRONT"], abs=3)


def test_a_face_turned_inward_is_red(marker: Outcome, tmp_path: Path) -> None:
    turned = run(tmp_path / "job", models.model(models.turned_out(models.MARKER)), load(), command("render.sheet", file="out/sheet.png"))
    for outcome, stronger in ((marker, 2), (turned, 0)):
        middle = cell(outcome, "FACES")[160][100]
        assert middle.index(max(middle)) == stronger, middle


def test_nothing_of_blender_s_own_first_scene_is_there(tmp_path: Path) -> None:
    # it starts with a cube called Cube, and a second one would be called Cube.001
    outcome = run(tmp_path / "job", models.model(models.CUBE, "Cube"), load(), command("export.gltf", file="out/a.glb"))
    assert outcome.done("load")["metrics"]["objects"] == [{"id": "Cube", "name": "Cube", "type": "MESH"}]


def test_the_same_job_twice_gives_the_same_bytes(marker: Outcome, tmp_path: Path) -> None:
    again = run(tmp_path / "job", models.model(models.MARKER, "mixamorig:Hips"), *WHOLE_JOB)
    assert again.result["outputs"] == marker.result["outputs"]


def family() -> bytes:
    """A turned root with a child, a mirrored thing, and a thing far from them with our id on it."""
    glb = models.Glb()
    cube = glb.add(models.CUBE)
    half = math.sqrt(0.5)
    child = glb.node("Child", cube, translation=[0, 0, 2])
    glb.node("Root", None, rotation=[half, 0, 0, half], children=[child])
    glb.node("Mirror", cube, scale=[-1, 1, 1], translation=[1, 0, 0])
    glb.node("Far", cube, translation=[50, 0, 0], extras={"ink_id": "a1b2c3d4e5", "note": "kept"})
    return glb.bytes()


def test_the_checks_find_what_a_written_file_no_longer_shows(tmp_path: Path) -> None:
    outcome = run(
        tmp_path / "job",
        family(),
        load(),
        command("scene.describe"),
        command("asset.validate", limits={}),
        command("asset.validate", "far", objects=["Far"], limits={}),
    )
    checks = {c["id"]: c for c in outcome.done("asset-validate")["checks"]}
    assert (checks["leftover-rotation"]["result"], checks["leftover-rotation"]["value"], checks["leftover-rotation"]["object"]) == ("FAIL", 90, "Root")
    assert (checks["mirrored"]["result"], checks["mirrored"]["object"]) == ("FAIL", "Mirror")
    assert (checks["floating-parts"]["result"], checks["pivot"]["result"]) == ("WARN", "WARN")
    # one object alone is judged alone
    assert set(outcome.checks("far").values()) == {"PASS"}
    described = {o["id"]: o for o in outcome.done("scene-describe")["metrics"]["objects"]}
    assert (described["Child"]["parent"], described["Root"]["type"], described["Far"]["inkId"], described["Root"]["inkId"]) == (
        "Root",
        "EMPTY",
        "a1b2c3d4e5",
        None,
    )


def test_an_export_of_one_object_holds_that_object_and_our_id_on_it(tmp_path: Path) -> None:
    outcome = run(
        tmp_path / "job",
        family(),
        load(),
        command("render.sheet", file="out/s.png", cellPixels=64),
        command("export.gltf", file="out/far.glb", objects=["Far"]),
    )
    assert outcome.done("export-gltf")["metrics"]["triangles"] == 12
    out = models.read((outcome.folder / "out" / "far.glb").read_bytes())
    assert out.names == ["Far"]
    assert min(p[0] for p in out.points) == pytest.approx(49.5)
    nodes = out.document["nodes"]
    assert isinstance(nodes, list)
    assert nodes[0]["extras"] == {"ink_id": "a1b2c3d4e5", "note": "kept"}


def nodes_and_images(outcome: Outcome, file: str) -> tuple[list[dict[str, object]], list[object]]:
    data = (outcome.folder / file).read_bytes()
    document = json.loads(data[20 : 20 + int.from_bytes(data[12:16], "little")])
    return document["nodes"], document.get("images", [])


def test_a_child_exported_without_its_parent_stays_where_it_was(tmp_path: Path) -> None:
    outcome = run(tmp_path / "job", family(), load(), command("export.gltf", file="out/child.glb", objects=["Child"]))
    outcome.done("export-gltf")
    [node] = nodes_and_images(outcome, "out/child.glb")[0]
    # the root turns it a quarter about X: what stood 2 m above it lies 2 m below, on the ground's far side
    assert node["name"] == "Child"
    assert node["translation"] == pytest.approx([0, -2, 0], abs=1e-5)
    assert node["rotation"] == pytest.approx([math.sqrt(0.5), 0, 0, math.sqrt(0.5)], abs=1e-5)


def test_a_model_keeps_its_image_and_one_that_cannot_be_read_is_refused(tmp_path: Path) -> None:
    sound = run(tmp_path / "a", models.painted(models.png()), load(), command("export.gltf", file="out/a.glb"))
    assert sound.done("load")["warnings"] == []
    assert len(nodes_and_images(sound, "out/a.glb")[1]) == 1
    broken = run(tmp_path / "b", models.painted(b"no image"), load(), command("export.gltf", file="out/a.glb"))
    assert failed(broken) == (4, "REFUSED", "INPUT_MISMATCH", None)


def test_pictures_that_would_unpack_to_gigabytes_stop_the_job(tmp_path: Path) -> None:
    # one model is judged before Blender starts; two that fit alone and not together, by the job that opens both
    wide = run(tmp_path / "wide", models.painted(models.png(16_385, 1)), load())
    assert failed(wide) == (4, "REFUSED", "BUDGET_EXCEEDED", None)
    inputs = {f"{i}.glb": models.painted(models.png(*size)) for i, size in enumerate([(16_384, 8_193), (16_384, 8_192)])}
    outcome = run(tmp_path / "job", inputs, *(load(f"in/{name}", f"load-{name[0]}") for name in inputs))
    assert failed(outcome) == (5, "FAILED", "BUDGET_EXCEEDED", "load-1")


@pytest.mark.parametrize("placing", [{"scale": [1e30] * 3}, {"translation": [1e39, 0, 0]}], ids=["too large", "too far off"])
def test_a_model_past_all_measure_is_said_to_be(tmp_path: Path, placing: dict[str, object]) -> None:
    outcome = run(tmp_path / "job", models.model(models.CUBE, "Thing", **placing), load(), command("scene.describe"))
    assert failed(outcome) == (5, "FAILED", "BUDGET_EXCEEDED", "load")


def test_what_stands_in_another_scene_of_the_model_is_said_to_be_left_out(tmp_path: Path) -> None:
    glb = models.Glb()
    cube = glb.add(models.CUBE)
    for name in ("Shown", "Kept back"):
        glb.node(name, cube)
    outcome = run(tmp_path / "job", glb.bytes(scenes=[{"nodes": [0]}, {"nodes": [1]}]), load())
    loaded = outcome.done("load")
    assert [o["name"] for o in loaded["metrics"]["objects"]] == ["Shown"]
    assert loaded["warnings"] == ["left out, because another scene of the model holds them: 1 objects"]


def test_loose_points_are_counted(tmp_path: Path) -> None:
    glb = models.Glb()
    glb.node("Cube", glb.add(models.CUBE))
    glb.node("Dust", glb.add(models.Mesh([(0, 0, 0.5), (0, 0.2, 0.5), (0.1, 0, 0.5)], []), mode=0))
    outcome = run(tmp_path / "job", glb.bytes(), load(), command("asset.validate", limits={}), command("asset.validate", "loose", limits={"looseVertices": 3}))
    loose = outcome.done("asset-validate")["checks"][0]
    assert (loose["id"], loose["result"], loose["value"]) == ("loose-points", "WARN", 3)
    assert outcome.checks("loose")["loose-points"] == "PASS"


def test_two_files_in_one_job_keep_their_ids_apart(tmp_path: Path) -> None:
    inputs = {"a.glb": models.model(models.CUBE, "Crate"), "b.glb": models.model(models.MARKER, "crate")}
    outcome = run(tmp_path / "job", inputs, load(), load("in/b.glb", "second"), command("export.gltf", file="out/both.glb"))
    assert [o["id"] for one in ("load", "second") for o in outcome.done(one)["metrics"]["objects"]] == ["Crate", "crate-2"]
    assert outcome.done("export-gltf")["metrics"]["triangles"] == 36


NOTHING = models.pack({"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"name": "empty"}]})
POINT = (0.0, 0.0, 0.0)


@pytest.mark.parametrize(
    ("model", "commands", "code", "at"),
    [
        (b"", (command("scene.describe"),), "NOTHING_IMPORTED", "scene-describe"),
        (b"", (command("export.gltf", file="out/a.glb"),), "OBJECT_NOT_FOUND", "export-gltf"),
        (NOTHING, (load(),), "NOTHING_IMPORTED", "load"),
        (models.model(models.CUBE), (load(), command("export.gltf", file="out/a.glb", objects=["Other"])), "OBJECT_NOT_FOUND", "export-gltf"),
        # one triangle with no size: there is a mesh, and nothing of it in the picture
        (models.model(models.Mesh([POINT] * 3, [(0, 1, 2)])), (load(), command("render.sheet", file="out/a.png")), "OUTPUT_MISSING", "render-sheet"),
        # a file our own reader takes and Blender does not
        (models.pack({"asset": {"version": "3.0"}}), (load(),), "OPERATOR_ERROR", "load"),
    ],
    ids=["an empty scene described", "an empty scene exported", "a file with no mesh", "an id nobody gave", "a sheet of one colour", "a file Blender refuses"],
)
def test_nothing_is_never_a_success(tmp_path: Path, model: bytes, commands: tuple[dict[str, object], ...], code: str, at: str) -> None:
    assert failed(run(tmp_path / "job", model or {}, *commands)) == (5, "FAILED", code, at)


def test_a_command_that_fails_takes_the_whole_job_with_it(tmp_path: Path) -> None:
    outcome = run(
        tmp_path / "job",
        models.model(models.CUBE),
        load(),
        command("export.gltf", file="out/a.glb"),
        command("export.gltf", "second", file="out/b.glb", objects=["Other"]),
    )
    assert failed(outcome) == (5, "FAILED", "OBJECT_NOT_FOUND", "second")
    assert [c["status"] for c in outcome.result["commands"]] == ["DONE", "DONE", "FAILED"]
    assert (outcome.folder / "out" / "a.glb").exists()  # it is there, and the result does not count it


def test_two_models_together_past_the_budget_stop_the_job(tmp_path: Path) -> None:
    # each is within it alone, so only the count after the import can tell
    inputs = {"a.glb": models.model(models.CUBE, "One"), "b.glb": models.model(models.CUBE, "Two")}
    assert failed(run(tmp_path / "job", inputs, load(), load("in/b.glb", "second"), budget={**BUDGET, "triangles": 23})) == (
        5,
        "FAILED",
        "BUDGET_EXCEEDED",
        "second",
    )
