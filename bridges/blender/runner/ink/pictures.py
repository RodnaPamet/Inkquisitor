# SPDX-License-Identifier: GPL-3.0-or-later
"""How large a picture is, from its first bytes: PNG, JPEG and WebP, the three a GLB may hold that Blender opens.

Asking Blender for a picture's size makes it unpack the whole of it, and a PNG of a few megabytes can unpack to many
gigabytes, in Blender and again in Cycles. So the size is read here first.
"""

import struct
from typing import Final

SIDE_MAX: Final = 16_384
BYTES_MAX: Final = 1024 * 1024 * 1024
"""What a job's pictures may take unpacked, all together, at four bytes a pixel."""
PIXEL_BYTES: Final = 13
"""What Blender was seen to use for each pixel at its highest: an export that packs three pictures into one holds them all."""

HEAD_BYTES: Final = 1024 * 1024
"""Where a picture has to have said its size: a JPEG may put a profile and a small copy of itself before it."""

# The marks of a JPEG that carry its size: every "start of frame", which leaves out DHT, JPG and DAC among them.
_FRAMES: Final = frozenset(range(0xC0, 0xD0)) - {0xC4, 0xC8, 0xCC}


def _jpeg(data: bytes) -> tuple[int, int] | None:
    at = 2
    while at + 9 <= len(data) and data[at] == 0xFF:
        mark = data[at + 1]
        if mark == 0xFF:  # filling
            at += 1
        elif mark in _FRAMES:
            height, width = struct.unpack_from(">HH", data, at + 5)
            return width, height
        else:
            at += 2 + max(int.from_bytes(data[at + 2 : at + 4]), 2)
    return None


def _webp(data: bytes) -> tuple[int, int] | None:
    kind = data[12:16]
    if kind == b"VP8X":
        return int.from_bytes(data[24:27], "little") + 1, int.from_bytes(data[27:30], "little") + 1
    if kind == b"VP8L":
        bits = int.from_bytes(data[21:25], "little")
        return (bits & 0x3FFF) + 1, (bits >> 14 & 0x3FFF) + 1
    if kind == b"VP8 ":
        return int.from_bytes(data[26:28], "little") & 0x3FFF, int.from_bytes(data[28:30], "little") & 0x3FFF
    return None


def size_of(data: bytes) -> tuple[int, int] | None:
    """Its width and height, or none where these are not the first bytes of one of the three."""
    if len(data) < 30:
        return None
    if data[:8] == b"\x89PNG\r\n\x1a\n" and data[12:16] == b"IHDR":
        width, height = struct.unpack_from(">II", data, 16)
        return width, height
    if data[:3] == b"\xff\xd8\xff":
        return _jpeg(data)
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return _webp(data)
    return None
