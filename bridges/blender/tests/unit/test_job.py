# SPDX-License-Identifier: GPL-3.0-or-later
"""A job folder is refused before Blender sees anything of it. No Blender here, on purpose: a job that got past the
reading would end INTERNAL, for want of one.
"""

import base64
import json
import os
import struct
import sys
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path
from types import ModuleType

import ink
import pytest
from ink.glb import admit
from ink.result import Report
from ink.run import EXIT_DONE, EXIT_FAILED, EXIT_REFUSED, EXIT_USAGE, run_job
from ink.schema import load as load_rules
from support import models
from support.folders import BUDGET, Outcome, command, document, lay_out, load

import runner

CUBE = {"a.glb": models.model(models.CUBE)}


def attempt(folder: Path) -> Outcome:
    outcome = Outcome(run_job(str(folder)), folder, "")
    load_rules().check(outcome.result, "result")
    return outcome


def refused(tmp_path: Path, job: Mapping[str, object] | bytes, inputs: Mapping[str, bytes] = CUBE) -> tuple[int, str, str | None, str]:
    outcome = attempt(lay_out(tmp_path / "job", job, inputs))
    assert outcome.result["commands"] == outcome.result["outputs"] == []
    assert not (outcome.folder / "out").exists()
    error = outcome.result["error"]
    # no value of the job's comes back in the words, and no folder of ours
    assert str(tmp_path) not in error["detail"]
    return outcome.exit, outcome.result["status"], outcome.code, error["detail"]


def edited(old: str, new: str) -> bytes:
    text = json.dumps(document(CUBE, load()))
    assert text.count(old) == 1
    return text.replace(old, new).encode()


TWO_IMAGES = b'{"asset":{"version":"2.0"},"images":[],"images":[{"uri":"../secret"}]}'


def twice(first: str, second: str) -> Mapping[str, object]:
    return document(CUBE, load(), command("export.gltf", "x", file=first), command("export.gltf", "y", file=second))


def instanced(times: int) -> bytes:
    glb = models.Glb()
    mesh = glb.add(models.CUBE)
    for i in range(times):
        glb.node(f"n{i}", mesh)
    return glb.bytes()


def claiming(count: int) -> bytes:
    """A few hundred bytes that say they hold `count` points and give none of them."""
    accessor = {"componentType": 5126, "count": count, "type": "VEC3", "min": [0, 0, 0], "max": [1, 1, 1]}
    meshes = [{"primitives": [{"attributes": {"POSITION": 0}}]}]
    return models.pack({"asset": {"version": "2.0"}, "nodes": [{"mesh": 0}], "meshes": meshes, "accessors": [accessor]})


def outside(uri: str) -> bytes:
    glb = models.Glb()
    glb.node("n", glb.add(models.CUBE))
    return glb.bytes(images=[{"uri": uri}])


Lists = Sequence[Mapping[str, object]]
MANY: Lists = [{"componentType": 5126, "count": 2_999_997, "type": "VEC3"}, {"componentType": 5126, "count": 2_999_997, "type": "SCALAR"}]
"""A million triangles' worth of points, which one job may hold once, and as many moments. Neither has any data."""


def reusing(**changes: object) -> bytes:
    """A few kilobytes whose parts all name one list."""
    return models.pack({"asset": {"version": "2.0"}, "nodes": [{"mesh": 0}], "accessors": MANY, **changes})


def one_mesh(primitive: Mapping[str, object], times: int = 1) -> Lists:
    return [{"primitives": [{"attributes": {"POSITION": 0}, **primitive}] * times}]


def packed(name: str, about: Mapping[str, object]) -> bytes:
    glb = models.Glb()
    glb.node("n", glb.add(models.CUBE))
    glb.views[0]["extensions"] = {name: about}
    return glb.bytes(extensionsUsed=[name], extensionsRequired=[name])


