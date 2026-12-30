# SPDX-License-Identifier: GPL-3.0-or-later
"""The five commands that make a model ready, in a real Blender. What they wrote is read back here, by no 3D program."""

import json
import math
import struct
from collections import Counter
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path
from typing import Final

import pytest
from ink.schema import load as load_rules
from support import launch, models
from support.folders import Outcome, command, document, lay_out, load

NORMALISE = command("transform.normalise", pivot="BASE_CENTRE")
CLEAN = command("mesh.clean", mergeMetres=0.0001, normals="KEEP")
UNWRAP = command("uv.auto", angleDegrees=66, margin=0.01, where="ALL")
LODS = command("mesh.lods", ratios=[0.5, 0.25])


def out(level: int = 0) -> dict[str, object]:
    return command("export.gltf", f"out-{level}", file=f"out/{level}.glb", level=level)


def run(folder: Path, model: bytes | Mapping[str, bytes], *commands: Mapping[str, object]) -> Outcome:
    given = {"a.glb": model} if isinstance(model, bytes) else model
    outcome = launch.run(lay_out(folder, document(given, load(), *commands), given))
    load_rules().check(outcome.result, "result")
    return outcome


def written(outcome: Outcome, level: int = 0) -> models.Read:
    outcome.done(f"out-{level}")
    return models.read((outcome.folder / "out" / f"{level}.glb").read_bytes())


def tops(read: models.Read) -> set[tuple[float, ...]]:
    return {tuple(round(c, 3) + 0.0 for c in p) for p in read.points if p[2] > 2.9}


def ball(side: int, radius: float = 0.5, at: models.Point = (0, 0, 0.5)) -> models.Mesh:
    """A closed ball of `2 * side * side` triangles or a few less."""
    points: list[models.Point] = [(at[0], at[1], at[2] - radius)]
    for i in range(1, side):
        up = math.pi * i / side
        for j in range(side):
            round_ = 2 * math.pi * j / side
            points.append((at[0] + radius * math.sin(up) * math.cos(round_), at[1] + radius * math.sin(up) * math.sin(round_), at[2] - radius * math.cos(up)))
    points.append((at[0], at[1], at[2] + radius))
    last = len(points) - 1

    def ring(i: int, j: int) -> int:
        return 1 + (i - 1) * side + j % side

    triangles: list[models.Triangle] = []
    for j in range(side):
        triangles += [(0, ring(1, j + 1), ring(1, j)), (last, ring(side - 1, j), ring(side - 1, j + 1))]
        for i in range(1, side - 1):
            a, b, c, d = ring(i, j), ring(i, j + 1), ring(i + 1, j + 1), ring(i + 1, j)
            triangles += [(a, b, c), (a, c, d)]
    return models.Mesh(points, triangles)


@pytest.fixture(scope="module")
def marker(tmp_path_factory: pytest.TempPathFactory) -> Outcome:
    """The marker, turned, stretched back to its own size, moved, and hung under a group: through every step but the pictures."""
    glb = models.Glb()
    half = math.sqrt(0.5)
    stretched = models.Mesh([(x * 2, y / 2, z * 4) for x, y, z in models.MARKER.points], models.MARKER.triangles)
    child = glb.node("Marker", glb.add(stretched), scale=[0.5, 0.25, 2])
    glb.node("Group", None, rotation=[0, half, 0, half], translation=[7, 5, -3], children=[child])
    return run(tmp_path_factory.mktemp("marker") / "job", glb.bytes(), NORMALISE, CLEAN, UNWRAP, LODS, out(), out(1))


def test_the_marker_keeps_its_size_its_way_round_and_its_three_ends(marker: Outcome) -> None:
    read = written(marker)
    # the group turned it a quarter about the vertical, against the clock: what was at its back is on its right (-X)
    assert read.size == pytest.approx((2, 1, 3), abs=1e-5)
    assert read.volume == pytest.approx(2.5, abs=1e-4)
    assert tops(read) == {(-1, -0.5, 3), (-1, 0, 3), (-0.5, -0.5, 3), (-0.5, 0, 3)}
    # and it stands on the scene's origin, under nothing
    assert min(p[2] for p in read.points) == pytest.approx(0, abs=1e-6)
    assert read.names == ["Marker"]
    assert marker.done("transform-normalise")["metrics"] == {"parts": 1, "mirrored": 0, "groups": 1, "sizeMetres": [2, 1, 3]}


