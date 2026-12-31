# SPDX-License-Identifier: GPL-3.0-or-later
"""The shape to bump into, the names, and the two FBX files, in a real Blender. What was written is read here from its bytes.

NOTHING HERE KNOWS AN ENGINE. These tests hold what is in a file: its figures, its unit and the axes it says it has. Which way
the model stands once Unity or Unreal has read that is seen there, and nowhere else.
"""

import json
import math
import re
import struct
from collections.abc import Mapping
from pathlib import Path

import pytest
from ink.schema import load as load_rules
from support import launch, models
from support.folders import Outcome, command, document, lay_out, load

NORMALISE = command("transform.normalise", pivot="BASE_CENTRE")
CONVEX = command("mesh.collision", shape="CONVEX")
NAMES = {"mesh": "SM_OldMill", "material": "M_OldMill", "texture": "T_OldMill"}


def glb(level: int = 0, **more: object) -> dict[str, object]:
    return command("export.gltf", f"glb-{level}", file=f"out/{level}.glb", level=level, names=NAMES, **more)


def fbx(preset: str, level: int = 0) -> dict[str, object]:
    return command("export.fbx", f"{preset}-{level}", file=f"out/{preset}-{level}.fbx", preset=preset, level=level, names=NAMES)


def run(folder: Path, model: bytes | Mapping[str, bytes], *commands: Mapping[str, object]) -> Outcome:
    given = {"a.glb": model} if isinstance(model, bytes) else model
    outcome = launch.run(lay_out(folder, document(given, load(), *commands), given))
    load_rules().check(outcome.result, "result")
    return outcome


def of_glb(outcome: Outcome, level: int = 0) -> dict[str, models.Read]:
    """Each part of the file alone, by its name."""
    outcome.done(f"glb-{level}")
    whole = models.read((outcome.folder / "out" / f"{level}.glb").read_bytes())
    document_ = whole.document
    nodes, meshes, accessors = (document_[k] for k in ("nodes", "meshes", "accessors"))
    assert isinstance(nodes, list)
    assert isinstance(meshes, list)
    assert isinstance(accessors, list)
    parts, at, turn = {}, 0, 0
    for node in nodes:
        primitives = meshes[node["mesh"]]["primitives"] if "mesh" in node else []
        points = sum(accessors[p["attributes"]["POSITION"]]["count"] for p in primitives)
        triangles = sum(accessors[p["indices"]]["count"] for p in primitives) // 3
        own = [(a - at, b - at, c - at) for a, b, c in whole.triangles[turn : turn + triangles]]
        parts[node["name"]] = models.Read([node["name"]], whole.points[at : at + points], own, {})
        at, turn = at + points, turn + triangles
    return parts


def of_fbx(outcome: Outcome, preset: str, level: int = 0) -> models.Fbx:
    outcome.done(f"{preset}-{level}")
    return models.read_fbx(str(outcome.folder / "out" / f"{preset}-{level}.fbx"))


def outside(shape: models.Read) -> float:
    """How far the furthest of its own points lies outside one of its faces, as a part of its size."""
    furthest = 0.0
    for t in shape.triangles:
        a, b, c = (shape.points[i] for i in t)
        u, v = ([q[i] - a[i] for i in range(3)] for q in (b, c))
        n = (u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])
        long = math.hypot(*n)
        furthest = max(furthest, *(sum(n[i] * (p[i] - a[i]) for i in range(3)) / long for p in shape.points))
    return furthest / max(shape.size)


def open_edges(shape: models.Read) -> int:
    first: dict[tuple[float, ...], int] = {}
    at = [first.setdefault(p, i) for i, p in enumerate(shape.points)]
    seen = [(at[t[i]], at[t[(i + 1) % 3]]) for t in shape.triangles for i in range(3)]
    return sum(1 for a, b in seen if seen.count((b, a)) != 1)