LODS = command("mesh.lods", ratios=[0.5, 0.25])
HOSTILE_JOBS: list[tuple[str, Callable[[], bytes | Mapping[str, object]], str]] = [
    ("not JSON", lambda: b"{ jobId: 1 }", "JOB_UNREADABLE"),
    ("not UTF-8", lambda: b'{"jobId": "\xff"}', "JOB_UNREADABLE"),
    ("NaN", lambda: edited('"seconds": 120', '"seconds": NaN'), "JOB_UNREADABLE"),
    ("a number past every float", lambda: edited('"seconds": 120', '"seconds": 1e999'), "JOB_UNREADABLE"),
    ("nested too deep", lambda: b"[" * 200_000 + b"]" * 200_000, "JOB_UNREADABLE"),
    ("five megabytes", lambda: b" " * 5_000_000 + json.dumps(document(CUBE, load())).encode(), "JOB_TOO_LARGE"),
    ("a key twice", lambda: edited('"jobId": "job-1"', '"jobId": "job-1", "jobId": "job-2"'), "JOB_INVALID"),
    ("a command nobody wrote", lambda: document(CUBE, command("python.run", code="import os")), "JOB_INVALID"),
    ("a parameter with code", lambda: document(CUBE, command("asset.import", file="in/a.glb", code="import os")), "JOB_INVALID"),
    ("a huge count", lambda: document(CUBE, load(), budget={**BUDGET, "triangles": 10**15}), "JOB_INVALID"),
    ("a path up and out", lambda: document(CUBE, load("in/../../etc/passwd")), "PATH_REFUSED"),
    ("an absolute path", lambda: document(CUBE, load("/etc/passwd")), "PATH_REFUSED"),
    ("an output outside", lambda: document(CUBE, load(), command("export.gltf", file="out/../../x.glb")), "PATH_REFUSED"),
    ("a line end after the name", lambda: document(CUBE, load("in/a.glb\n")), "PATH_REFUSED"),
    ("a Windows device", lambda: document(CUBE, load(), command("export.gltf", file="out/NUL.glb")), "PATH_REFUSED"),
    ("a wrong hash", lambda: document({"a.glb": CUBE["a.glb"][:-1] + b"x"}, load()), "INPUT_MISMATCH"),
    ("a wrong size", lambda: document({"a.glb": CUBE["a.glb"] + b"x"}, load()), "INPUT_MISMATCH"),
    ("a file that is not there", lambda: document({**CUBE, "b.glb": b"x"}, load()), "INPUT_MISMATCH"),
    ("a file nobody listed", lambda: document({}, command("scene.describe")), "INPUT_MISMATCH"),
    ("a read of a file nobody listed", lambda: document(CUBE, load("in/b.glb")), "JOB_INVALID"),
    ("inputs past the budget", lambda: document(CUBE, load(), budget={**BUDGET, "inputBytes": 10}), "BUDGET_EXCEEDED"),
    ("one output twice, but for its case", lambda: twice("out/a.glb", "out/A.glb"), "JOB_INVALID"),
    ("one id twice", lambda: document(CUBE, load(), load()), "JOB_INVALID"),
    ("an ending that is not the export's", lambda: document(CUBE, load(), command("export.gltf", file="out/a.png")), "JOB_INVALID"),
    ("a level nothing makes", lambda: document(CUBE, load(), command("export.gltf", file="out/a.glb", level=1)), "JOB_INVALID"),
    ("a level past the last", lambda: document(CUBE, load(), LODS, command("export.gltf", file="out/a.glb", level=3)), "JOB_INVALID"),
    ("an FBX of a level nothing makes", lambda: document(CUBE, load(), command("export.fbx", file="out/a.fbx", preset="UNITY", level=1)), "JOB_INVALID"),
    ("a GLB from the other export", lambda: document(CUBE, load(), command("export.fbx", file="out/a.glb", preset="UNITY")), "JOB_INVALID"),
    ("an engine nobody knows", lambda: document(CUBE, load(), command("export.fbx", file="out/a.fbx", preset="GODOT")), "JOB_INVALID"),
    ("a shape nobody makes", lambda: document(CUBE, load(), command("mesh.collision", shape="CONCAVE")), "JOB_INVALID"),
    ("a level and objects", lambda: document(CUBE, load(), LODS, command("export.gltf", file="out/a.glb", level=1, objects=["x"])), "JOB_INVALID"),
    ("levels made twice", lambda: document(CUBE, load(), LODS, {**LODS, "id": "again"}), "JOB_INVALID"),
    ("a level no smaller than the one before", lambda: document(CUBE, load(), command("mesh.lods", ratios=[0.5, 0.5])), "JOB_INVALID"),
    ("more to weld than a centimetre", lambda: document(CUBE, load(), command("mesh.clean", mergeMetres=0.011, normals="KEEP")), "JOB_INVALID"),
    ("a material of no picture", lambda: document(CUBE, load(), command("material.assign_maps")), "JOB_INVALID"),
    ("a picture that is a model", lambda: document(CUBE, load(), command("material.assign_maps", normal="in/a.glb")), "JOB_INVALID"),
    ("no command", lambda: document(CUBE), "JOB_INVALID"),
    ("a list for a job", lambda: b"[]", "JOB_INVALID"),
]