def test_the_one_point_the_block_and_its_tower_share_becomes_one(marker: Outcome) -> None:
    assert marker.done("mesh-clean")["metrics"] == {"parts": 1, "pointsMerged": 1, "trianglesBefore": 24, "triangles": 24}
    assert marker.done("uv-auto")["metrics"]["parts"] == 1


def test_a_model_too_small_to_thin_out_has_no_level_and_says_why(marker: Outcome) -> None:
    made = marker.done("mesh-lods")["metrics"]
    assert [(one["made"], one["reason"], one["triangles"]) for one in made["levels"]] == [(False, "TOO_SMALL", None)] * 2
    assert marker.done("out-1")["metrics"] == {"written": False, "reason": "TOO_SMALL"}
    assert [o["file"] for o in marker.result["outputs"]] == ["out/0.glb"]


def corner_normals(read: models.Read, data: bytes) -> list[tuple[float, float, float]]:
    document = read.document
    accessors, views = document["accessors"], document["bufferViews"]
    assert isinstance(accessors, list)
    assert isinstance(views, list)
    meshes = document["meshes"]
    assert isinstance(meshes, list)
    accessor = accessors[meshes[0]["primitives"][0]["attributes"]["NORMAL"]]
    at = 28 + int.from_bytes(data[12:16], "little") + views[accessor["bufferView"]].get("byteOffset", 0)
    return [(x, -z, y) for x, y, z in (struct.unpack_from("<3f", data, at + 12 * i) for i in range(accessor["count"]))]


def smooth(mesh: models.Mesh, middle: models.Point, name: str = "Ball", pieces: bool = True, **placing: object) -> bytes:
    """Each triangle with points of its own, as a GLB writes hard edges; every normal looks away from the middle."""
    apart = (
        models.Mesh([mesh.points[i] for t in mesh.triangles for i in t], [(i, i + 1, i + 2) for i in range(0, 3 * len(mesh.triangles), 3)]) if pieces else mesh
    )
    glb = models.Glb()
    index = glb.add(apart)
    away = [tuple(p[i] - middle[i] for i in range(3)) for p in apart.points]
    raw = b"".join(struct.pack("<3f", *(c / math.hypot(*v) for c in (v[0], v[2], -v[1]))) for v in away)
    normals = glb._accessor(raw, 5126, len(away), "VEC3")
    glb.meshes[index]["primitives"][0]["attributes"]["NORMAL"] = normals  # type: ignore[index]
    glb.node(name, index, **placing)
    return glb.bytes()


@pytest.fixture(scope="module")
def sphere(tmp_path_factory: pytest.TempPathFactory) -> Outcome:
    model = smooth(ball(24), (0, 0, 0.5))
    return run(tmp_path_factory.mktemp("ball") / "job", model, NORMALISE, CLEAN, UNWRAP, LODS, out(), out(1), out(2))


def test_a_welded_ball_stays_smooth(sphere: Outcome) -> None:
    metrics = sphere.done("mesh-clean")["metrics"]
    assert metrics["triangles"] == metrics["trianglesBefore"] == 24 * 2 * 23
    assert metrics["pointsMerged"] == metrics["triangles"] * 3 - (24 * 23 + 2)
    data = (sphere.folder / "out" / "0.glb").read_bytes()
    read = models.read(data)
    for p, n in zip(read.points, corner_normals(read, data), strict=True):
        away = (p[0] * 2, p[1] * 2, (p[2] - 0.5) * 2)
        assert sum(a * b for a, b in zip(away, n, strict=True)) > 0.99


def test_each_level_is_a_file_of_its_own_and_much_smaller(sphere: Outcome) -> None:
    whole, half, quarter = (written(sphere, level) for level in range(3))
    assert len(half.triangles) <= 0.6 * len(whole.triangles)
    assert 64 <= len(quarter.triangles) <= 0.6 * len(half.triangles)
    for level, read in ((1, half), (2, quarter)):
        assert read.names == [f"Ball_LOD{level}"]
        assert read.size == pytest.approx(whole.size, abs=0.02)
        assert read.volume == pytest.approx(whole.volume, rel=0.1)
        said = sphere.done("mesh-lods")["metrics"]["levels"][level - 1]
        assert (said["made"], said["triangles"]) == (True, len(read.triangles))
        assert sphere.done(f"out-{level}")["metrics"]["written"] is True
        # the light falls on it as on the model: each corner looks away from the middle, and carries nothing of ours
        data = (sphere.folder / "out" / f"{level}.glb").read_bytes()
        away = [
            sum(c * 2 * n for c, n in zip((p[0], p[1], p[2] - 0.5), look, strict=True)) for p, look in zip(read.points, corner_normals(read, data), strict=True)
        ]
        assert min(away) > 0.95
        assert b"ink_kept" not in data.lower()