def ball(side: int, radius: float = 0.5) -> models.Mesh:
    rings = [
        [(radius * math.sin(u) * math.cos(v), radius * math.sin(u) * math.sin(v), radius - radius * math.cos(u)) for v in turns(side)] for u in between(side)
    ]
    points: list[models.Point] = [(0, 0, 0), *(p for ring in rings for p in ring), (0, 0, 2 * radius)]
    last = len(points) - 1

    def at(i: int, j: int) -> int:
        return 1 + i * side + j % side

    triangles = [t for j in range(side) for t in ((0, at(0, j + 1), at(0, j)), (last, at(side - 2, j), at(side - 2, j + 1)))]
    triangles += [
        t for i in range(side - 2) for j in range(side) for t in ((at(i, j), at(i, j + 1), at(i + 1, j + 1)), (at(i, j), at(i + 1, j + 1), at(i + 1, j)))
    ]
    return models.Mesh(points, triangles)


def turns(side: int) -> list[float]:
    return [2 * math.pi * j / side for j in range(side)]


def between(side: int) -> list[float]:
    return [math.pi * i / side for i in range(1, side)]


@pytest.fixture(scope="module")
def marker(tmp_path_factory: pytest.TempPathFactory) -> Outcome:
    model = models.model(models.MARKER, "Cube.001", translation=[5, 0, -4])
    return run(tmp_path_factory.mktemp("marker") / "job", model, NORMALISE, CONVEX, glb(), fbx("UNITY"), fbx("UNREAL"))


def test_the_marker_has_a_hull_that_is_closed_and_convex_and_as_large_as_it_is(marker: Outcome) -> None:
    parts = of_glb(marker)
    assert set(parts) == {"SM_OldMill", "UCX_SM_OldMill_00"}
    model, shape = parts["SM_OldMill"], parts["UCX_SM_OldMill_00"]
    assert model.size == shape.size == pytest.approx((1, 2, 3))
    assert model.volume == pytest.approx(2.5)
    assert 2.5 < shape.volume < 6
    assert open_edges(shape) == 0
    assert outside(shape) < 1e-6
    assert marker.done("mesh-collision")["metrics"] == {"shape": "CONVEX", "triangles": len(shape.triangles), "points": 11, "replaced": 0}


@pytest.mark.parametrize(("preset", "unit", "up", "front"), [("UNITY", 1.0, (1, 1), (2, 1)), ("UNREAL", 0.01, (2, 1), (1, -1))])
def test_an_fbx_holds_the_model_of_the_glb(marker: Outcome, preset: str, unit: float, up: tuple[int, int], front: tuple[int, int]) -> None:
    read, parts = of_fbx(marker, preset), of_glb(marker)
    assert (read.unit_metres, read.up, read.front) == (unit, up, front)
    assert set(read.names) == set(read.meshes) == set(parts)
    # what a reader that knows no units would take it for: metres for Unity, centimetres for Unreal
    assert max(read.raw_size) == pytest.approx(3 / unit)
    for name, part in read.parts.items():
        assert len(part.triangles) == len(parts[name].triangles)
        assert part.volume == pytest.approx(parts[name].volume, rel=1e-5)
        # told by the axes the file says it has, every point stands where the GLB has it: the tower, and on its own side
        told = {(x, -z, y) if preset == "UNITY" else (x, y, z) for x, y, z in part.points}
        assert {tuple(round(c, 4) + 0.0 for c in p) for p in told} == {tuple(round(c, 4) + 0.0 for c in p) for p in parts[name].points}


def test_the_same_model_an_hour_later_is_another_file_with_the_same_content(marker: Outcome, tmp_path: Path) -> None:
    model = models.model(models.MARKER, "Cube.001", translation=[5, 0, -4])
    again = run(tmp_path / "job", model, NORMALISE, CONVEX, glb(), fbx("UNITY"), fbx("UNREAL"))
    first, second = ({o["file"]: o["sha256"] for o in o_.result["outputs"]} for o_ in (marker, again))
    assert first["out/0.glb"] == second["out/0.glb"]
    for preset in ("UNITY", "UNREAL"):
        one, two = (o.done(f"{preset}-0")["metrics"]["contentSha256"] for o in (marker, again))
        assert one == two
    assert marker.done("UNITY-0")["metrics"]["contentSha256"] != marker.done("UNREAL-0")["metrics"]["contentSha256"]