@pytest.mark.parametrize(("job", "code"), [h[1:] for h in HOSTILE_JOBS], ids=[h[0] for h in HOSTILE_JOBS])
def test_a_hostile_job_is_refused_with_its_code(tmp_path: Path, job: Callable[[], bytes | Mapping[str, object]], code: str) -> None:
    assert refused(tmp_path, job())[:3] == (EXIT_REFUSED, "REFUSED", code)


def test_there_are_at_least_the_seventeen_the_proof_had() -> None:
    assert len(HOSTILE_JOBS) >= 17


def many_lists(*accessors: Mapping[str, object]) -> bytes:
    """Lists over the same 64 bytes, that nothing in the file uses."""
    views = [{"buffer": 0, "byteLength": 64}]
    return models.pack({"asset": {"version": "2.0"}, "buffers": [{"byteLength": 64}], "bufferViews": views, "accessors": list(accessors)}, bytes(64))


def pictured(picture: bytes, times: int = 1) -> bytes:
    """A cube, and one picture's bytes under `times` pictures."""
    glb = models.Glb()
    glb.node("n", glb.add(models.CUBE))
    glb._accessor(picture, 5121, len(picture), "SCALAR")
    glb.accessors.pop()
    return glb.bytes(images=[{"bufferView": len(glb.views) - 1, "mimeType": "image/png"}] * times)


def hanging(*nodes: Mapping[str, object], scene: Sequence[int] = ()) -> bytes:
    return models.pack({"asset": {"version": "2.0"}, "scenes": [{"nodes": list(scene)}], "nodes": list(nodes)})


def standing_for(times: int) -> bytes:
    glb = models.Glb()
    mesh = glb.add(models.CUBE)
    glb.accessors.append({"componentType": 5126, "count": times, "type": "VEC3"})
    glb.node("many", mesh, extensions={"EXT_mesh_gpu_instancing": {"attributes": {"TRANSLATION": len(glb.accessors) - 1}}})
    return glb.bytes(extensionsUsed=["EXT_mesh_gpu_instancing"])


def bringing(**changes: object) -> bytes:
    glb = models.Glb()
    glb.node("n", glb.add(models.CUBE))
    return glb.bytes(**changes)


MEDIA = {"MPEG_media": {"media": [{"alternatives": [{"uri": "file:///etc/passwd"}]}]}}
MATRICES = {"componentType": 5126, "count": 1_000_000, "type": "MAT4"}
CHANGES = {"count": 2**40, "indices": {"bufferView": 0, "componentType": 5125}, "values": {"bufferView": 0}}

DRACO = "KHR_draco_mesh_compression"
MOVEMENT = {"samplers": [{"input": 1, "output": 0}], "channels": [{"sampler": 0, "target": {"node": 0, "path": "scale"}}]}

