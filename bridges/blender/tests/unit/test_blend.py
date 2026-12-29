# SPDX-License-Identifier: GPL-3.0-or-later
"""A `.blend` that would open another file is refused before Blender sees it. What Blender itself does with one is in
`tests/program/test_blend_opens_nothing.py`.
"""

import struct
from pathlib import Path

import pytest
from ink import blend
from ink.run import run_job
from support import blends, levels
from support.blends import OBJECT, Block, font, pack, texture
from support.folders import Outcome, command, document, lay_out


def refusal(folder: Path, data: bytes) -> tuple[str | None, str]:
    given = {"level.blend": data}
    outcome = Outcome(run_job(str(lay_out(folder, document(given, command("scene.describe", file="in/level.blend")), given))), folder, "")
    assert outcome.exit == 4
    return outcome.code, outcome.result["error"]["detail"]


def seen(folder: Path, data: bytes) -> blend.Seen:
    (folder / "a.blend").write_bytes(data)
    return blend.read(str(folder / "a.blend"))


def test_what_opens_nothing_else_is_let_in_and_counted(tmp_path: Path) -> None:
    text: Block = (b"TX", "Plain", b"import os")
    data = pack(OBJECT, OBJECT, text, font(b"<builtin>"), texture(0))
    found = seen(tmp_path, data)
    assert (found.objects, found.unpacked) == (2, len(data))


@pytest.mark.parametrize(
    ("block", "said"),
    [
        ((b"LI", "Plain", b""), "a linked library"),
        ((b"ID", "Plain", b""), "a linked library"),
        ((b"VO", "Plain", b""), "a volume"),
        ((b"CF", "Plain", b""), "a cache file"),
        ((b"QQ", "Plain", b""), "a kind of data that is not known here"),
        ((b"DATA", "MeshCacheModifierData", b"\0" * 8), "a mesh cache"),
        ((b"DATA", "PointCache", b"\0" * 8), "a simulation's cache"),
        ((b"DATA", "Plain", b"\0" * 1_048_570 + b"GeometryNodeImportSTL\0"), "a node that reads a file"),
        ((b"DATA", "Plain", b"GeometryNodeImageTexture\0"), "a node that reads a file"),
        ((b"DATA", "Plain", b"GeometryNodeSampleSoundFrequencies\0"), "a node that reads a file"),
        (texture(0x7F00), "a texture made of a picture"),
        (font(b"//fonts/a.ttf"), "a font"),
        (font(b"<builtin>x"), "a font"),
    ],
    ids=lambda v: v if isinstance(v, str) else None,
)
def test_what_would_open_another_file_is_refused_by_its_kind(tmp_path: Path, block: Block, said: str) -> None:
    assert refusal(tmp_path / "job", pack(OBJECT, block)) == ("OPENS_OTHER_FILES", f"the file would open another one: {said}")


WHOLE = pack(OBJECT)


@pytest.mark.parametrize(
    "data",
    [
        b"",
        b"glTF" * 20,
        pack(head=b"BLENDER-v405xxxxx"),
        WHOLE[:60],
        WHOLE[:-1],
        pack(dna=b"SDNAxxxx"),
        pack(dna=blends.names()[:-6]),
        blends.HEAD + blends.block(b"ENDB", "Plain", b""),
        blends.HEAD + struct.pack("<4siQqq", b"DATA", 0, 1, -5, 1),
        blends.HEAD + struct.pack("<4siQqq", b"DATA", 0, 1, 1 << 29, 1),
        b"\x28\xb5\x2f\xfd" + b"\x00" * 40,
    ],
    ids=[
        "empty",
        "a GLB",
        "another version",
        "cut",
        "cut at the end",
        "no names",
        "cut names",
        "names left out",
        "less than nothing",
        "longer than it is",
        "broken packing",
    ],
)
def test_what_is_no_blend_is_refused_as_none(tmp_path: Path, data: bytes) -> None:
    assert refusal(tmp_path / "job", data)[0] == "INPUT_MISMATCH"


def test_one_that_says_it_holds_too_much_is_not_read_to_the_end(tmp_path: Path) -> None:
    huge = blends.HEAD + struct.pack("<4siQqq", b"DATA", 0, 1, blend.BYTES_MAX, 1)
    assert refusal(tmp_path / "a", huge)[0] == "BUDGET_EXCEEDED"
    many = pack(*[OBJECT] * (blend.OBJECTS_MAX + 1))
    assert refusal(tmp_path / "b", many)[0] == "BUDGET_EXCEEDED"


def test_a_scene_is_opened_first_or_not_at_all(tmp_path: Path) -> None:
    given = {"level.blend": pack(OBJECT), "a.glb": b"x"}
    look = command("scene.describe", "look", file="in/level.blend")
    places = levels.level()
    kept = levels.kept(places)
    for number, commands in enumerate(
        [
            [levels.build(places), look],
            [look, levels.build(places)],
            [levels.build([*places, places[0]])],
            [levels.build([{**places[0], "size": None}])],
            [levels.build([{**places[-1], "size": [1, 1, 1]}])],
            [levels.build(kept)],
            [levels.build(places, release=["stairs000000"], earlier="in/level.blend")],
            [levels.build(places, release=["other0000000"])],
            [levels.build(places, earlier="in/a.glb")],
            [levels.build(places, blend="out/level.glb")],
            [levels.build(places, sheet="out/level.glb")],
            [command("asset.import", file="in/level.blend")],
        ]
    ):
        folder = lay_out(tmp_path / str(number), document(given, *commands), given)
        assert run_job(str(folder)) == 4, number
        assert Outcome(4, folder, "").code == "JOB_INVALID", number
