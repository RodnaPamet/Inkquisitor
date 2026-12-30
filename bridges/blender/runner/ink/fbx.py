# SPDX-License-Identifier: GPL-3.0-or-later
"""An FBX of the kind this runner writes, read from its bytes: how much it holds, and what stands in it whatever the hour.

An FBX can hold far more than a model: movement, bones, pictures, and the places of files it wants opened. Blender's own
exporter writes none of that when it is asked for a still model without its pictures, so a file that has any of it is not
one of ours, and is refused before Blender sees it. An FBX from anywhere else is not read here at all.

Two exports of one model are not the same bytes: the file says when it was made. So two of them are compared by
`content_sha256`: everything in the file but its header and its hour, each thing's own number replaced by its turn.
"""

import hashlib
import os
import struct
import zlib
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass
from typing import Any, Final

from . import glb
from .stop import Stop

_HEAD: Final = b"Kaydara FBX Binary\x20\x20\x00\x1a\x00"
_VERSION: Final = 7400
"""The one Blender writes. A newer one counts its places in eight bytes."""
FILE_BYTES_MAX: Final = 512 * 1024 * 1024
_HELD_BYTES_MAX: Final = 1024 * 1024 * 1024
"""What all its lists may be once they are unpacked."""
_DEEP: Final = 16
_NODES_MAX: Final = 500_000
_NODE: Final = struct.Struct("<IIIB")
_PLAIN: Final[Mapping[bytes, struct.Struct]] = {
    k: struct.Struct(f) for k, f in ((b"C", "<B"), (b"Y", "<h"), (b"I", "<i"), (b"F", "<f"), (b"D", "<d"), (b"L", "<q"))
}
_LISTS: Final[Mapping[bytes, int]] = {b"b": 1, b"i": 4, b"f": 4, b"l": 8, b"d": 8}
_KNOWN: Final[Mapping[str, frozenset[bytes]]] = {
    "Model": frozenset({b"Mesh", b"Null"}),
    "Geometry": frozenset({b"Mesh"}),
    "NodeAttribute": frozenset({b"Null"}),
    "Material": frozenset({b""}),
}
"""What stands in the file, and of which kind."""
_HOUR: Final = frozenset({"FBXHeaderExtension", "FileId", "CreationTime"})


class NotOurs(Exception):
    """The bytes are no FBX, or none that this runner would have written."""


@dataclass(frozen=True)
class Node:
    name: str
    values: Sequence[tuple[bytes, Any]]
    """Each with its kind. A list is the bytes of its numbers, unpacked."""
    children: Sequence["Node"]

    def child(self, name: str) -> "Node | None":
        return next((c for c in self.children if c.name == name), None)


@dataclass
class _Reader:
    data: bytes
    at: int = 0
    held: int = 0
    nodes: int = 0

    def take(self, count: int) -> bytes:
        if count > len(self.data) - self.at:
            raise NotOurs("it ends too soon")
        self.at += count
        return self.data[self.at - count : self.at]

    def value(self) -> tuple[bytes, Any]:
        kind = self.take(1)
        if kind in _PLAIN:
            plain = _PLAIN[kind]
            return kind, plain.unpack(self.take(plain.size))[0]
        if kind in (b"S", b"R"):
            return kind, self.take(int.from_bytes(self.take(4), "little"))
        if kind not in _LISTS:
            raise NotOurs("a value of no known kind")
        count, packed, size = struct.unpack("<III", self.take(12))
        wanted = count * _LISTS[kind]
        self.held += wanted
        if self.held > _HELD_BYTES_MAX or packed > 1 or (not packed and size != wanted):
            raise NotOurs("a list that is longer than it may be")
        raw = self.take(size)
        if packed:
            unpack = zlib.decompressobj()
            try:
                # no further than it said it is
                raw = unpack.decompress(raw, wanted + 1)
            except zlib.error:
                raise NotOurs("a list that cannot be unpacked") from None
        if len(raw) != wanted:
            raise NotOurs("a list that is not as long as it says")
        return kind, raw

    def node(self, deep: int) -> Node | None:
        end, count, size, name_length = _NODE.unpack(self.take(_NODE.size))
        if end == 0:
            return None
        self.nodes += 1
        if deep > _DEEP or self.nodes > _NODES_MAX or not self.at < end <= len(self.data):
            raise NotOurs("its parts do not fit into each other")
        name = self.take(name_length).decode("ascii", "replace")
        first = self.at
        values = []
        for _ in range(count):
            values.append(self.value())
            if self.at > first + size:
                break
        if self.at != first + size or len(values) != count:
            raise NotOurs("a part that is not as long as it says")
        children = []
        while self.at < end:
            child = self.node(deep + 1)
            if child is None:
                break
            children.append(child)
        if self.at != end:
            raise NotOurs("a part that does not end where it says")
        return Node(name, values, children)