HOSTILE_MODELS: list[tuple[str, Callable[[], bytes], str]] = [
    ("two billion points in a few hundred bytes", lambda: claiming(2_000_000_000), "BUDGET_EXCEEDED"),
    ("a hundred million points, all zero", lambda: claiming(100_000_000), "BUDGET_EXCEEDED"),
    ("one small mesh placed 100,000 times", lambda: instanced(100_000), "BUDGET_EXCEEDED"),
    ("more objects than a job may hold", lambda: instanced(4_097), "BUDGET_EXCEEDED"),
    ("an image outside the file", lambda: outside("../../etc/passwd"), "PATH_REFUSED"),
    ("an image on the network", lambda: outside("https://example.com/a.png"), "PATH_REFUSED"),
    # Blender takes an address that says `data:` and not `;base64,` for a path, and tidies the first part of it away
    ("an image outside the file, called data", lambda: outside("data:x/../../../secret.png"), "PATH_REFUSED"),
    ("a buffer outside the file, called data", lambda: models.pack({"buffers": [{"uri": "data:,/../../secret", "byteLength": 9}]}), "PATH_REFUSED"),
    ("one list of points under 2,000 shapes", lambda: reusing(meshes=one_mesh({"targets": [{"POSITION": 0}] * 2_000})), "BUDGET_EXCEEDED"),
    ("one list of points in 2,000 sets of lines", lambda: reusing(meshes=one_mesh({"mode": 1}, 2_000)), "BUDGET_EXCEEDED"),
    ("one list of moments in 80 movements", lambda: reusing(meshes=one_mesh({}), animations=[MOVEMENT] * 80), "BUDGET_EXCEEDED"),
    ("a packed list of eight gigabytes", lambda: packed("EXT_meshopt_compression", {"count": 2**25, "byteStride": 256}), "BUDGET_EXCEEDED"),
    ("a packed list below nothing", lambda: packed("KHR_meshopt_compression", {"count": -1, "byteStride": -(2**40)}), "INPUT_MISMATCH"),
    ("a mesh whose size is inside its packing", lambda: reusing(meshes=one_mesh({"extensions": {DRACO: {}}})), "BUDGET_EXCEEDED"),
    ("one small mesh said to stand for a million", lambda: standing_for(1_000_000), "BUDGET_EXCEEDED"),
    ("an address an extension brings", lambda: bringing(extensions=MEDIA), "PATH_REFUSED"),
    ("forty lists of the same bytes, that nothing uses", lambda: many_lists(*[{**MATRICES, "bufferView": 0}] * 40), "BUDGET_EXCEEDED"),
    ("a list of a kind nobody knows", lambda: many_lists({**MATRICES, "type": "constructor"}), "INPUT_MISMATCH"),
    ("a list that changes more than it holds", lambda: many_lists({**MATRICES, "count": 3, "sparse": CHANGES}), "INPUT_MISMATCH"),
    ("a list that changes less than nothing", lambda: many_lists({**MATRICES, "count": 3, "sparse": {**CHANGES, "count": -(2**40)}}), "INPUT_MISMATCH"),
    ("a node that is its own ancestor", lambda: hanging({"children": [1]}, {"children": [0]}), "INPUT_MISMATCH"),
    ("a branch that hangs from two places", lambda: hanging({"children": [2]}, {"children": [2]}, {}, scene=[0, 1]), "INPUT_MISMATCH"),
    ("a node that names a child from the end", lambda: hanging({"children": [-1]}, {}, scene=[0]), "INPUT_MISMATCH"),
    ("a scene that names one node a thousand times", lambda: bringing(scenes=[{"nodes": [0] * 1_000}]), "INPUT_MISMATCH"),
    ("a scene that names what hangs from another", lambda: hanging({"children": [1]}, {}, scene=[0, 1]), "INPUT_MISMATCH"),
    ("a small picture that says it is a hundred thousand wide", lambda: pictured(models.png(100_000, 4)), "BUDGET_EXCEEDED"),
    ("pictures that are small alone and too much together", lambda: pictured(models.png(16_384, 16_384), 2), "BUDGET_EXCEEDED"),
    ("a thousand small pictures of the same two megabytes", lambda: pictured(models.png(4, 4) + bytes(2 * 1024 * 1024), 1_000), "BUDGET_EXCEEDED"),
    ("a picture that is none", lambda: bringing(images=[{"uri": "data:image/png;base64,AAAA"}]), "INPUT_MISMATCH"),
    ("a picture whose data is no base64", lambda: bringing(images=[{"uri": "data:image/png;base64,!!!!"}]), "INPUT_MISMATCH"),
    ("a picture past the end of the file", lambda: bringing(images=[{"bufferView": 0}], bufferViews=[{"buffer": 0, "byteLength": 2**33}]), "INPUT_MISMATCH"),
    ("a key twice, once spelt with an escape", lambda: models.pack(TWO_IMAGES.replace(b'"images":[{', b'"im\\u0061ges":[{')), "INPUT_MISMATCH"),
    ("a number past every float", lambda: models.pack(b'{"asset":{"version":"2.0"},"nodes":[{"translation":[1e999,0,0]}]}'), "INPUT_MISMATCH"),
    ("text that is no UTF-8", lambda: models.pack(b'{"asset":{"version":"2.0","copyright":"\xff\xff"}}'), "INPUT_MISMATCH"),
    ("cut in the middle", lambda: CUBE["a.glb"][:200], "INPUT_MISMATCH"),
    ("empty", lambda: b"", "INPUT_MISMATCH"),
    ("plain glTF under a GLB's name", lambda: b'{"asset": {"version": "2.0"}, "buffers": [{"uri": "../secret"}]}', "INPUT_MISMATCH"),
    ("a key twice, so that two readers see two files", lambda: models.pack(TWO_IMAGES), "INPUT_MISMATCH"),
    ("50,000 nested brackets", lambda: models.pack(b'{"asset":' + b"[" * 50_000 + b"]" * 50_000 + b"}"), "INPUT_MISMATCH"),
    ("NaN in its JSON", lambda: models.pack(b'{"asset":{"version":"2.0"},"nodes":[{"translation":[NaN,0,0]}]}'), "INPUT_MISMATCH"),
    ("a count that is no number", lambda: models.pack({"accessors": [{"count": "9"}]}), "INPUT_MISMATCH"),
    ("a mesh that is not there", lambda: models.pack({"nodes": [{"mesh": 7}]}), "INPUT_MISMATCH"),
    ("a JSON longer than the file", lambda: CUBE["a.glb"][:12] + struct.pack("<I", 2**31) + CUBE["a.glb"][16:], "INPUT_MISMATCH"),
]