def test_no_folder_of_ours_and_no_picture_stands_in_an_fbx(tmp_path: Path) -> None:
    outcome = run(tmp_path / "job", models.painted(models.png()), fbx("UNREAL"), glb())
    data = (outcome.folder / "out" / "UNREAL-0.fbx").read_bytes()
    assert b"Texture" not in data
    assert b"Video" not in data
    assert str(tmp_path).encode() not in data
    assert b"/job" not in data
    assert of_fbx(outcome, "UNREAL").materials == ["M_OldMill"]
    # the GLB that is written after it has its picture still
    whole = models.read((outcome.folder / "out" / "0.glb").read_bytes()).document
    assert [[one["name"] for one in found] for found in (whole["images"], whole["materials"]) if isinstance(found, list)] == [["T_OldMill_01"], ["M_OldMill"]]


def test_a_round_model_gets_a_shape_an_engine_takes(tmp_path: Path) -> None:
    outcome = run(tmp_path / "job", models.model(ball(24)), CONVEX, glb())
    parts = of_glb(outcome)
    model, shape = parts["SM_OldMill"], parts["UCX_SM_OldMill_00"]
    assert len(model.triangles) == 24 * 2 * 23
    assert 60 < len(shape.triangles) <= 124
    assert len(set(shape.points)) <= 64
    assert open_edges(shape) == 0
    assert outside(shape) < 1e-4
    assert model.volume < shape.volume < 1.5 * model.volume
    # nothing of the model sticks out of it
    for t in shape.triangles:
        a, b, c = (shape.points[i] for i in t)
        u, v = ([q[i] - a[i] for i in range(3)] for q in (b, c))
        n = (u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])
        assert max(sum(n[i] * (p[i] - a[i]) for i in range(3)) / math.hypot(*n) for p in model.points) < 1e-4


def rounded(size: tuple[float, float, float], radius: float, turn: float, steps: int = 6) -> models.Mesh:
    """The corners of a box with rounded edges, turned a little about two axes: six sides of many points almost in one plane."""
    points: list[models.Point] = []
    for i in range(8):
        signs = [1 if i >> k & 1 else -1 for k in range(3)]
        for a, b in ((math.pi / 2 * j / steps, math.pi / 2 * k / steps) for j in range(steps + 1) for k in range(steps + 1)):
            on = (math.cos(a) * math.cos(b), math.sin(a) * math.cos(b), math.sin(b))
            x, y, z = (signs[k] * (size[k] / 2 - radius + radius * on[k]) for k in range(3))
            x, y = x * math.cos(turn) - y * math.sin(turn), x * math.sin(turn) + y * math.cos(turn)
            points.append((x, y * math.cos(turn) - z * math.sin(turn), y * math.sin(turn) + z * math.cos(turn)))
    return models.Mesh(points, [(i, i + 1, i + 2) for i in range(len(points) - 2)])


@pytest.mark.parametrize(("size", "radius"), [((1.0, 1.0, 1.0), 0.02), ((0.4, 0.4, 4.0), 0.05), ((1.0, 1.0, 1.0), 0.002)])
def test_a_crate_with_rounded_edges_gets_a_hull_however_it_is_turned(tmp_path: Path, size: tuple[float, float, float], radius: float) -> None:
    given = {f"{i}.glb": models.model(rounded(size, radius, 0.1 + i * 0.37)) for i in range(6)}
    for name, model in given.items():
        outcome = run(tmp_path / name, model, CONVEX, glb())
        assert outcome.done("mesh-collision")["metrics"]["shape"] == "CONVEX"
        shape = of_glb(outcome)["UCX_SM_OldMill_00"]
        assert len(shape.triangles) <= 124
        assert open_edges(shape) == 0
        assert outside(shape) < 1e-4
        assert shape.volume < 1.2 * math.prod(size)