def test_the_same_job_twice_writes_the_same_bytes(sphere: Outcome, tmp_path: Path) -> None:
    again = run(tmp_path / "job", smooth(ball(24), (0, 0, 0.5)), NORMALISE, CLEAN, UNWRAP, LODS, out(), out(1), out(2))
    assert len(again.result["outputs"]) == 3
    assert again.result["outputs"] == sphere.result["outputs"]


def test_a_mirrored_part_keeps_its_faces_and_its_normals_outward(tmp_path: Path) -> None:
    model = smooth(ball(12), (0, 0, 0.5), scale=[-2, 1, 1], translation=[3, 0, 0])
    outcome = run(tmp_path / "job", model, command("transform.normalise", pivot="KEEP"), out())
    assert outcome.done("transform-normalise")["metrics"]["mirrored"] == 1
    data = (outcome.folder / "out" / "0.glb").read_bytes()
    read = models.read(data)
    assert read.volume > 0.5
    nodes = read.document["nodes"]
    assert isinstance(nodes, list)
    assert nodes[0]["translation"] == [3, 0, 0]  # its own origin stays where it was
    for p, n in zip(read.points, corner_normals(read, data), strict=True):
        assert (p[0] - 3) * n[0] + p[1] * n[1] + (p[2] - 0.5) * n[2] > 0


def test_two_that_share_a_mesh_are_each_put_right(tmp_path: Path) -> None:
    glb = models.Glb()
    cube = glb.add(models.CUBE)
    glb.node("Small", cube, scale=[0.5, 0.5, 0.5])
    glb.node("Large", cube, scale=[2, 2, 2], translation=[4, 0, 0])
    glb.node("SOCKET_Top", None, translation=[4, 2, 0], scale=[3, 3, 3])
    outcome = run(tmp_path / "job", glb.bytes(), NORMALISE, out())
    outcome.done("out-0")
    data = (outcome.folder / "out" / "0.glb").read_bytes()
    nodes = {n["name"]: n for n in json.loads(data[20 : 20 + int.from_bytes(data[12:16], "little")])["nodes"]}
    # -0.25 to 5 m: the middle is 2.375, and a place that is only a place moves with the model
    assert nodes["SOCKET_Top"]["translation"] == pytest.approx([4 - 2.375, 2, 0])
    assert "scale" not in nodes["SOCKET_Top"]
    assert outcome.done("transform-normalise")["metrics"]["sizeMetres"] == [5.25, 2, 2]


def test_faces_that_look_inward_are_turned_when_it_is_asked(tmp_path: Path) -> None:
    turned = models.model(models.turned_out(models.MARKER))
    kept, outward = (written(run(tmp_path / how, turned, command("mesh.clean", mergeMetres=0, normals=how), out())).volume for how in ("KEEP", "OUTWARD"))
    assert kept == pytest.approx(-2.5)
    assert outward == pytest.approx(2.5)


def looking(mesh: models.Mesh, way: Callable[[models.Point], models.Point]) -> bytes:
    """A model whose normal at each point is the one `way` gives for it, whatever its faces look like."""
    glb = models.Glb()
    index = glb.add(mesh)
    raw = b"".join(struct.pack("<3f", n[0], n[2], -n[1]) for n in map(way, mesh.points))
    glb.meshes[index]["primitives"][0]["attributes"]["NORMAL"] = glb._accessor(raw, 5126, len(mesh.points), "VEC3")  # type: ignore[index]
    glb.node("Crown", index)
    return glb.bytes()


