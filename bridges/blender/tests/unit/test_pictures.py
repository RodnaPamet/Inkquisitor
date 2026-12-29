# SPDX-License-Identifier: GPL-3.0-or-later
"""The size of a picture from its first bytes, with nothing of it unpacked."""

import struct

import pytest
from ink.pictures import size_of
from support import models

REST = b"\0" * 32


def jpeg(*parts: tuple[int, bytes]) -> bytes:
    return b"\xff\xd8" + b"".join(b"\xff" + bytes([mark]) + struct.pack(">H", len(data) + 2) + data for mark, data in parts) + REST


FRAME = struct.pack(">BHHB", 8, 600, 800, 3)


@pytest.mark.parametrize(
    ("data", "size"),
    [
        (models.png(), (2, 1)),
        # a table (C4) comes before the frame, and its number is among the frames'
        (jpeg((0xE0, b"JFIF"), (0xC4, b"\1" * 40), (0xC0, FRAME)), (800, 600)),
        (jpeg((0xE1, b"x" * 60_000), (0xC2, FRAME)), (800, 600)),
        (b"RIFF\0\0\0\0WEBPVP8X\x0a\0\0\0\0\0\0\0" + (799).to_bytes(3, "little") + (599).to_bytes(3, "little") + REST, (800, 600)),
        (b"RIFF\0\0\0\0WEBPVP8L\0\0\0\0\x2f" + (799 | 599 << 14).to_bytes(4, "little") + REST, (800, 600)),
        (b"RIFF\0\0\0\0WEBPVP8 \0\0\0\0\0\0\0\x9d\x01\x2a" + struct.pack("<HH", 800, 600) + REST, (800, 600)),
    ],
    ids=["png", "jpeg", "progressive jpeg after a long note", "webp, extended", "webp, lossless", "webp"],
)
def test_the_size_is_in_the_first_bytes(data: bytes, size: tuple[int, int]) -> None:
    assert size_of(data) == size


@pytest.mark.parametrize("data", [b"", b"no image", b"II*\0" + REST, b"RIFF\0\0\0\0WAVE" + REST, jpeg((0xE0, b"JFIF")), b"\xff" * 5_000], ids=range(6))
def test_anything_else_has_none(data: bytes) -> None:
    assert size_of(data) is None