def test_a_box_and_a_flat_model(tmp_path: Path) -> None:
    box = of_glb(run(tmp_path / "a", models.model(models.MARKER), command("mesh.collision", shape="BOX"), glb()))["UCX_SM_OldMill_00"]
    assert len(box.triangles) == 12
    assert box.size == pytest.approx((1, 2, 3))
    assert box.volume == pytest.approx(6)
    sheet = models.Mesh([(0, 0, 0), (2, 0, 0), (2, 0, 1), (0, 0, 1)], [(0, 1, 2), (0, 2, 3)])
    flat = run(tmp_path / "b", models.model(sheet), CONVEX, glb())
    assert flat.done("mesh-collision")["metrics"]["shape"] == "BOX"
    shape = of_glb(flat)["UCX_SM_OldMill_00"]
    assert shape.size == pytest.approx((2, 0.002, 1), rel=1e-3)
    assert open_edges(shape) == 0


def test_the_shapes_a_model_brought_are_replaced_and_otherwise_kept(tmp_path: Path) -> None:
    made = models.Glb()
    cube = made.add(models.CUBE)
    made.node("Crate", cube)
    made.node("Lid", cube, translation=[0, 1, 0])
    made.node("UCX_Lid_01", cube, translation=[0, 1, 0])
    made.node("UBX_Crate", cube)
    made.node("SOCKET_Top", None, translation=[0, 2, 0])
    kept = run(tmp_path / "a", made.bytes(), glb(), fbx("UNREAL"))
    # each stays with the part it was made for, whatever it was called
    assert set(of_glb(kept)) == {"SM_OldMill", "SM_OldMill_02", "UCX_SM_OldMill_02_00", "UCX_SM_OldMill_00", "SOCKET_Top"}
    assert set(of_fbx(kept, "UNREAL").names) == set(of_glb(kept))
    replaced = run(tmp_path / "b", made.bytes(), CONVEX, glb())
    assert replaced.done("mesh-collision")["metrics"]["replaced"] == 2
    parts = of_glb(replaced)
    assert set(parts) == {"SM_OldMill", "SM_OldMill_02", "UCX_SM_OldMill_00", "SOCKET_Top"}
    assert parts["UCX_SM_OldMill_00"].size == pytest.approx((1, 1, 2))


def test_each_version_of_a_model_is_named_for_its_distance(tmp_path: Path) -> None:
    lods = command("mesh.lods", ratios=[0.5, 0.25])
    exports = [e for level in range(3) for e in (glb(level), fbx("UNITY", level), fbx("UNREAL", level))]
    # two things in the file have the names ours would get
    model = models.Glb()
    model.node("SM_OldMill_LOD1", model.add(ball(16)))
    model.node("SM_OldMill_LOD0", None)
    refused = run(tmp_path / "a", model.bytes(), lods, glb(1))
    assert refused.done("glb-1")["metrics"] == {"written": False, "reason": "HAS_LEVELS"}
    model.nodes[0]["name"] = "Ball"
    outcome = run(tmp_path / "b", model.bytes(), lods, CONVEX, *exports)
    for level in range(3):
        found = of_glb(outcome, level)
        assert "SM_OldMill_LOD" + str(level) in found
        assert ("UCX_SM_OldMill_LOD0_00" in found) == (level == 0)
        for preset in ("UNITY", "UNREAL"):
            read = of_fbx(outcome, preset, level)
            assert {n: len(p.triangles) for n, p in read.parts.items()} == {n: len(p.triangles) for n, p in found.items() if p.triangles}


def test_the_smaller_versions_a_model_brought_stay_versions_of_one_part(tmp_path: Path) -> None:
    model = models.Glb()
    for name, side in (("Mill_LOD0", 12), ("Mill_LOD1", 8), ("Wheel", 6), ("Mill_LOD01", 6)):
        model.node(name, model.add(ball(side)))
    outcome = run(tmp_path / "job", model.bytes(), command("mesh.lods", ratios=[0.5]), CONVEX, glb(), fbx("UNITY"), fbx("UNREAL"))
    # under numbers of their own an engine would show all of them at once
    names = {"SM_OldMill_LOD0", "SM_OldMill_LOD1", "SM_OldMill_02", "SM_OldMill_03_LOD1", "UCX_SM_OldMill_LOD0_00"}
    found = of_glb(outcome)
    assert set(found) == names == set(of_fbx(outcome, "UNITY").names) == set(of_fbx(outcome, "UNREAL").names)
    assert [len(found[n].triangles) for n in ("SM_OldMill_LOD0", "SM_OldMill_LOD1")] == [12 * 2 * 11, 8 * 2 * 7]


