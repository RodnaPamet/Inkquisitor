# SPDX-License-Identifier: GPL-3.0-or-later
"""A job folder is refused before Blender sees anything of it. No Blender here, on purpose: a job that got past the
reading would end INTERNAL, for want of one.
"""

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
    ("no command", lambda: document(CUBE), "JOB_INVALID"),
    ("a list for a job", lambda: b"[]", "JOB_INVALID"),
]


@pytest.mark.parametrize(("job", "code"), [h[1:] for h in HOSTILE_JOBS], ids=[h[0] for h in HOSTILE_JOBS])
def test_a_hostile_job_is_refused_with_its_code(tmp_path: Path, job: Callable[[], bytes | Mapping[str, object]], code: str) -> None:
    assert refused(tmp_path, job())[:3] == (EXIT_REFUSED, "REFUSED", code)


def test_there_are_at_least_the_seventeen_the_proof_had() -> None:
    assert len(HOSTILE_JOBS) >= 17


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


def test_a_model_within_every_bound_is_let_in(tmp_path: Path) -> None:
    # the largest a job may bring by default, no two triangles sharing a point, with everything a point can carry
    lists: Lists = [{"componentType": 5126, "count": 2_999_997, "type": kind, "bufferView": 0} for kind in ("VEC3", "VEC3", "VEC4", "VEC2", "VEC2", "VEC4")]
    names = ("POSITION", "NORMAL", "TANGENT", "TEXCOORD_0", "TEXCOORD_1", "COLOR_0")
    meshes = [{"primitives": [{"attributes": {name: i for i, name in enumerate(names)}}]}]
    path = tmp_path / "a.glb"
    path.write_bytes(models.pack({"nodes": [{"mesh": 0}], "meshes": meshes, "accessors": lists, "images": [{"uri": "data:image/png;base64,AAAA"}]}))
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
