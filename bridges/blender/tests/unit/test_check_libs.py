# SPDX-License-Identifier: GPL-3.0-or-later
"""`check-libs.sh` names what is missing, and only that. A made-up `ldd` stands in for a machine without a desktop."""

import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "check-libs.sh"
HERE = "\tlibm.so.6 => /lib/x86_64-linux-gnu/libm.so.6 (0x00007f)\n"


def answer(tmp_path: Path, ldd: str, main: str | None = None) -> tuple[int, str]:
    (tmp_path / "ldd").write_text(f"#!/bin/sh\ncat <<'END'\n{ldd}END\n")
    (tmp_path / "ldd").chmod(0o755)
    (tmp_path / "blender").write_bytes(b"")
    line = ["bash", str(SCRIPT), main or str(tmp_path / "blender")]
    done = subprocess.run(line, env={"PATH": f"{tmp_path}:/usr/bin:/bin"}, capture_output=True, text=True, check=False)
    return done.returncode, done.stdout + done.stderr


def test_a_missing_library_is_named(tmp_path: Path) -> None:
    code, said = answer(tmp_path, HERE + "\tlibXrender.so.1 => not found\n\tlibGL.so.1 => not found\n")
    assert code == 1
    assert [line.strip() for line in said.splitlines()[1:]] == ["libXrender.so.1", "libGL.so.1"]


@pytest.mark.parametrize("ldd", [HERE, HERE + "\tlibze_loader.so.1 => not found\n\tlibcuda.so.1 => not found\n"])
def test_a_graphics_card_s_library_is_not_missed(tmp_path: Path, ldd: str) -> None:
    assert answer(tmp_path, ldd)[0] == 0


def test_a_program_that_is_not_there_is_no_pass(tmp_path: Path) -> None:
    assert answer(tmp_path, HERE, "/nowhere/blender")[0] == 2