def test_a_camera_and_a_lamp_stay_out_and_no_name_of_the_file_comes_in(tmp_path: Path) -> None:
    model = models.Glb()
    crate = model.node("Crate", model.add(models.CUBE), translation=[1, 0, 0])
    model.node("The camera", camera=0, translation=[0, 5, 0], children=[crate])
    model.node("The lamp", extensions={"KHR_lights_punctual": {"light": 0}})
    model.node("Where it stood", None)
    model.node("SOCKET_Top", None)
    given = model.bytes(
        cameras=[{"type": "perspective", "perspective": {"yfov": 1, "znear": 0.1}}],
        extensionsUsed=["KHR_lights_punctual"],
        extensions={"KHR_lights_punctual": {"lights": [{"type": "point"}]}},
    )
    outcome = run(tmp_path / "job", given, glb(), fbx("UNITY"), fbx("UNREAL"))
    names = {"SM_OldMill", "SM_OldMill_EXTRA_01", "SOCKET_Top"}
    assert set(of_glb(outcome)) == names
    for preset in ("UNITY", "UNREAL"):
        read = of_fbx(outcome, preset)
        assert set(read.names) == names
        assert read.parts["SM_OldMill"].size == pytest.approx((1, 1, 1))


def test_a_key_that_ends_as_a_level_does_gives_every_file_of_the_job_one_name(tmp_path: Path) -> None:
    # `wall_lod1` is a key an asset may have: its part is no first level of anything, in the GLB or in an FBX after it
    called = {"mesh": "SM_Wall_Lod1", "material": "M_Wall_Lod1", "texture": "T_Wall_Lod1"}
    made = models.Glb()
    cube = made.add(models.CUBE)
    made.node("Wall", cube)
    made.node("Gate", cube, translation=[2, 0, 0])
    made.node("UCX_Wall_00", cube)
    exports = [
        command("export.gltf", "0", file="out/0.glb", names=called),
        command("export.fbx", "1", file="out/1.fbx", preset="UNITY", names=called),
        command("export.gltf", "2", file="out/2.glb", names=called),
        command("export.fbx", "3", file="out/3.fbx", preset="UNREAL", names=called),
    ]
    outcome = run(tmp_path / "job", made.bytes(), *exports)
    names = {"SM_Wall_Lod1_LOD0", "SM_Wall_Lod1_02", "UCX_SM_Wall_Lod1_LOD0_00"}
    for i in (0, 2):
        outcome.done(f"{i}")
        assert set(models.read((outcome.folder / "out" / f"{i}.glb").read_bytes()).names) == names
    for i in (1, 3):
        outcome.done(f"{i}")
        assert set(models.read_fbx(str(outcome.folder / "out" / f"{i}.fbx")).names) == names


