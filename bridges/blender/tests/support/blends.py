# SPDX-License-Identifier: GPL-3.0-or-later
"""`.blend` files written here, block by block, for what the runner reads before Blender does."""

import struct
from collections.abc import Sequence

HEAD = b"BLENDER17-01v0502"
Block = tuple[bytes, str, bytes]
"""A code, the struct it is of, and its bytes."""

_LENGTHS = {"Plain": 8, "char": 1, "VFont": 32, "Tex": 16, "MeshCacheModifierData": 8, "PointCache": 8}


def _padded(data: bytes) -> bytes:
    return data + b"\0" * (-len(data) % 4)


def _texts(word: bytes, texts: Sequence[str]) -> bytes:
    return word + struct.pack("<i", len(texts)) + _padded(b"".join(t.encode() + b"\0" for t in texts))


def names() -> bytes:
    """The list of structs. A `VFont` has a pointer and then its name, a `Tex` two pointers; every other one has a pointer alone."""
    types, members = list(_LENGTHS), ["*next", "name[24]", "*ima"]
    structs = [t for t in types if t != "char"]
    rows = b""
    for one in structs:
        more = {"VFont": [(types.index("char"), 1)], "Tex": [(types.index("Plain"), 2)]}
        fields = [(types.index("Plain"), 0), *more.get(one, [])]
        rows += struct.pack(f"<{2 + 2 * len(fields)}h", types.index(one), len(fields), *(v for f in fields for v in f))
    lengths = _padded(struct.pack(f"<{len(types)}h", *_LENGTHS.values()))
    return b"SDNA" + _texts(b"NAME", members) + _texts(b"TYPE", types) + b"TLEN" + lengths + b"STRC" + struct.pack("<i", len(structs)) + rows


def block(code: bytes, kind: str, data: bytes) -> bytes:
    structs = [t for t in _LENGTHS if t != "char"]
    return struct.pack("<4siQqq", code.ljust(4, b"\0"), structs.index(kind), 1, len(data), 1) + data


def pack(*blocks: Block, dna: bytes | None = None, head: bytes = HEAD) -> bytes:
    listed = b"".join(block(*b) for b in blocks)
    return head + listed + block(b"DNA1", "Plain", names() if dna is None else dna) + block(b"ENDB", "Plain", b"")


def font(name: bytes) -> Block:
    return (b"VF", "VFont", b"\0" * 8 + name.ljust(24, b"\0"))


def texture(picture: int) -> Block:
    """A texture, and the address of the picture it is made of."""
    return (b"TE", "Tex", struct.pack("<QQ", 0, picture))


OBJECT: Block = (b"OB", "Plain", b"\0" * 8)
