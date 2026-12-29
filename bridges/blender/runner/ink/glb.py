# SPDX-License-Identifier: GPL-3.0-or-later
"""What a GLB says of itself, read from its header and its JSON alone.

Two files of 436 and 416 bytes each used up a machine's memory in Blender's importer: they said they held two billion and
a hundred million points. A list that is small enough alone does the same when a few thousand parts of the model name it.
So what a file claims is added up, as often as it is used, before Blender sees it. And a GLB may name other files (a
`uri`), which the importer opens wherever they are: one that does is refused.

This is the runner's own second lock. The host reads the file too, and more closely, before it makes a job of it.
"""

import os
import struct
from collections.abc import Mapping
from typing import Any, Final

from . import strict_json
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
_NUMBERS: Final[Mapping[str, int]] = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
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


def _count(document: Mapping[str, Any], accessor: Any) -> int:
    return _whole(document["accessors"][accessor]["count"])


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
                placed[node["mesh"]] += _placings(document, node)
        return sum(each * max(times, 1) for each, times in zip(meshes, placed, strict=True))
    except (KeyError, IndexError, TypeError, AttributeError):
        raise NotGlb("its meshes") from None


def _objects(document: Mapping[str, Any]) -> int:
    return sum(_placings(document, node) for node in document.get("nodes", []))


def _largest(document: Mapping[str, Any]) -> int:
    return max((_count(document, i) for i in range(len(document.get("accessors", [])))), default=0)


def _held(document: Mapping[str, Any]) -> int:
    """About how many bytes Blender makes of the file's lists, each counted as often as something uses it."""
    total = triangles(document) * _TRIANGLE_BYTES
    for accessor in document.get("accessors", []):
        if accessor.get("bufferView") is None:  # no data in the file: the importer makes that many zeros
            total += _whole(accessor["count"]) * 4 * _NUMBERS.get(accessor["type"], 16)
    for view in document.get("bufferViews", []):
        for packed in (view.get("extensions", {}).get(name) for name in _MESHOPT):
            total += 0 if packed is None else _whole(packed["count"]) * _whole(packed["byteStride"])

    skins: dict[int, set[Any]] = {}  # a mesh is made once for each skeleton that wears it
    for node in document.get("nodes", []):
        if "mesh" in node:
            skins.setdefault(node["mesh"], set()).add(node.get("skin"))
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
            sampler = animation["samplers"][channel["sampler"]]
            total += max(_count(document, sampler[end]) for end in ("input", "output")) * _KEY_BYTES
    return total


def _uncountable(document: Mapping[str, Any]) -> bool:
    """A mesh packed with Draco says how large it is only inside the packing, and Blender believes that over the file."""
    return any(_DRACO in p.get("extensions", {}) for mesh in document.get("meshes", []) for p in mesh["primitives"])


def _is_within(uri: Any) -> bool:
    """Data written into the address itself. `data:` alone is not enough: without `;base64,` Blender takes the rest of
    the address for a file's path, and follows a `../` in it."""
    return isinstance(uri, str) and uri.startswith("data:") and ";base64," in uri


def _outside(document: Mapping[str, Any]) -> bool:
    sources = [*document.get("buffers", []), *document.get("images", [])]
    return any("uri" in s and not _is_within(s["uri"]) for s in sources)


def admit(path: str, triangles_max: int) -> int:
    """Refuses a file that is no GLB, that names another file, or that says it holds more than the job may. Answers about
    how many bytes Blender will make of it, its pictures left out: how large those are is not in the JSON."""
    try:
        document = read_json(path)
        if _outside(document):
            raise Stop("PATH_REFUSED", "the model names a file outside itself")
        # a triangle has three corners, so no list of a model within the budget is longer than three times it
        if triangles(document) > triangles_max or _largest(document) > 3 * triangles_max:
            raise Stop("BUDGET_EXCEEDED", "the model says it holds more triangles than the job may")
        if _objects(document) > OBJECTS_MAX:
            raise Stop("BUDGET_EXCEEDED", f"the model says it holds more than {OBJECTS_MAX} objects")
        if _uncountable(document):
            raise Stop("BUDGET_EXCEEDED", "the model is packed with Draco, so what it holds cannot be counted")
        held = os.path.getsize(path) + _held(document)
        if held > HELD_BYTES_MAX:
            raise Stop("BUDGET_EXCEEDED", "the model says it holds more points and keys than Blender has room for")
        return held
    except (KeyError, IndexError, TypeError, AttributeError):
        raise Stop("INPUT_MISMATCH", "an input is not a GLB we can read: its shape") from None
    except NotGlb as fault:
        raise Stop("INPUT_MISMATCH", f"an input is not a GLB we can read: {fault}") from None