def test_what_a_shape_or_a_line_wears_is_called_by_the_job_too(tmp_path: Path) -> None:
    made = models.Glb()
    cube = made.add(models.CUBE)
    corners = made._accessor(struct.pack("<16f", *[0, 0, 1, 0, 0, 1, 1, 1] * 2), 5126, 8, "VEC2")
    for material in (0, 1):
        made.meshes.append({"name": "Zq9 mesh", "primitives": [{"attributes": {"POSITION": 0, "TEXCOORD_0": corners}, "indices": 1, "material": material}]})
    made.meshes.append({"name": "Zq9 lines", "primitives": [{"attributes": {"POSITION": 0}, "mode": 1, "material": 2}]})
    made.node("Zq9 crate", cube + 1)
    made.node("UCX_Zq9 crate_00", cube + 2)
    made.node("Zq9 wire", cube + 3)
    made.node("SOCKET_Zq9", cube + 3)
    image = models.png()
    made._accessor(image, 5121, len(image), "SCALAR")
    made.accessors.pop()  # an image is a view and no accessor
    pictures = [{"name": f"Zq9 picture {i}", "bufferView": len(made.views) - 1, "mimeType": "image/png"} for i in range(2)]
    materials = [
        {"name": f"Zq9 {worn}", **({} if i == 2 else {"pbrMetallicRoughness": {"baseColorTexture": {"index": i}}})}
        for i, worn in enumerate(("paint", "padding", "copper"))
    ]
    given = made.bytes(images=pictures, textures=[{"name": "Zq9 texture", "source": 0}, {"source": 1}], materials=materials)
    outcome = run(tmp_path / "job", given, glb(), fbx("UNITY"), fbx("UNREAL"))
    whole = models.read((outcome.folder / "out" / "0.glb").read_bytes()).document
    named = {kind: [one.get("name") for one in found] for kind in ("materials", "images", "meshes") if isinstance(found := whole.get(kind), list)}
    # the part's own first, whatever else the file holds; a line has no surface, and a GLB leaves it out with what it wears
    assert named == {"materials": ["M_OldMill", "M_OldMill_02"], "images": ["T_OldMill_01", "T_OldMill_02"], "meshes": ["SM_OldMill", "UCX_SM_OldMill_00"]}
    for preset in ("UNITY", "UNREAL"):
        read = of_fbx(outcome, preset)
        assert sorted(read.materials) == ["M_OldMill", "M_OldMill_02", "M_OldMill_03"]
        assert sorted(read.meshes) == ["SM_OldMill", "SM_OldMill_EXTRA_01", "SOCKET_Zq9", "UCX_SM_OldMill_00"]
    # nothing in a file is called what the model's own file called it, but the place an engine goes by
    for output in outcome.result["outputs"]:
        found = {text.decode() for text in re.findall(rb"Zq9[ A-Za-z0-9_]*", (outcome.folder / output["file"]).read_bytes())}
        assert found == {"Zq9"}, output["file"]


def test_a_mast_gets_a_box_however_thin_it_is(tmp_path: Path) -> None:
    for i, (thick, long) in enumerate(((1e-4, 10.0), (0.005, 10.0), (0.03, 3.0))):
        outcome = run(tmp_path / str(i), models.model(models.box((0, 0, 0), (thick, thick, long))), CONVEX, glb())
        metrics = outcome.done("mesh-collision")["metrics"]
        shape = of_glb(outcome)["UCX_SM_OldMill_00"]
        # round one that is a thousandth as thick as it is long, the box has that much depth; a thicker one has its own hull
        assert (metrics["shape"], metrics["triangles"]) == ("BOX" if thick / long < 1e-3 else "CONVEX", 12)
        assert shape.size == pytest.approx((max(thick, long / 1000), max(thick, long / 1000), long), rel=1e-3)
        assert open_edges(shape) == 0
        assert outside(shape) < 1e-6


