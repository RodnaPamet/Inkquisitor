# SPDX-License-Identifier: GPL-3.0-or-later
"""What a GLB says of itself, read from its header, its JSON and the first bytes of its pictures.

Two files of 436 and 416 bytes each used up a machine's memory in Blender's importer: they said they held two billion and
a hundred million points. A list that is small enough alone does the same when a few thousand parts of the model name it.
So what a file claims is added up, as often as it is used, before Blender sees it. A list nobody uses counts once, since a
reader may unpack it all the same; a picture's bytes count for every picture that names them. A node hangs in one place, and
a scene names each of its tops once, so that nothing walks a branch twice or for ever. And a GLB may name other files (a
`uri`, in an extension too), which a reader opens wherever they are: one that does is refused.

This is the runner's own second lock. The host reads the file too, and more closely, before it makes a job of it.
"""

import base64
import binascii
import os
import struct
from collections.abc import Iterator, Mapping, Sequence
from typing import Any, BinaryIO, Final

from . import pictures, strict_json
from .stop import Stop

OBJECTS_MAX: Final = 4096
JSON_BYTES_MAX: Final = 64 * 1024 * 1024
HELD_BYTES_MAX: Final = 3584 * 1024 * 1024
"""How much Blender may make of all a job brings, by the figures below. With the 350 MB of an empty Blender it stays under
the four gigabytes a host gives it."""
_TRIANGLES, _STRIPS_AND_FANS = 4, (5, 6)
# What Blender 5.2 was seen to use at its highest, over an import, a check, a sheet and an export in one job: for a
# triangle, for each point of each attribute, for each point of each shape, and for each moment of each movement.
_TRIANGLE_BYTES, _ENTRY_BYTES, _SHAPE_BYTES, _KEY_BYTES = 800, 70, 110, 600
_NUMBERS: Final[Mapping[str, int]] = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT2": 4, "MAT3": 9, "MAT4": 16}
_NUMBER_BYTES: Final = 8
"""A number of a list as it was read, and once more as Blender wants it."""
_PACKED_TWICE: Final = 2
"""A picture's packed bytes, as they were read and as Blender keeps them."""
_MESHOPT, _DRACO = ("EXT_meshopt_compression", "KHR_meshopt_compression"), "KHR_draco_mesh_compression"


class NotGlb(Exception):
    """The bytes are no GLB, or its JSON is not shaped as glTF 2.0 says."""


def read_json(path: str) -> Mapping[str, Any]:
    """The JSON chunk of the GLB at `path`."""
    with open(path, "rb") as f:
        head = f.read(20)
        if len(head) != 20:
            raise NotGlb("too short")
        magic, version, length, json_length, kind = struct.unpack("<4sII I4s", head)
        if magic != b"glTF" or version != 2 or kind != b"JSON" or length != os.fstat(f.fileno()).st_size:
            raise NotGlb("its header")
        if json_length > min(length - 20, JSON_BYTES_MAX):
            raise NotGlb("the length of its JSON")
        try:
            document = strict_json.loads(f.read(json_length))
        except strict_json.NotJson as fault:
            raise NotGlb(str(fault)) from None
    if not isinstance(document, dict):
        raise NotGlb("its JSON")
    return document


def _whole(value: Any) -> int:
    if not isinstance(value, int) or isinstance(value, bool) or value < 0:
        raise NotGlb("a count")
    return value


def _at(rows: Sequence[Any], index: Any) -> Any:
    """`rows[index]`, where a number below nothing is no place in it: Python would count it from the end."""
    return rows[_whole(index)]


def _count(document: Mapping[str, Any], accessor: Any) -> int:
    return _whole(_at(document["accessors"], accessor)["count"])


def _mesh_triangles(document: Mapping[str, Any], mesh: Mapping[str, Any]) -> int:
    total = 0
    for primitive in mesh["primitives"]:
        points = primitive["indices"] if "indices" in primitive else primitive["attributes"].get("POSITION")
        corners = 0 if points is None else _count(document, points)
        mode = primitive.get("mode", _TRIANGLES)
        if mode == _TRIANGLES:
            total += corners // 3
        elif mode in _STRIPS_AND_FANS:
            total += max(corners - 2, 0)
    return total


def _placings(document: Mapping[str, Any], node: Mapping[str, Any]) -> int:
    """How many objects one node becomes: one, or as many as it is said to be instanced."""
    instancing = node.get("extensions", {}).get("EXT_mesh_gpu_instancing")
    if instancing is None:
        return 1
    return max((_count(document, a) for a in instancing["attributes"].values()), default=1)


