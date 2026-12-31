# SPDX-License-Identifier: GPL-3.0-or-later
"""The two ways these tests start the runner.

With `INK_BLENDER` naming the program, it is started as Inkquisitor starts it on Linux: bubblewrap, an emptied
environment, no network, one folder to write in. (Inkquisitor's own launcher is outside this folder and shares no code
with it.) Without it, the `bpy` wheel is Blender: a pull request's checks run that way, on the same tests.

With neither there is nothing to test against, and the run fails. It never passes by leaving tests out.
"""

import importlib.util
import os
import subprocess
import sys
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Final

from .folders import Outcome

RUNNER: Final = Path(__file__).resolve().parents[2] / "runner"
TIMEOUT_SECONDS: Final = 300
ENVIRONMENT: Final[Mapping[str, str]] = {"PATH": "/usr/bin", "LANG": "C.UTF-8", "TZ": "UTC", "PYTHONHASHSEED": "0"}

FLAGS: Final = ["--background", "--factory-startup", "--disable-autoexec", "--offline-mode", "--python-use-system-env", "--python-exit-code", "3"]


def program() -> Path | None:
    named = os.environ.get("INK_BLENDER")
    return Path(named).resolve() if named else None


def sandboxed(blender: Path, folder: Path, runner: Path, script: str, arguments: Sequence[str] = ()) -> list[str]:
    """Blender in bubblewrap, running `script` from the runner's folder. The job's folder is `/job` inside."""
    line = [os.environ.get("INK_BWRAP", "bwrap"), "--unshare-all", "--die-with-parent", "--new-session", "--cap-drop", "ALL"]
    line += ["--ro-bind", "/usr", "/usr"]
    for name in ("lib", "lib64", "bin"):
        line += ["--symlink", f"usr/{name}", f"/{name}"]
    line += ["--ro-bind", "/etc/ld.so.cache", "/etc/ld.so.cache", "--ro-bind", str(blender.parent), "/blender", "--ro-bind", str(runner), "/runner"]
    line += ["--proc", "/proc", "--dev", "/dev", "--remount-ro", "/dev", "--perms", "0700", "--size", "536870912", "--tmpfs", "/tmp"]
    line += ["--bind", str(folder), "/job", "--remount-ro", "/", "--clearenv"]
    for name, value in {**ENVIRONMENT, "HOME": "/tmp", "TMPDIR": "/tmp"}.items():
        line += ["--setenv", name, value]
    return [*line, "--chdir", "/job", "--", f"/blender/{blender.name}", *FLAGS, "--python", f"/runner/{script}", "--", *arguments]


def start(folder: Path) -> list[str]:
    blender = program()
    if blender is not None:
        return sandboxed(blender, folder, RUNNER, "runner.py", ["--job", "/job"])
    if importlib.util.find_spec("bpy") is None:
        raise RuntimeError("no Blender: set INK_BLENDER to the program, or install the bpy wheel (see the README)")
    return [sys.executable, str(RUNNER / "runner.py"), "--", "--job", str(folder)]


def scripted(folder: Path, text: str) -> None:
    """Runs a script of the test's own in the same Blender, as a person at work in a file: `HERE` is the job's folder."""
    blender = program()
    own = folder.parent / f"{folder.name}-script"
    own.mkdir(exist_ok=True)
    (own / "x.py").write_text(f"import bpy\nHERE = {'/job' if blender else str(folder)!r}\n{text}\n")
    line = sandboxed(blender, folder, own, "x.py") if blender else [sys.executable, str(own / "x.py")]
    done = subprocess.run(line, env={**os.environ, "HOME": str(own)}, capture_output=True, text=True, timeout=TIMEOUT_SECONDS, check=False)
    assert done.returncode == 0, done.stdout + done.stderr


def run(folder: Path) -> Outcome:
    # the program's environment is emptied by the sandbox; the wheel's is emptied here
    environment = {**ENVIRONMENT, "HOME": str(folder), "TMPDIR": str(folder)} if program() is None else {**os.environ, "INK_PLANTED": "planted"}
    done = subprocess.run(start(folder), env=environment, capture_output=True, text=True, timeout=TIMEOUT_SECONDS, check=False)
    return Outcome(done.returncode, folder, (done.stdout + done.stderr)[-4000:])