@pytest.mark.parametrize(("model", "code"), [h[1:] for h in HOSTILE_MODELS], ids=[h[0] for h in HOSTILE_MODELS])
def test_a_hostile_model_is_refused_before_blender_reads_it(tmp_path: Path, model: Callable[[], bytes], code: str) -> None:
    inputs = {"a.glb": model()}
    assert refused(tmp_path, document(inputs, load()), inputs)[:3] == (EXIT_REFUSED, "REFUSED", code)


PICTURE = "data:image/png;base64," + base64.b64encode(models.png(4_096, 4_096)).decode()


def test_an_address_in_the_author_s_own_notes_is_nobody_s_to_follow(tmp_path: Path) -> None:
    path = tmp_path / "a.glb"
    path.write_bytes(bringing(extras={"uri": "https://example.com/where-i-got-it"}))
    admit(str(path), 1_000_000)


@pytest.mark.parametrize(
    ("picture", "code"),
    [(b"no picture at all, but long enough to look at", "INPUT_MISMATCH"), (models.png(16_385, 1), "BUDGET_EXCEEDED"), (models.png(0, 5), "INPUT_MISMATCH")],
    ids=["no picture", "one too wide", "one of no size"],
)
def test_a_picture_is_looked_at_before_blender_opens_it(tmp_path: Path, picture: bytes, code: str) -> None:
    inputs = {**CUBE, "a.png": picture}
    assert refused(tmp_path, document(inputs, load(), command("material.assign_maps", baseColour="in/a.png")), inputs)[2] == code