def triangles(document: Mapping[str, Any]) -> int:
    """The triangles the scene is said to hold: each mesh's, as often as it is placed, and once if it never is."""
    try:
        meshes = [_mesh_triangles(document, mesh) for mesh in document.get("meshes", [])]
        placed = [0] * len(meshes)
        for node in document.get("nodes", []):
            if "mesh" in node:
                placed[_whole(node["mesh"])] += _placings(document, node)
        return sum(each * max(times, 1) for each, times in zip(meshes, placed, strict=True))
    except (KeyError, IndexError, TypeError, AttributeError):
        raise NotGlb("its meshes") from None


def _objects(document: Mapping[str, Any]) -> int:
    return sum(_placings(document, node) for node in document.get("nodes", []))


def _largest(document: Mapping[str, Any]) -> int:
    return max((_count(document, i) for i in range(len(document.get("accessors", [])))), default=0)


def _list_bytes(accessor: Mapping[str, Any]) -> int:
    """What one list takes once it is unpacked, whether or not anything uses it and whether or not the file gives it data."""
    kind, count = accessor["type"], _whole(accessor["count"])
    if kind not in _NUMBERS:
        raise NotGlb("the kind of a list")
    changed = _whole(accessor["sparse"]["count"]) if "sparse" in accessor else 0
    if changed > count:
        raise NotGlb("a list that changes more than it holds")
    return (count + changed) * _NUMBERS[kind] * _NUMBER_BYTES


def _hang_once(document: Mapping[str, Any]) -> None:
    """Refuses nodes that are no set of trees, and a scene that names anything but the top of one, or names it twice."""
    nodes = document.get("nodes", [])
    hangs = [False] * len(nodes)
    for node in nodes:
        for child in node.get("children", []):
            if hangs[_whole(child)]:
                raise NotGlb("a node that hangs from two places")
            hangs[child] = True
    # every node hangs at most once, so one that cannot be reached from a top is part of a ring
    waiting = [index for index, below in enumerate(hangs) if not below]
    reached = 0
    while waiting:
        reached += 1
        waiting.extend(nodes[waiting.pop()].get("children", []))
    if reached != len(nodes):
        raise NotGlb("a node that hangs from itself")
    for one in document.get("scenes", []):
        tops = [_whole(top) for top in one.get("nodes", [])]
        if len(set(tops)) != len(tops) or any(hangs[top] for top in tops):
            raise NotGlb("what a scene names")


def _held(document: Mapping[str, Any]) -> int:
    """About how many bytes Blender makes of the file's lists, each counted as often as something uses it."""
    total = triangles(document) * _TRIANGLE_BYTES + sum(_list_bytes(a) for a in document.get("accessors", []))
    for view in document.get("bufferViews", []):
        for packed in (view.get("extensions", {}).get(name) for name in _MESHOPT):
            total += 0 if packed is None else _whole(packed["count"]) * _whole(packed["byteStride"])

    skins: dict[int, set[Any]] = {}  # a mesh is made once for each skeleton that wears it
    for node in document.get("nodes", []):
        if "mesh" in node:
            skins.setdefault(_whole(node["mesh"]), set()).add(node.get("skin"))
    for index, mesh in enumerate(document.get("meshes", [])):
        each = 0
        for primitive in mesh["primitives"]:
            attributes, targets = primitive["attributes"], primitive.get("targets", [])
            points = _count(document, attributes["POSITION"]) if "POSITION" in attributes else 0
            corners = _count(document, primitive["indices"]) if "indices" in primitive else points
            each += max(points, corners) * len(attributes) * _ENTRY_BYTES + points * len(targets) * _SHAPE_BYTES
        total += each * len(skins.get(index, {None}))

    for animation in document.get("animations", []):
        for channel in animation["channels"]:
            sampler = _at(animation["samplers"], channel["sampler"])
            total += max(_count(document, sampler[end]) for end in ("input", "output")) * _KEY_BYTES
    return total


def _uncountable(document: Mapping[str, Any]) -> bool:
    """A mesh packed with Draco says how large it is only inside the packing, and Blender believes that over the file."""
    return any(_DRACO in p.get("extensions", {}) for mesh in document.get("meshes", []) for p in mesh["primitives"])


def _is_within(uri: Any) -> bool:
    """Data written into the address itself. `data:` alone is not enough: without `;base64,` Blender takes the rest of
    the address for a file's path, and follows a `../` in it."""
    return isinstance(uri, str) and uri.startswith("data:") and ";base64," in uri