def read(path: str) -> Sequence[Node]:
    """The file's top parts."""
    with open(path, "rb") as f:
        size = os.fstat(f.fileno()).st_size
        if size > FILE_BYTES_MAX:
            raise NotOurs("its length")
        data = f.read(size)
    if data[: len(_HEAD)] != _HEAD or data[len(_HEAD) : len(_HEAD) + 4] != _VERSION.to_bytes(4, "little"):
        raise NotOurs("its header")
    reader = _Reader(data, len(_HEAD) + 4)
    top = []
    while (node := reader.node(0)) is not None:
        top.append(node)
    return top


def _things(top: Sequence[Node]) -> Sequence[Node]:
    return next((n.children for n in top if n.name == "Objects"), ())


def _of(thing: Node) -> tuple[int, bytes]:
    """Its number in the file, and its kind."""
    kinds = [k for k, _ in thing.values]
    if kinds != [b"L", b"S", b"S"]:
        raise NotOurs("a thing with no number and kind")
    return thing.values[0][1], thing.values[2][1]


def _corners(geometry: Node) -> int:
    """The triangles of one mesh. The last corner of each face is stored as a number below nothing."""
    corners = geometry.child("PolygonVertexIndex")
    if corners is None or len(corners.values) != 1 or corners.values[0][0] != b"i":
        raise NotOurs("a mesh with no faces")
    raw: bytes = corners.values[0][1]
    faces = sum(1 for high in raw[3::4] if high & 0x80)
    count = len(raw) // 4 - 2 * faces
    if count < faces:
        raise NotOurs("a face of less than three corners")
    return count


def _links(top: Sequence[Node]) -> Iterator[tuple[int, int]]:
    for node in next((n.children for n in top if n.name == "Connections"), ()):
        if node.name == "C" and [k for k, _ in node.values] == [b"S", b"L", b"L"]:
            yield node.values[1][1], node.values[2][1]


def refuse_what_is_not_ours(top: Sequence[Node]) -> None:
    for thing in _things(top):
        if _of(thing)[1] not in _KNOWN.get(thing.name, ()):
            raise NotOurs(f"it holds a {''.join(c for c in thing.name if c.isalnum())[:40]} no file of ours has")


def models(top: Sequence[Node]) -> int:
    return sum(1 for t in _things(top) if t.name == "Model")


def triangles(top: Sequence[Node]) -> int:
    """As often as each mesh stands in the model."""
    of = {_of(t)[0]: _corners(t) for t in _things(top) if t.name == "Geometry"}
    placed = {_of(t)[0] for t in _things(top) if t.name == "Model"}
    return sum(of[mesh] for mesh, model in _links(top) if mesh in of and model in placed)


def content_sha256(top: Sequence[Node]) -> str:
    turns: dict[int, int] = {}
    digest = hashlib.sha256()

    def add(node: Node) -> None:
        digest.update(f"({node.name}:{len(node.values)}:{len(node.children)}".encode())
        for kind, stored in node.values:
            value = turns.setdefault(stored, len(turns)) if kind == b"L" else stored
            raw = value if isinstance(value, bytes) else repr(value).encode()
            digest.update(kind + str(len(raw)).encode() + b":" + raw)
        for child in node.children:
            add(child)
        digest.update(b")")

    for node in top:
        if node.name not in _HOUR:
            add(node)
    return digest.hexdigest()


def admit(path: str, triangles_max: int) -> int:
    """Refuses a file this runner would not have written, or one larger than the job. Answers about how many bytes Blender will make of it."""
    try:
        top = read(path)
        refuse_what_is_not_ours(top)
        count, held = triangles(top), models(top)
    except NotOurs as fault:
        raise Stop("INPUT_MISMATCH", f"an FBX that is not one of ours: {fault}") from None
    if count > triangles_max or held > glb.OBJECTS_MAX:
        raise Stop("BUDGET_EXCEEDED", "an FBX says it holds more than the job may")
    return count * glb.TRIANGLE_BYTES + sum(len(v) for t in _things(top) for c in _every(t) for _, v in c.values if isinstance(v, bytes)) * 4


def _every(node: Node) -> Iterator[Node]:
    yield node
    for child in node.children:
        yield from _every(child)
