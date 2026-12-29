# SPDX-License-Identifier: GPL-3.0-or-later
"""What only the program itself can show, in its sandbox: Blender's own arguments, what it can reach, and how it dies.

`INK_BLENDER` names the program and `INK_BWRAP` bubblewrap. Without the program every test here fails.
"""

import json
import os
import resource
import shutil
import signal
import subprocess
import time
from collections.abc import Iterator
from pathlib import Path

import pytest
from support import launch, models
from support.folders import BUDGET, command, document, lay_out, load


@pytest.fixture
def blender() -> Path:
    found = launch.program()
    assert found is not None, "INK_BLENDER names no program"
    return found


def script(folder: Path, text: str) -> Path:
    """A runner of the test's own, started exactly as ours is."""
    folder.mkdir()
    (folder / "x.py").write_text(text)
    return folder


def exit_of(line: list[str]) -> int:
    return subprocess.run(line, capture_output=True, timeout=120, check=False).returncode


def test_a_python_error_exits_3(blender: Path, tmp_path: Path) -> None:
    job = tmp_path / "job"
    job.mkdir()
    for name, text in {"raises": "raise ValueError", "syntax": "def (", "missing": ""}.items():
        runner = script(tmp_path / name, text)
        if name == "missing":
            (runner / "x.py").unlink()
        assert (name, exit_of(launch.sandboxed(blender, job, runner, "x.py"))) == (name, 3)


def test_the_flag_after_the_script_would_have_hidden_it(blender: Path, tmp_path: Path) -> None:
    """Why the arguments stand in the order they do."""
    job = tmp_path / "job"
    job.mkdir()
    line = launch.sandboxed(blender, job, script(tmp_path / "raises", "raise ValueError"), "x.py")
    at = line.index("--python-exit-code")
    flag, line = line[at : at + 2], line[:at] + line[at + 2 :]
    end = line.index("--python") + 2
    assert exit_of(line[:end] + flag + line[end:]) == 0


PROBE = """
import json, os, socket, sys
def tried(what):
    try:
        what()
        return "done"
    except OSError:
        return "refused"
def write(path):
    return lambda: open(path, "w").close()
answers = {
    "environment": sorted(os.environ),
    "network": tried(lambda: socket.create_connection(("1.1.1.1", 443), 2)),
    "interfaces": [name for _, name in socket.if_nameindex()],
    "job": tried(write("/job/x")),
    "outside": [tried(write(p)) for p in ("/x", "/usr/x", "/blender/x", "/runner/x", "/dev/x", "/dev/shm/x")],
    "home": os.path.exists("/home") or os.path.exists("/root") or os.path.exists("/etc/passwd"),
    "capabilities": next(l.split()[1] for l in open("/proc/self/status") if l.startswith("CapEff")),
}
json.dump(answers, open("/job/answers.json", "w"))
"""


def test_the_sandbox_holds_one_folder_to_write_in_and_nothing_of_the_caller_s(blender: Path, tmp_path: Path) -> None:
    job = tmp_path / "job"
    job.mkdir()
    line = launch.sandboxed(blender, job, script(tmp_path / "probe", PROBE), "x.py")
    planted = {**os.environ, "INK_PLANTED": "planted", "PYTHONPATH": "/planted", "BLENDER_USER_SCRIPTS": "/planted"}
    done = subprocess.run(line, env=planted, capture_output=True, text=True, timeout=120, check=False)
    assert done.returncode == 0, done.stdout + done.stderr
    answers = json.loads((job / "answers.json").read_text())
    ours = {"HOME", "LANG", "PATH", "PWD", "PYTHONHASHSEED", "TMPDIR", "TZ"}
    added = set(answers["environment"]) - ours
    assert not {name for name in added if name.startswith(("INK", "PYTHON")) or "PLANTED" in name}, added
    assert "BLENDER_USER_SCRIPTS" not in added
    assert (answers["network"], answers["interfaces"], answers["job"]) == ("refused", ["lo"], "done")
    assert answers["outside"] == ["refused"] * 6
    assert (answers["home"], int(answers["capabilities"], 16)) == (False, 0)


def still_running(runner: Path) -> Iterator[int]:
    """Every process started with this runner's folder: the sandbox, and Blender inside it."""
    for entry in Path("/proc").iterdir():
        try:
            if entry.name.isdigit() and str(runner) in (entry / "mountinfo").read_text() + (entry / "cmdline").read_text():
                yield int(entry.name)
        except OSError:
            continue


def test_a_job_killed_half_way_leaves_no_result_and_no_process(blender: Path, tmp_path: Path) -> None:
    big = models.grid(500)
    commands = [load(), *(command("export.gltf", f"e{i}", file=f"out/e{i}.glb") for i in range(40))]
    folder = lay_out(tmp_path / "job", document({"a.glb": big}, *commands), {"a.glb": big})
    # a copy of its own, so that its processes are told from every other Blender on the machine
    runner = Path(shutil.copytree(launch.RUNNER, tmp_path / "runner-of-this-test"))
    with subprocess.Popen(
        launch.sandboxed(blender, folder, runner, "runner.py", ["--job", "/job"]), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
    ) as started:
        deadline = time.monotonic() + 60
        while not (folder / "out" / "e0.glb").exists():
            assert started.poll() is None, "the job ended before it could be killed"
            assert time.monotonic() < deadline
            time.sleep(0.02)
        assert list(still_running(runner)), "this test cannot see Blender"
        started.send_signal(signal.SIGKILL)
        started.wait()
    deadline = time.monotonic() + 30
    while list(still_running(runner)):
        assert time.monotonic() < deadline, "Blender outlived its sandbox"
        time.sleep(0.05)
    assert not (folder / "result.json").exists()
    assert (folder / "out").exists()  # what is in it counts for nothing, and a second try in this folder is refused
    assert launch.run(folder).code == "JOB_INVALID"


def test_a_model_as_large_as_a_job_may_be_stays_under_four_gigabytes(tmp_path: Path) -> None:
    big = models.grid(707)
    commands = (load(), command("asset.validate", limits={}), command("render.sheet", file="out/s.png"), command("export.gltf", file="out/a.glb"))
    outcome = launch.run(lay_out(tmp_path / "job", document({"a.glb": big}, *commands, budget={**BUDGET, "triangles": 1_000_000}), {"a.glb": big}))
    assert outcome.done("export-gltf")["metrics"]["triangles"] == 999_698
    assert resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss < 4 * 1024 * 1024