@pytest.mark.parametrize("normals", ["KEEP", "OUTWARD"])
def test_normals_that_were_all_put_one_way_stay_so_in_the_model_and_in_its_levels(tmp_path: Path, normals: str) -> None:
    # as the leaves of a tree are lit: every normal straight up, on the underside too
    crown = looking(ball(24), lambda _: (0, 0, 1))
    outcome = run(tmp_path / "job", crown, command("mesh.clean", mergeMetres=0.0001, normals=normals), LODS, out(), out(1), out(2))
    for level in range(3):
        data = (outcome.folder / "out" / f"{level}.glb").read_bytes()
        assert min(n[2] for n in corner_normals(models.read(data), data)) > 0.99, level


def away_from_the_middle(point: models.Point) -> models.Point:
    return (point[0] * 2, point[1] * 2, (point[2] - 0.5) * 2)


@pytest.mark.parametrize("light", ["with the faces", "right already"])
def test_a_ball_wound_the_wrong_way_ends_with_faces_and_light_outward(tmp_path: Path, light: str) -> None:
    # its faces look inward; its normals do too, or they were right all along and only the faces were written wrongly
    sign = -1 if light == "with the faces" else 1
    model = looking(models.turned_out(ball(12)), lambda p: tuple(sign * c for c in away_from_the_middle(p)))  # type: ignore[arg-type, return-value]
    outcome = run(tmp_path / "job", model, command("mesh.clean", mergeMetres=0.0001, normals="OUTWARD"), out())
    data = (outcome.folder / "out" / "0.glb").read_bytes()
    read = models.read(data)
    assert read.volume > 0.4
    for p, n in zip(read.points, corner_normals(read, data), strict=True):
        assert sum(a * b for a, b in zip(away_from_the_middle(p), n, strict=True)) > 0.99


ROOM_OUTSIDE: Final = models.box((-1, -1, 0), (1, 1, 2))
ROOM_INSIDE: Final = models.box((-0.5, -0.5, 0.5), (0.5, 0.5, 1.5))


