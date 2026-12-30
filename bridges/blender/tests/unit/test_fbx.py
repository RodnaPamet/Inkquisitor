# SPDX-License-Identifier: GPL-3.0-or-later
"""An FBX is read before Blender sees it, and only one of the kind this runner writes gets past. No Blender here: each file is
made byte by byte."""

import struct
import tracemalloc
import zlib
from collections.abc import Sequence
from pathlib import Path

import pytest
from ink import fbx
from ink.stop import Stop

Value = tuple[bytes, bytes]
MAGIC = b"Kaydara FBX Binary\x20\x20\x00\x1a\x00"


def number(value: int) -> Value:
    return b"L", struct.pack("<q", value)


def text(value: bytes) -> Value:
    return b"S", struct.pack("<I", len(value)) + value


def listed(kind: bytes, form: str, values: Sequence[float], says: int | None = None, packed: bool = True) -> Value:
    raw = struct.pack(f"<{len(values)}{form}", *values)
    stored = zlib.compress(raw) if packed else raw
    return kind, struct.pack("<III", len(values) if says is None else says, int(packed), len(stored)) + stored


class Part:
    def __init__(self, name: bytes, *values: Value, children: Sequence["Part"] = ()) -> None:
        self.name, self.values, self.children = name, values, children

    def bytes(self, at: int) -> bytes:
        values = b"".join(kind + raw for kind, raw in self.values)
        head = 13 + len(self.name)
        inner = b""
        for child in self.children:
            inner += child.bytes(at + head + len(values) + len(inner))
        inner += bytes(13) if self.children else b""
        return struct.pack("<IIIB", at + head + len(values) + len(inner), len(self.values), len(values), len(self.name)) + self.name + values + inner


def thing(name: bytes, one: int, kind: bytes, *children: Part, called: bytes = b"A") -> Part:
    return Part(name, number(one), text(called + b"\0\x01" + name), text(kind), children=children)


def faces(*corners: int) -> Part:
    return Part(b"PolygonVertexIndex", listed(b"i", "i", corners))


def link(child: int, parent: int) -> Part:
    return Part(b"C", text(b"OO"), number(child), number(parent))


def whole(objects: Sequence[Part], links: Sequence[Part] = (), hour: bytes = b"noon", version: int = 7400) -> bytes:
    data = MAGIC + struct.pack("<I", version)
    for part in (
        Part(b"FBXHeaderExtension", text(hour)),
        Part(b"CreationTime", text(hour)),
        Part(b"Objects", children=objects),
        Part(b"Connections", children=links),
    ):
        data += part.bytes(len(data))
    return data + bytes(13)


def crate(first: int = 100, hour: bytes = b"noon", called: bytes = b"A") -> bytes:
    """Two triangles and a face of four corners, placed twice."""
    mesh = thing(b"Geometry", first, b"Mesh", faces(0, 1, -3, 0, 2, -4, 0, 1, 2, -4))
    placed = [thing(b"Model", first + i, b"Mesh", called=called) for i in (1, 2)]
    return whole([mesh, *placed, thing(b"Material", first + 3, b"")], [link(first, first + 1), link(first, first + 2), link(first + 3, first + 1)], hour)


def saved(folder: Path, data: bytes) -> str:
    path = folder / "a.fbx"
    path.write_bytes(data)
    return str(path)


def test_the_triangles_are_counted_as_often_as_they_stand(tmp_path: Path) -> None:
    top = fbx.read(saved(tmp_path, crate()))
    assert (fbx.triangles(top), fbx.models(top)) == (8, 2)
    assert fbx.admit(saved(tmp_path, crate()), 8) > 0
    with pytest.raises(Stop) as stop:
        fbx.admit(saved(tmp_path, crate()), 7)
    assert stop.value.code == "BUDGET_EXCEEDED"