def test_a_model_within_every_bound_is_let_in(tmp_path: Path) -> None:
    # the largest a job may bring by default, no two triangles sharing a point, with everything a point can carry
    lists: Lists = [
        {"componentType": 5126, "count": 2_999_997, "type": kind, "bufferView": 0} for kind in ("VEC3", "VEC3", "VEC4", "VEC2", "VEC2", "VEC4", "VEC2", "VEC4")
    ]
    names = ("POSITION", "NORMAL", "TANGENT", "TEXCOORD_0", "TEXCOORD_1", "COLOR_0", "TEXCOORD_2", "COLOR_1")
    meshes = [{"primitives": [{"attributes": {name: i for i, name in enumerate(names)}}]}]
    path = tmp_path / "a.glb"
    path.write_bytes(models.pack({"nodes": [{"mesh": 0}], "meshes": meshes, "accessors": lists, "images": [{"uri": PICTURE}] * 3}))
    admit(str(path), 1_000_000)


@pytest.mark.parametrize(
    "model",
    [
        lambda: reusing(meshes=one_mesh({"targets": [{"POSITION": 0}] * 40})),  # Blender 5.2.6 was past nine when it was stopped
        lambda: reusing(meshes=one_mesh({}), animations=[MOVEMENT] * 3),
        lambda: claiming(15_000_000),
    ],
    ids=["40 shapes", "nine million moments", "five million triangles"],
)
def test_what_blender_would_need_more_than_four_gigabytes_for_is_refused(tmp_path: Path, model: Callable[[], bytes]) -> None:
    inputs = {"a.glb": model()}
    assert refused(tmp_path, document(inputs, load(), budget={**BUDGET, "triangles": 5_000_000}), inputs)[2] == "BUDGET_EXCEEDED"


def test_models_that_fit_alone_are_refused_together(tmp_path: Path) -> None:
    heavy = reusing(meshes=one_mesh({"targets": [{"POSITION": 0}] * 4}))
    alone, both = {"a.glb": heavy}, {"a.glb": heavy, "b.glb": heavy}
    path = tmp_path / "a.glb"
    path.write_bytes(heavy)
    admit(str(path), 1_000_000)
    assert refused(tmp_path / "2", document(both, load(), load("in/b.glb", "second")), both)[2] == "BUDGET_EXCEEDED"
    assert refused(tmp_path / "1", document(alone, load(), load("in/a.glb", "again")), alone)[2] == "BUDGET_EXCEEDED"


def test_an_instanced_mesh_counts_as_often_as_it_is_placed(tmp_path: Path) -> None:
    glb = models.Glb()
    mesh = glb.add(models.CUBE)
    offsets = glb._accessor(struct.pack("<300f", *range(300)), 5126, 100, "VEC3")
    glb.node("many", mesh, extensions={"EXT_mesh_gpu_instancing": {"attributes": {"TRANSLATION": offsets}}})
    inputs = {"a.glb": glb.bytes(extensionsUsed=["EXT_mesh_gpu_instancing"])}
    job = document(inputs, load(), budget={**BUDGET, "triangles": 1_199})
    assert refused(tmp_path, job, inputs)[2] == "BUDGET_EXCEEDED"


@pytest.mark.parametrize("linked", ["job.json", "in/a.glb", "in"])
def test_a_link_is_refused_wherever_it_stands_and_whatever_it_leads_to(tmp_path: Path, linked: str) -> None:
    folder = lay_out(tmp_path / "job", document(CUBE, load()), CUBE)
    elsewhere = tmp_path / "elsewhere"
    os.rename(folder / linked, elsewhere)
    os.symlink(elsewhere, folder / linked)
    outcome = attempt(folder)
    assert (outcome.exit, outcome.code) == (EXIT_REFUSED, "PATH_REFUSED")


def test_a_folder_in_the_inputs_is_no_input(tmp_path: Path) -> None:
    folder = lay_out(tmp_path / "job", document(CUBE, load()), CUBE)
    (folder / "in" / "more").mkdir()
    assert attempt(folder).code == "PATH_REFUSED"


def test_a_job_that_is_not_there_is_unreadable(tmp_path: Path) -> None:
    folder = lay_out(tmp_path / "job", b"{}", {})
    (folder / "job.json").unlink()
    outcome = attempt(folder)
    assert (outcome.code, outcome.result["jobId"]) == ("JOB_UNREADABLE", None)


