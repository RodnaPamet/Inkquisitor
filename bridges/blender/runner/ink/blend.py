# SPDX-License-Identifier: GPL-3.0-or-later
"""What a `.blend` holds, read before Blender opens it.

Blender opens other files while it opens this one, whatever it is told of scripts: a linked library, a font, a volume, a
cache of a moving mesh, each at a path the file names. That was tried on 5.2.6 (`tests/program/test_blend_opens_nothing.py`).
A script, a driver's code and a handler do stay where they are with `--disable-autoexec`, so those are let in and never
run. A file that would open another one is refused here, by what its blocks say they are, and Blender never sees it.

THE FORMAT. A head of 17 bytes that ends in the version, then blocks: a code, the number of a struct, an address, a
length, a count, and that many bytes. The codes of two letters are Blender's own kinds of data. The block `DNA1` names
every struct and its members. The whole is usually packed with Zstandard, in one stream of frames.

The kinds are a list of what is LET IN. One that a later Blender adds is refused until somebody has looked at it.
"""

import io
import struct
from collections.abc import Iterator
from dataclasses import dataclass, field
from typing import BinaryIO, Final

from .stop import Stop

BYTES_MAX: Final = 1024 * 1024 * 1024
"""Unpacked. It counts against the memory a job may ask for, as a model's does."""
BLOCKS_MAX: Final = 5_000_000
OBJECTS_MAX: Final = 20_000
_KEPT_MAX: Final = 4 * 1024 * 1024
_STEP: Final = 1024 * 1024

_HEAD: Final = struct.Struct("<4siQqq")
_ZSTD: Final = b"\x28\xb5\x2f\xfd"

# Of Blender's own kinds, the ones that are opened with no other file. A picture, a sound or a film that lies outside is
# opened when it is drawn or played, which nothing here does.
_KINDS: Final = frozenset(b"SC OB ME CU MB MA TE IM LT LA CA KE WO SR SN TX SK SO GR AR AC NT BR PA GD GP WM MC MS LS PL PC WS LP CV PT VF".split())
_OTHERS: Final = frozenset({b"REND", b"TEST", b"GLOB", b"USER", b"DATA", b"DNA1", b"ENDB"})
_SAID: Final = {b"LI": "a linked library", b"ID": "a linked library", b"CF": "a cache file", b"VO": "a volume"}

# Structs that name a file which is read while a scene is worked out. A cloth's or a fluid's cache is one of them.
_STRUCTS: Final = {
    "MeshCacheModifierData": "a mesh cache",
    "MeshSeqCacheModifierData": "a mesh cache",
    "OceanModifierData": "an ocean's cache",
    "FluidModifierData": "a fluid's cache",
    "DynamicPaintModifierData": "a painted cache",
    "PointCache": "a simulation's cache",
    "NodesModifierBake": "a simulation's cache",
}
_IMPORT_NODE: Final = b"GeometryNodeImport"


class NotBlend(Exception):
    """Not a `.blend` this reader knows, or a broken one."""


class OpensOthers(Exception):
    """It would open another file. The word says of which kind."""


class TooLarge(Exception):
    pass


@dataclass
class Seen:
    unpacked: int = 0
    objects: int = 0
    _structs: set[int] = field(default_factory=set)
    _fonts: list[tuple[int, bytes]] = field(default_factory=list)


class _Reader:
    """The unpacked bytes, one after another, and never more of them than may be."""

    def __init__(self, source: BinaryIO) -> None:
        self._source = source
        self.at = 0

    def take(self, size: int) -> bytes:
        self.at += size
        if self.at > BYTES_MAX:
            raise TooLarge
        parts = []
        while size > 0:
            part = self._source.read(min(size, _STEP))
            if not part:
                raise NotBlend("cut short")
            parts.append(part)
            size -= len(part)
        return b"".join(parts)

    def look_through(self, size: int, word: bytes) -> bool:
        """Goes over `size` bytes and says whether the word stands in them."""
        found, tail = False, b""
        while size > 0:
            part = self.take(min(size, _STEP))
            size -= len(part)
            found = found or word in tail + part
            tail = part[-len(word) :]
        return found


def _unpacked(file: BinaryIO) -> BinaryIO:
    start = file.read(4)
    file.seek(0)
    if start != _ZSTD:
        return file
    try:
        import zstandard  # Blender's own Python has it, and only a packed file needs it
    except ImportError:
        raise NotBlend("packed, and there is nothing here to unpack it") from None
    # the window is what the packer asks to be held at once: a file that asks for more than this is refused
    return io.BufferedReader(zstandard.ZstdDecompressor(max_window_size=128 * 1024 * 1024).stream_reader(file, read_across_frames=True))