def test_the_hour_and_the_numbers_of_things_are_no_content(tmp_path: Path) -> None:
    def content(data: bytes) -> str:
        return fbx.content_sha256(fbx.read(saved(tmp_path, data)))

    assert content(crate()) == content(crate(hour=b"midnight")) == content(crate(first=7_000))
    assert content(crate()) != content(crate(called=b"B"))


def refused(tmp_path: Path, data: bytes) -> str:
    with pytest.raises(Stop) as stop:
        fbx.admit(saved(tmp_path, data), 1_000)
    assert stop.value.code == "INPUT_MISMATCH"
    return stop.value.detail


@pytest.mark.parametrize(
    "extra",
    [
        thing(b"Video", 9, b"Clip", Part(b"Filename", text(b"/etc/passwd"))),
        thing(b"Texture", 9, b""),
        thing(b"Deformer", 9, b"Skin"),
        thing(b"AnimationStack", 9, b""),
        thing(b"Model", 9, b"LimbNode"),
        thing(b"Model", 9, b"Camera"),
        thing(b"Geometry", 9, b"Shape"),
        thing(b"Pose", 9, b"BindPose"),
        thing(b"CacheFile", 9, b""),
        Part(b"Model", text(b"no number")),
    ],
    ids=lambda p: p.name.decode() + str(p.values[-1][1][-4:]),
)
def test_what_our_own_exporter_never_writes_is_refused(tmp_path: Path, extra: Part) -> None:
    detail = refused(tmp_path, whole([thing(b"Geometry", 1, b"Mesh", faces(0, 1, -3)), thing(b"Model", 2, b"Mesh"), extra], [link(1, 2)]))
    assert "passwd" not in detail


def nested(times: int) -> Part:
    part = Part(b"X")
    for _ in range(times):
        part = Part(b"X", children=[part])
    return part


@pytest.mark.parametrize(
    "data",
    [
        b"",
        MAGIC,
        b"; FBX 7.4.0 project file\n",
        whole([], version=7500),
        crate()[:-40],
        crate()[:200],
        whole([nested(40)]),
        whole([thing(b"Geometry", 1, b"Mesh")]),
        whole([thing(b"Geometry", 1, b"Mesh", faces(-1, -1, -1))]),
        whole([Part(b"A", (b"Q", b""))]),
        whole([Part(b"A", listed(b"d", "d", [1, 2], says=3))]),
        whole([Part(b"A", listed(b"d", "d", [1, 2], says=3, packed=False))]),
        whole([Part(b"A", (b"i", struct.pack("<III", 1, 1, 4) + b"junk"))]),
        whole([Part(b"A", (b"i", struct.pack("<III", 1, 7, 4) + b"junk"))]),
        whole([Part(b"A", (b"S", struct.pack("<I", 0xFFFFFFFF)))]),
    ],
    ids=range(15),
)
def test_what_is_not_shaped_as_it_should_be_is_refused(tmp_path: Path, data: bytes) -> None:
    refused(tmp_path, data)


def test_a_part_that_ends_before_it_began_goes_round_no_circle(tmp_path: Path) -> None:
    data = bytearray(crate())
    data[len(MAGIC) + 4 : len(MAGIC) + 8] = struct.pack("<I", 5)
    refused(tmp_path, bytes(data))


def test_a_list_that_unpacks_to_far_more_than_it_is_never_does(tmp_path: Path) -> None:
    zeros = zlib.compress(bytes(200_000_000), 9)
    honest = whole([Part(b"A", (b"d", struct.pack("<III", 500_000_000, 1, len(zeros)) + zeros))])
    lying = whole([Part(b"A", (b"d", struct.pack("<III", 2, 1, len(zeros)) + zeros))])
    for data in (honest, lying):
        path = saved(tmp_path, data)
        tracemalloc.start()
        with pytest.raises(Stop):
            fbx.admit(path, 1_000)
        most = tracemalloc.get_traced_memory()[1]
        tracemalloc.stop()
        assert most < 5_000_000