def test_a_refusal_names_its_job_where_the_job_said_who_it_is(tmp_path: Path) -> None:
    assert attempt(lay_out(tmp_path / "a", {"jobId": "job-7"}, {})).result["jobId"] == "job-7"
    assert attempt(lay_out(tmp_path / "b", {"jobId": "../7"}, {})).result["jobId"] is None


def test_a_refusal_says_where_the_fault_is_and_not_what_was_there(tmp_path: Path) -> None:
    detail = refused(tmp_path, document(CUBE, load(), command("asset.import", "two", file="in/a.glb", planted="as it was")))[3]
    assert detail == "not a job at /commands/1/params (a member nobody asked for)"


def test_a_folder_with_a_result_is_left_as_it_is(tmp_path: Path) -> None:
    folder = lay_out(tmp_path / "job", document(CUBE, load()), CUBE)
    (folder / "result.json").write_text('{"status": "SUCCEEDED"}')
    assert run_job(str(folder)) == EXIT_REFUSED
    assert (folder / "result.json").read_text() == '{"status": "SUCCEEDED"}'
    assert sorted(os.listdir(folder)) == ["in", "job.json", "result.json"]


def test_a_folder_with_an_out_is_refused(tmp_path: Path) -> None:
    folder = lay_out(tmp_path / "job", document(CUBE, load()), CUBE)
    (folder / "out").mkdir()
    (folder / "out" / "a.glb").write_bytes(b"from an earlier try")
    outcome = attempt(folder)
    assert (outcome.exit, outcome.code) == (EXIT_REFUSED, "JOB_INVALID")


def test_the_runner_s_own_mistake_is_internal_and_names_no_folder(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    def broken(folder: str, job: object) -> None:
        raise ValueError(f"at {folder}")

    monkeypatch.setattr("ink.run.jobs.check_inputs", broken)
    outcome = attempt(lay_out(tmp_path / "job", document(CUBE, load()), CUBE))
    assert (outcome.exit, outcome.result["error"]) == (EXIT_REFUSED, {"code": "INTERNAL", "detail": "ValueError"})


@pytest.mark.parametrize(("found", "kind"), [(float("nan"), "ValueError"), ("\ud800", "UnicodeEncodeError")])
def test_a_figure_json_cannot_hold_still_leaves_a_result(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, found: object, kind: str) -> None:
    def measures(place: object, params: object, report: Report) -> None:
        report.metrics["size"] = found

    known = ModuleType("ink.commands")
    monkeypatch.setattr(known, "COMMANDS", {"scene.describe": measures}, raising=False)
    monkeypatch.setattr(known, "start", lambda *_: None, raising=False)
    monkeypatch.setitem(sys.modules, "ink.commands", known)
    monkeypatch.setattr(ink, "commands", known, raising=False)
    outcome = attempt(lay_out(tmp_path / "job", document({}, command("scene.describe")), {}))
    result = outcome.result
    assert (outcome.exit, result["status"], result["error"], result["outputs"]) == (EXIT_FAILED, "FAILED", {"code": "INTERNAL", "detail": kind}, [])
    assert [set(c) for c in result["commands"]] == [{"id", "name", "status", "seconds"}]


@pytest.mark.parametrize("arguments", [[], ["--job"], ["--job", "/nowhere"], ["--python", "x.py"], ["--job", ".", "more"]])
def test_the_command_line_takes_a_job_folder_and_nothing_else(arguments: list[str]) -> None:
    assert runner.main(["blender", "--background", "--", *arguments]) == EXIT_USAGE


def test_the_exit_codes_are_the_five_the_host_knows() -> None:
    assert (EXIT_DONE, EXIT_USAGE, EXIT_REFUSED, EXIT_FAILED) == (0, 2, 4, 5)  # 3 is Blender's own, for a Python error


def test_an_fbx_nobody_here_wrote_is_refused_before_blender_sees_it(tmp_path: Path) -> None:
    given = {"a.fbx": b"Kaydara FBX Binary\x20\x20\x00\x1a\x00" + bytes(200)}
    assert refused(tmp_path, document(given, load("in/a.fbx")), given)[2] == "INPUT_MISMATCH"