def _blocks(reader: _Reader) -> Iterator[tuple[bytes, int, int]]:
    head = reader.take(17)
    if head[:13] != b"BLENDER17-01v" or not head[13:].isdigit():
        raise NotBlend("no head that is known")
    for _ in range(BLOCKS_MAX):
        code, number, _, size, _ = _HEAD.unpack(reader.take(_HEAD.size))
        if size < 0:
            raise NotBlend("a block of no size")
        if reader.at + size > BYTES_MAX:
            raise TooLarge
        yield code.rstrip(b"\0"), number, size
        if code == b"ENDB":
            return
    raise TooLarge


class _Dna:
    """The names in a `DNA1` block: every struct, and where its members lie."""

    def __init__(self, data: bytes) -> None:
        self._data, self._at = data, 0
        self._word(b"SDNA")
        self.names = self._texts(b"NAME")
        self.types = self._texts(b"TYPE")
        self._word(b"TLEN")
        self.lengths = self._numbers("h", len(self.types))
        self._word(b"STRC")
        self.structs: list[tuple[int, list[tuple[int, int]]]] = []
        for _ in range(self._numbers("i", 1)[0]):
            kind, count = self._numbers("h", 2)
            row = self._numbers("h", count * 2)
            self.structs.append((kind, list(zip(row[::2], row[1::2], strict=True))))

    def _word(self, word: bytes) -> None:
        self._at += -self._at % 4
        if self._data[self._at : self._at + 4] != word:
            raise NotBlend("its own list of names is broken")
        self._at += 4

    def _numbers(self, kind: str, count: int) -> list[int]:
        if count < 0:
            raise NotBlend("its own list of names is broken")
        found = struct.unpack_from(f"<{count}{kind}", self._data, self._at)
        self._at += struct.calcsize(f"<{count}{kind}")
        return list(found)

    def _texts(self, word: bytes) -> list[str]:
        self._word(word)
        out = []
        for _ in range(self._numbers("i", 1)[0]):
            end = self._data.index(b"\0", self._at)
            out.append(self._data[self._at : end].decode("utf-8", "replace"))
            self._at = end + 1
        return out

    def name_of(self, number: int) -> str:
        return self.types[self.structs[number][0]]

    def text_in(self, number: int, member: str, data: bytes) -> bytes | None:
        """The text a struct's member of fixed length holds, or None where it has no such member."""
        at = 0
        for kind, called in self.structs[number][1]:
            name = self.names[called]
            size = 8 if name.startswith(("*", "(")) else self.lengths[kind]
            for part in name.split("[")[1:]:
                size *= int(part.rstrip("]"))
            if name.split("[")[0] == member:
                return data[at : at + size].partition(b"\0")[0]
            at += size
        return None


def _read(file: BinaryIO) -> Seen:
    reader = _Reader(_unpacked(file))
    seen = Seen()
    dna: _Dna | None = None
    for code, number, size in _blocks(reader):
        if code not in _KINDS and code not in _OTHERS:
            raise OpensOthers(_SAID.get(code, "a kind of data that is not known here"))
        if code == b"DNA1" or code == b"VF":
            if size > _KEPT_MAX:
                raise NotBlend("a block that is too large")
            data = reader.take(size)
            if code == b"DNA1":
                dna = _Dna(data)
            else:
                seen._fonts.append((number, data))
        elif reader.look_through(size, _IMPORT_NODE):
            raise OpensOthers("a node that reads a file")
        seen.objects += code == b"OB"
        seen._structs.add(number)
    if dna is None:
        raise NotBlend("it does not say what it holds")
    for number in seen._structs:
        said = _STRUCTS.get(dna.name_of(number)) if 0 <= number < len(dna.structs) else None
        if said is not None:
            raise OpensOthers(said)
    for number, data in seen._fonts:
        if dna.text_in(number, "name", data) != b"<builtin>":
            raise OpensOthers("a font")
    seen.unpacked = reader.at
    return seen


def read(path: str) -> Seen:
    """What the file holds. Raises for one that is none, that is too large, or that would open another file."""
    with open(path, "rb") as file:
        try:
            return _read(file)
        except (struct.error, IndexError, ValueError):
            raise NotBlend("broken") from None
        except (NotBlend, OpensOthers, TooLarge, OSError):
            raise
        except Exception as fault:  # the unpacker's own kind, which is not there to be named where it is not installed
            raise NotBlend(type(fault).__name__) from None


def admit(path: str) -> int:
    """Refuses what `read` does, in a result's words. Answers how many bytes the file holds unpacked."""
    try:
        seen = read(path)
    except NotBlend as fault:
        raise Stop("INPUT_MISMATCH", f"an input is not a .blend file we can read: {fault}") from None
    except OpensOthers as fault:
        raise Stop("OPENS_OTHER_FILES", f"the file would open another one: {fault}") from None
    except TooLarge:
        raise Stop("BUDGET_EXCEEDED", "the .blend file holds more than Blender has room for") from None
    if seen.objects > OBJECTS_MAX:
        raise Stop("BUDGET_EXCEEDED", f"the .blend file holds more than {OBJECTS_MAX} objects")
    return seen.unpacked