@pytest.mark.parametrize(
    ("outside", "inside", "volume"),
    [
        # a house with a room in it: the room's walls look into the room, and are seen from there
        (ROOM_OUTSIDE, models.turned_out(ROOM_INSIDE), 7),
        # the same house, all of it written the wrong way round
        (models.turned_out(ROOM_OUTSIDE), ROOM_INSIDE, 7),
        # a thing that stands inside another one, as an eye in a head
        (ROOM_OUTSIDE, ROOM_INSIDE, 9),
        (models.turned_out(ROOM_OUTSIDE), models.turned_out(ROOM_INSIDE), 9),
    ],
)
def test_what_lies_inside_a_closed_thing_stands_to_it_as_it_did(tmp_path: Path, outside: models.Mesh, inside: models.Mesh, volume: float) -> None:
    model = models.model(models.joined(outside, inside))
    outcome = run(tmp_path / "job", model, command("mesh.clean", mergeMetres=0.0001, normals="OUTWARD"), out())
    assert outcome.done("mesh-clean")["warnings"] == []
    read = written(outcome)
    assert read.volume == pytest.approx(volume)
    # the outside looks out either way: its lowest face looks down
    floor = next(t for t in read.triangles if all(read.points[i][2] == 0 for i in t))
    a, b, c = (read.points[i] for i in floor)
    assert (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0


def test_what_has_no_size_goes_and_a_model_of_nothing_else_fails(tmp_path: Path) -> None:
    line = models.Mesh([(0, 0, 0), (0, 0, 1), (0, 0, 2)], [(0, 1, 2)])
    outcome = run(tmp_path / "a", models.model(models.joined(models.CUBE, line)), CLEAN, out())
    assert outcome.done("mesh-clean")["metrics"]["triangles"] == 12
    assert len(written(outcome).points) >= 8
    nothing = run(tmp_path / "b", models.model(line), CLEAN)
    assert (nothing.exit, nothing.code) == (5, "OBJECT_NOT_FOUND")


def edges(read: models.Read) -> Counter[int]:
    """How many edges have so many triangles on them, the points one by where they are."""
    first: dict[tuple[float, ...], int] = {}
    at = [first.setdefault(tuple(round(c, 5) + 0.0 for c in p), i) for i, p in enumerate(read.points)]
    on: Counter[tuple[int, ...]] = Counter()
    for t in read.triangles:
        for i in range(3):
            on[tuple(sorted((at[t[i]], at[t[(i + 1) % 3]])))] += 1
    return Counter(on.values())


@pytest.mark.parametrize("normals", ["KEEP", "OUTWARD"])
def test_a_needle_that_closes_a_surface_leaves_no_hole(tmp_path: Path, normals: str) -> None:
    # a point stands on the side of the front face, and a triangle of no area lies between the two
    points = [*models.CUBE.points, (0.0, -0.5, 1.0)]
    needle = [t for t in models.CUBE.triangles if set(t) != {4, 5, 7}] + [(4, 8, 7), (8, 5, 7), (4, 5, 8)]
    outcome = run(tmp_path / "job", models.model(models.Mesh(points, needle)), command("mesh.clean", mergeMetres=0, normals=normals), UNWRAP, out())
    read = written(outcome)
    assert edges(read) == {2: 21}
    assert read.volume == pytest.approx(1)
    corners = ([read.points[i] for i in t] for t in read.triangles)
    heights = [
        math.dist(a, b) * math.sin(math.acos(sum((q - p) * (r - p) for p, q, r in zip(a, b, c, strict=True)) / math.dist(a, b) / math.dist(a, c)))
        for a, b, c in corners
    ]
    assert min(heights) > 0.1


@pytest.mark.parametrize("normals", ["KEEP", "OUTWARD"])
def test_a_leaf_with_two_sides_keeps_both(tmp_path: Path, normals: str) -> None:
    front = models.Mesh([(0, 0, 0), (1, 0, 0), (1, 0, 1), (0, 0, 1)], [(0, 1, 2), (0, 2, 3)])
    leaf = models.joined(front, models.turned_out(front))
    read = written(run(tmp_path / "job", models.model(leaf), command("mesh.clean", mergeMetres=0.0001, normals=normals), out()))
    looks = Counter(
        math.copysign(1, (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) for a, b, c in ([read.points[i] for i in t] for t in read.triangles)
    )
    assert looks == {1: 2, -1: 2}


def test_two_boxes_that_stand_on_each_other_stay_closed(tmp_path: Path) -> None:
    pile = models.joined(models.box((0, 0, 0), (1, 1, 1)), models.box((0, 0, 1), (1, 1, 2)))
    # the floor of the upper one is cut along the same line as the lid of the lower one
    read = written(run(tmp_path / "job", models.model(pile), CLEAN, out()))
    assert len(read.triangles) == 24
    assert all(times % 2 == 0 for times in edges(read))
    assert read.volume == pytest.approx(2)


def test_a_part_with_no_surface_holds_nothing_up(tmp_path: Path) -> None:
    glb = models.Glb()
    glb.node("Cube", glb.add(models.CUBE))
    glb.node("Line", glb.add(models.Mesh([(0, 0, 0), (0, 0, 1), (0, 0, 2)], [(0, 1, 2)])))
    glb.node("Wire", glb.add(models.Mesh([(3, 0, 0), (3, 0, 5)], []), mode=1))
    outcome = run(tmp_path / "job", glb.bytes(), NORMALISE, CLEAN, UNWRAP, LODS, out())
    assert outcome.done("uv-auto")["metrics"]["parts"] == 1
    read = written(outcome)
    assert len(read.triangles) == 12


def test_a_level_never_ends_a_triangle_short(tmp_path: Path) -> None:
    band = [(i * 0.5, math.sin(i * 0.3), float(i % 2)) for i in range(120)]
    levels = {}
    for count in (107, 109, 110, 115):
        strip = models.Mesh(band[: count + 2], [(i, i + 1, i + 2) if i % 2 == 0 else (i + 1, i, i + 2) for i in range(count)])
        [first, _] = run(tmp_path / str(count), models.model(strip), CLEAN, LODS).done("mesh-lods")["metrics"]["levels"]
        levels[count] = (first["made"], first["reason"], first["triangles"])
    # asked for 64 the thinning ends at 63 on each of these, and the app would wait for a level that is never made
    assert levels[107] == (False, "TOO_SMALL", None)
    assert all(made and triangles >= 64 for count, (made, _, triangles) in levels.items() if count > 108)


def uvs(outcome: Outcome) -> list[list[tuple[float, float]]]:
    """Three corners a triangle."""
    data = (outcome.folder / "out" / "0.glb").read_bytes()
    length = int.from_bytes(data[12:16], "little")
    document = json.loads(data[20 : 20 + length])
    found = []
    for mesh in document["meshes"]:
        for primitive in mesh["primitives"]:
            lists = []
            for index, form, width in ((primitive["attributes"]["TEXCOORD_0"], "f", 2), (primitive["indices"], "", 1)):
                accessor = document["accessors"][index]
                kind = form or {5121: "B", 5123: "H", 5125: "I"}[accessor["componentType"]]
                at = 28 + length + document["bufferViews"][accessor["bufferView"]].get("byteOffset", 0)
                lists.append([struct.unpack_from(f"<{width}{kind}", data, at + i * width * struct.calcsize(kind)) for i in range(accessor["count"])])
            points, corners = lists
            flat = [(points[i[0]][0], points[i[0]][1]) for i in corners]
            found += [flat[i : i + 3] for i in range(0, len(flat), 3)]
    return found


def covered_twice(triangles: Sequence[Sequence[tuple[float, float]]], side: int = 256) -> float:
    """The part of what is covered that is covered more than once, by looking at the middle of each cell."""
    cells: Counter[tuple[int, int]] = Counter()
    for a, b, c in triangles:
        for x in range(int(min(a[0], b[0], c[0]) * side), int(max(a[0], b[0], c[0]) * side) + 1):
            for y in range(int(min(a[1], b[1], c[1]) * side), int(max(a[1], b[1], c[1]) * side) + 1):
                u, v = (x + 0.5) / side, (y + 0.5) / side
                turns = [(q[0] - p[0]) * (v - p[1]) - (q[1] - p[1]) * (u - p[0]) for p, q in ((a, b), (b, c), (c, a))]
                if min(turns) > 1e-9 or max(turns) < -1e-9:
                    cells[x, y] += 1
    return sum(1 for n in cells.values() if n > 1) / len(cells)


def test_a_fresh_unwrap_lies_in_the_square_and_on_nothing_of_its_own(tmp_path: Path) -> None:
    glb = models.Glb()
    glb.node("Marker", glb.add(models.MARKER))
    glb.node("Crate", glb.add(models.CUBE), translation=[3, 0, 0])
    outcome = run(tmp_path / "job", glb.bytes(), CLEAN, UNWRAP, out())
    laid = uvs(outcome)
    assert len(laid) == 36
    assert all(-1e-6 <= c <= 1 + 1e-6 for t in laid for p in t for c in p)
    assert covered_twice(laid) < 0.002
    assert outcome.done("uv-auto")["metrics"]["islands"] >= 12


def test_a_part_that_was_laid_out_already_is_left_alone(tmp_path: Path) -> None:
    painted = run(tmp_path / "job", models.painted(models.png()), {**UNWRAP, "params": {"angleDegrees": 66, "margin": 0, "where": "MISSING"}}, out())
    assert painted.done("uv-auto")["metrics"] == {"parts": 0, "kept": 1, "islands": 0}
    assert {p for t in uvs(painted) for p in t} == {(0, 0), (1, 0), (0, 1), (1, 1)}


def test_an_unwrap_that_made_nothing_fails_although_blender_says_finished(tmp_path: Path) -> None:
    flat = models.Mesh([(0, 0, 0), (1, 0, 0), (2, 0, 0)], [(0, 1, 2)])
    outcome = run(tmp_path / "job", models.model(flat), UNWRAP, out())
    assert (outcome.exit, outcome.code, outcome.result["error"]["commandId"]) == (5, "OUTPUT_MISSING", "uv-auto")
    assert outcome.result["outputs"] == []


def test_three_pictures_become_one_material_as_gltf_has_it(tmp_path: Path) -> None:
    pictures = {f"{n}.png": models.png() for n in ("colour", "normal", "packed")}
    given = {"a.glb": models.model(models.MARKER), **pictures}
    maps = command("material.assign_maps", baseColour="in/colour.png", normal="in/normal.png", packed="in/packed.png")
    outcome = run(tmp_path / "job", given, UNWRAP, maps, out())
    document = written(outcome).document
    materials, textures, images = document["materials"], document["textures"], document["images"]
    assert isinstance(materials, list)
    assert isinstance(textures, list)
    assert isinstance(images, list)
    [material] = materials
    surface = material["pbrMetallicRoughness"]
    # one picture holds what is shaded, rough and metal, and nothing is said over it
    assert surface["metallicRoughnessTexture"]["index"] == material["occlusionTexture"]["index"]
    assert "roughnessFactor" not in surface or surface["roughnessFactor"] == 1
    assert "metallicFactor" not in surface or surface["metallicFactor"] == 1
    named = [images[textures[one["index"]]["source"]]["name"] for one in (surface["baseColorTexture"], material["normalTexture"], material["occlusionTexture"])]
    assert named == ["colour", "normal", "packed"]
    assert {i["mimeType"] for i in images} == {"image/png"}
    meshes = document["meshes"]
    assert isinstance(meshes, list)
    # a picture of normals needs the way each point turns, or an engine works out another
    assert "TANGENT" in meshes[0]["primitives"][0]["attributes"]


def test_a_picture_has_nothing_to_lie_on_where_there_are_no_uvs(tmp_path: Path) -> None:
    given = {"a.glb": models.model(models.CUBE), "a.png": models.png()}
    outcome = run(tmp_path / "job", given, command("material.assign_maps", baseColour="in/a.png"))
    assert (outcome.exit, outcome.code) == (5, "OBJECT_NOT_FOUND")


def test_shapes_for_collision_stay_with_the_model_and_out_of_its_levels(tmp_path: Path) -> None:
    glb = models.Glb()
    glb.node("Ball", glb.add(ball(16)))
    glb.node("UCX_Ball_00", glb.add(models.CUBE))
    outcome = run(tmp_path / "job", glb.bytes(), CLEAN, UNWRAP, LODS, out(), out(1))
    assert written(outcome).names == ["Ball", "UCX_Ball_00"]
    assert written(outcome, 1).names == ["Ball_LOD1"]


def test_a_model_of_many_small_parts_does_not_get_smaller_and_says_so(tmp_path: Path) -> None:
    glb = models.Glb()
    cube = glb.add(models.CUBE)
    for i in range(12):
        glb.node(f"Crate {i}", cube, translation=[2 * i, 0, 0])
    outcome = run(tmp_path / "job", glb.bytes(), LODS, out(), out(1))
    assert [one["reason"] for one in outcome.done("mesh-lods")["metrics"]["levels"]] == ["DID_NOT_REDUCE"] * 2


def rigged() -> bytes:
    glb = models.Glb()
    mesh = glb.add(models.CUBE)
    joints = glb._accessor(bytes(4 * 8), 5121, 8, "VEC4")
    weights = glb._accessor(struct.pack("<32f", *([1, 0, 0, 0] * 8)), 5126, 8, "VEC4")
    glb.meshes[mesh]["primitives"][0]["attributes"].update({"JOINTS_0": joints, "WEIGHTS_0": weights})  # type: ignore[index]
    bone = glb.node("Bone")
    glb.node("Body", mesh, skin=0)
    return glb.bytes(skins=[{"joints": [bone]}])


def shaped() -> bytes:
    glb = models.Glb()
    mesh = glb.add(models.CUBE)
    glb.meshes[mesh]["primitives"][0]["targets"] = [{"POSITION": 0}]  # type: ignore[index]
    glb.node("Face", mesh)
    return glb.bytes()


def keyed() -> bytes:
    """A door that slides: it stands at the origin, and its motion begins five metres off."""
    glb = models.Glb()
    glb.node("Door", glb.add(models.CUBE))
    glb.node("Post", glb.add(models.CUBE), translation=[-3, 0, 0])
    times = glb._accessor(struct.pack("<2f", 0.0, 1.0), 5126, 2, "SCALAR", min=[0.0], max=[1.0])
    places = glb._accessor(struct.pack("<6f", 5, 0, 0, 9, 0, 0), 5126, 2, "VEC3")
    channel = {"sampler": 0, "target": {"node": 0, "path": "translation"}}
    return glb.bytes(animations=[{"name": "Open", "samplers": [{"input": times, "output": places, "interpolation": "LINEAR"}], "channels": [channel]}])


@pytest.mark.parametrize("model", [rigged, shaped, keyed], ids=["bones", "shapes", "keys"])
@pytest.mark.parametrize("first", [NORMALISE, CLEAN], ids=["normalise", "clean"])
def test_a_model_that_moves_is_refused_by_name(tmp_path: Path, model: object, first: Mapping[str, object]) -> None:
    assert callable(model)
    outcome = run(tmp_path / "job", model(), first, out())
    assert (outcome.exit, outcome.code) == (5, "RIGGED_MODEL")
    assert outcome.result["outputs"] == []