def _addresses(document: Mapping[str, Any]) -> Iterator[Any]:
    """Every `uri` of the file, wherever it stands: an extension may bring its own. `extras` are the author's, and nobody
    follows what is written there."""
    waiting: list[Any] = [document]
    while waiting:
        one = waiting.pop()
        if isinstance(one, dict):
            for key, value in one.items():
                if key == "uri":
                    yield value
                elif key != "extras":
                    waiting.append(value)
        elif isinstance(one, list):
            waiting.extend(one)


def _data_of(uri: str) -> bytes:
    try:
        return base64.b64decode(uri.split(";base64,", 1)[1], validate=True)
    except (binascii.Error, ValueError):
        raise NotGlb("data that is not base64") from None


def _packed(document: Mapping[str, Any], file: BinaryIO, image: Mapping[str, Any]) -> tuple[bytes, int]:
    """The first bytes of one picture, and how many it has in all."""
    if "uri" in image:
        data = _data_of(image["uri"])
        return data[: pictures.HEAD_BYTES], len(data)
    view = _at(document["bufferViews"], image["bufferView"])
    start, length = _whole(view.get("byteOffset", 0)), _whole(view["byteLength"])
    buffer = _at(document["buffers"], view["buffer"])
    if "uri" in buffer:
        return _data_of(buffer["uri"])[start : start + min(length, pictures.HEAD_BYTES)], length
    file.seek(12)
    binary = 20 + struct.unpack("<I", file.read(4))[0] + 8
    if binary + start + length > os.fstat(file.fileno()).st_size:
        raise NotGlb("a picture longer than the file")
    file.seek(binary + start)
    return file.read(min(length, pictures.HEAD_BYTES)), length


def _pictures(document: Mapping[str, Any], path: str) -> tuple[int, int]:
    """The packed bytes and the pixels of all pictures, each as often as the file lists it."""
    seen: dict[int, tuple[int, int]] = {}
    packed = pixels = 0
    with open(path, "rb") as f:
        for image in document.get("images", []):
            shared = None if "uri" in image else _whole(image["bufferView"])
            if shared is None or shared not in seen:
                head, length = _packed(document, f, image)
                size = pictures.size_of(head)
                if size is None or 0 in size:
                    raise NotGlb("a picture that is none")
                if max(size) > pictures.SIDE_MAX:
                    raise Stop("BUDGET_EXCEEDED", f"a picture says it is more than {pictures.SIDE_MAX} pixels a side")
                found = (length, size[0] * size[1])
                if shared is not None:
                    seen[shared] = found
            else:
                found = seen[shared]
            packed, pixels = packed + found[0], pixels + found[1]
    return packed, pixels


def admit(path: str, triangles_max: int) -> int:
    """Refuses a file that is no GLB, that names another file, or that says it holds more than the job may. Answers about
    how many bytes Blender will make of it, its pictures' pixels left out: `asset.import` adds those up over the job."""
    try:
        document = read_json(path)
        if any(not _is_within(uri) for uri in _addresses(document)):
            raise Stop("PATH_REFUSED", "the model names a file outside itself")
        # a triangle has three corners, so no list of a model within the budget is longer than three times it
        if triangles(document) > triangles_max or _largest(document) > 3 * triangles_max:
            raise Stop("BUDGET_EXCEEDED", "the model says it holds more triangles than the job may")
        if _objects(document) > OBJECTS_MAX:
            raise Stop("BUDGET_EXCEEDED", f"the model says it holds more than {OBJECTS_MAX} objects")
        _hang_once(document)
        if _uncountable(document):
            raise Stop("BUDGET_EXCEEDED", "the model is packed with Draco, so what it holds cannot be counted")
        packed, pixels = _pictures(document, path)
        held = os.path.getsize(path) + _held(document) + packed * _PACKED_TWICE
        if pixels * 4 > pictures.BYTES_MAX:
            raise Stop("BUDGET_EXCEEDED", "the model's pictures are larger than Blender has room for")
        if held + pixels * pictures.PIXEL_BYTES > HELD_BYTES_MAX:
            raise Stop("BUDGET_EXCEEDED", "the model says it holds more points, keys and pictures than Blender has room for")
        return held
    except (KeyError, IndexError, TypeError, AttributeError):
        raise Stop("INPUT_MISMATCH", "an input is not a GLB we can read: its shape") from None
    except NotGlb as fault:
        raise Stop("INPUT_MISMATCH", f"an input is not a GLB we can read: {fault}") from None