def test_an_fbx_of_ours_comes_back_in_and_another_does_not(marker: Outcome, tmp_path: Path) -> None:
    for preset in ("UNITY", "UNREAL"):
        data = (marker.folder / "out" / f"{preset}-0.fbx").read_bytes()
        given = {"m.fbx": data}
        job = document(given, load("in/m.fbx"), command("scene.describe"))
        back = launch.run(lay_out(tmp_path / preset, job, given))
        seen = back.done("load")["metrics"]
        assert {o["name"] for o in seen["objects"]} == {"SM_OldMill", "UCX_SM_OldMill_00"}
        written = marker.done(f"{preset}-0")["metrics"]
        assert (seen["triangles"], seen["contentSha256"]) == (written["triangles"], written["contentSha256"])
        # its size, and not which way it stands: Blender's importer undoes what its exporter did
        assert back.done("scene-describe")["metrics"]["sizeMetres"] == pytest.approx([1, 2, 3], abs=1e-3)
    # And what no export of ours wrote is refused before Blender's importer is asked: one in text, one of another version of
    # the format, half of ours, and a GLB under the name of one.
    newer = bytearray(data)
    struct.pack_into("<I", newer, 23, 7500)
    text = b"; FBX 7.4.0 project file\nFBXHeaderExtension:  {\n FBXHeaderVersion: 1003\n FBXVersion: 7400\n}\n" + b" " * 64
    for i, other in enumerate((text, bytes(newer), data[: len(data) // 2], models.model(models.CUBE))):
        given = {"m.fbx": other}
        refused = launch.run(lay_out(tmp_path / f"other-{i}", document(given, load("in/m.fbx"), command("scene.describe")), given))
        assert (refused.exit, refused.code, refused.result["commands"]) == (4, "INPUT_MISMATCH", []), i


def test_a_model_with_bones_gets_neither(tmp_path: Path) -> None:
    for i, step in enumerate((CONVEX, fbx("UNITY"))):
        outcome = run(tmp_path / str(i), models.rigged(), step)
        assert (outcome.exit, outcome.code) == (5, "RIGGED_MODEL")


def webps(tmp_path: Path, count: int = 1) -> list[bytes]:
    """WebP pictures of Blender's own making, no two alike."""
    folder = tmp_path / "make"
    folder.mkdir()
    launch.scripted(
        folder,
        f"for n in range({count}):\n"
        "    i = bpy.data.images.new('w', 4, 4)\n    i.pixels = [v for p in range(16) for v in (p / 15, n / 2, 1 - p / 15, 1)]\n"
        "    i.file_format = 'WEBP'\n    i.filepath_raw = HERE + f'/w{n}.webp'\n    i.save(quality=100)",
    )
    made = [(folder / f"w{n}.webp").read_bytes() for n in range(count)]
    assert all(one[8:12] == b"WEBP" for one in made)
    assert len(set(made)) == count
    return made


def images_of(outcome: Outcome) -> list[str]:
    outcome.done("glb-0")
    found = models.read((outcome.folder / "out" / "0.glb").read_bytes()).document["images"]
    assert isinstance(found, list)
    assert {one["mimeType"] for one in found} == {"image/png"}
    return [one["name"] for one in found]


def test_a_webp_picture_is_named_by_the_job_s_rule_as_a_png_one_is(tmp_path: Path) -> None:
    colour, glow = webps(tmp_path, 2)
    outcome = run(tmp_path / "job", models.painted(colour, "image/webp", glow), glb())
    assert sorted(images_of(outcome)) == ["T_OldMill_01", "T_OldMill_02"]
    # and where the job gives no names, each keeps its own: none takes a name of ours, and no two take one name
    own = command("export.gltf", "glb-0", file="out/0.glb")
    for i, (called, written) in enumerate(
        [
            (["Rust", "Ember"], ["Ember", "Rust"]),
            (["dir/Rust.webp", "dir\\Rust.webp"], ["dir_Rust", "dir_Rust-2"]),
            (["Same.a", "Same.b"], ["Same", "Same-2"]),
        ]
    ):
        outcome = run(tmp_path / f"own-{i}", models.painted(colour, "image/webp", glow, called), own)
        assert sorted(images_of(outcome)) == written, called


def test_a_webp_picture_is_written_as_a_png(tmp_path: Path) -> None:
    [webp] = webps(tmp_path)
    outcome = run(tmp_path / "job", models.painted(webp, "image/webp"), glb())
    outcome.done("glb-0")
    data = (outcome.folder / "out" / "0.glb").read_bytes()
    length = int.from_bytes(data[12:16], "little")
    written = json.loads(data[20 : 20 + length])
    [image] = written["images"]
    assert image["mimeType"] == "image/png"
    assert "webp" not in json.dumps(written).lower()
    view = written["bufferViews"][image["bufferView"]]
    assert data[28 + length + view.get("byteOffset", 0) :][:4] == b"\x89PNG"


def test_a_shape_with_no_model_stays_a_shape(tmp_path: Path) -> None:
    outcome = run(tmp_path / "job", models.model(models.CUBE, "UCX_Crate_01"), glb())
    assert set(of_glb(outcome)) == {"UCX_Crate_01"}
