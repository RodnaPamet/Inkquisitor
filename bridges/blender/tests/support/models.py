# SPDX-License-Identifier: GPL-3.0-or-later
"""Small GLB files, written byte by byte, so that what goes into Blender was made by no 3D program at all.

Points are given in Blender's axes (metres, Z up, a model's front along -Y) and stored in glTF's, `(x, z, -y)`.
"""

import json
import struct
import zlib
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field

from ink import fbx

Point = tuple[float, float, float]
Triangle = tuple[int, int, int]


@dataclass(frozen=True)
class Mesh:
    points: Sequence[Point]
    triangles: Sequence[Triangle]


def box(low: Point, high: Point) -> Mesh:
    """Eight points and twelve triangles, every one facing outward."""
    points = [(x, y, z) for z in (low[2], high[2]) for y in (low[1], high[1]) for x in (low[0], high[0])]
    faces = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]
    return Mesh(points, [t for a, b, c, d in faces for t in ((a, b, c), (a, c, d))])


def joined(*meshes: Mesh) -> Mesh:
    points: list[Point] = []
    triangles: list[Triangle] = []
    for m in meshes:
        first = len(points)
        points += m.points
        triangles += [(a + first, b + first, c + first) for a, b, c in m.triangles]
    return Mesh(points, triangles)


def turned_out(mesh: Mesh) -> Mesh:
    return Mesh(mesh.points, [(a, c, b) for a, b, c in mesh.triangles])


CUBE = box((-0.5, -0.5, 0), (0.5, 0.5, 1))

MARKER = joined(box((-0.5, -1, 0), (0.5, 1, 1)), box((-0.5, 0.5, 1), (0, 1, 3)))
"""1 x 2 x 3 metres and like itself from no side: a low block with a tower at its back, on its right-hand side."""


@dataclass
class Glb:
    """A document under construction. `add` puts a mesh in it; `node` places one."""

    document: dict[str, object] = field(default_factory=lambda: {"asset": {"version": "2.0"}, "scene": 0})
    accessors: list[dict[str, object]] = field(default_factory=list)
    views: list[dict[str, object]] = field(default_factory=list)
    meshes: list[dict[str, object]] = field(default_factory=list)
    nodes: list[dict[str, object]] = field(default_factory=list)
    data: bytes = b""

    def _accessor(self, raw: bytes, component: int, count: int, kind: str, **more: object) -> int:
        self.views.append({"buffer": 0, "byteOffset": len(self.data), "byteLength": len(raw)})
        self.data += raw + b"\0" * (-len(raw) % 4)
        self.accessors.append({"bufferView": len(self.views) - 1, "componentType": component, "count": count, "type": kind, **more})
        return len(self.accessors) - 1

    def add(self, mesh: Mesh, mode: int = 4) -> int:
        stored = [(x, z, -y) for x, y, z in mesh.points]
        raw = b"".join(struct.pack("<3f", *p) for p in stored)
        low, high = ([f(p[i] for p in stored) for i in range(3)] for f in (min, max))
        primitive: dict[str, object] = {"attributes": {"POSITION": self._accessor(raw, 5126, len(stored), "VEC3", min=low, max=high)}, "mode": mode}
        if mesh.triangles:
            corners = [i for t in mesh.triangles for i in t]
            primitive["indices"] = self._accessor(struct.pack(f"<{len(corners)}I", *corners), 5125, len(corners), "SCALAR")
        self.meshes.append({"primitives": [primitive]})
        return len(self.meshes) - 1

    def node(self, name: str, mesh: int | None = None, **more: object) -> int:
        self.nodes.append({"name": name, **({} if mesh is None else {"mesh": mesh}), **more})
        return len(self.nodes) - 1

    def bytes(self, **changes: object) -> bytes:
        children = {c for n in self.nodes for c in _list(n.get("children", []))}
        document = {
            **self.document,
            "scenes": [{"nodes": [i for i in range(len(self.nodes)) if i not in children]}],
            "nodes": self.nodes,
            "meshes": self.meshes,
            "accessors": self.accessors,
            "bufferViews": self.views,
            "buffers": [{"byteLength": len(self.data)}],
            **changes,
        }
        return pack({k: v for k, v in document.items() if v != []}, self.data)


def painted(image: bytes, kind: str = "image/png", glow: bytes | None = None, called: Sequence[str] = ()) -> bytes:
    """A cube with one material, whose colour is `image`. With `glow` it has a second picture, for the light it gives; `called`
    names the pictures in the file."""
    glb = Glb()
    mesh = glb.add(CUBE)
    corners = glb._accessor(struct.pack("<16f", *[0, 0, 1, 0, 0, 1, 1, 1] * 2), 5126, 8, "VEC2")
    primitive = {"attributes": {"POSITION": 0, "TEXCOORD_0": corners}, "indices": 1, "material": 0}
    glb.meshes[mesh] = {"primitives": [primitive]}
    glb.node("Painted", mesh)
    glb._accessor(image, 5121, len(image), "SCALAR")
    glb.accessors.pop()  # an image is a view and no accessor
    material: dict[str, object] = {"name": "Paint", "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}}}
    images = [{"bufferView": len(glb.views) - 1, "mimeType": kind}]
    if glow is not None:
        glb._accessor(glow, 5121, len(glow), "SCALAR")
        glb.accessors.pop()
        images.append({"bufferView": len(glb.views) - 1, "mimeType": kind})
        material |= {"emissiveTexture": {"index": 1}, "emissiveFactor": [1, 1, 1]}
    named = [{**one, "name": name} for one, name in zip(images, called, strict=True)] if called else images
    return glb.bytes(images=named, textures=[{"source": i} for i in range(len(images))], materials=[material])


def png(width: int = 2, height: int = 1) -> bytes:
    """Two pixels, red and green, whatever size it says it is."""

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    head = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    pixels = zlib.compress(b"\0" + b"\xff\0\0" + b"\0\xff\0")
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", head) + chunk(b"IDAT", pixels) + chunk(b"IEND", b"")


def pixels(image: bytes) -> list[list[tuple[int, int, int]]]:
    """The rows of a PNG of 8-bit red, green and blue, from the top."""
    at, data = 8, b""
    while at < len(image):
        length, kind = struct.unpack_from(">I4s", image, at)
        data += image[at + 8 : at + 8 + length] if kind == b"IDAT" else b""
        at += 12 + length
    width, height, depth, colour = struct.unpack_from(">IIBB", image, 16)
    assert (depth, colour) == (8, 2)
    raw, stride = zlib.decompress(data), width * 3 + 1
    above = bytearray(stride + 2)
    rows = []
    for y in range(height):
        how, row = raw[y * stride], bytearray(3) + raw[y * stride + 1 : (y + 1) * stride]
        for x in range(3, len(row)):
            left, up, corner = row[x - 3], above[x], above[x - 3]
            nearest = min((left, up, corner), key=lambda v, p=left + up - corner: abs(p - v))  # type: ignore[misc]
            row[x] = (row[x] + (0, left, up, (left + up) // 2, nearest)[how]) % 256
        rows.append([(row[x], row[x + 1], row[x + 2]) for x in range(3, len(row), 3)])
        above = row
    return rows


def _list(value: object) -> list[object]:
    return value if isinstance(value, list) else []


def pack(document: Mapping[str, object] | bytes, data: bytes = b"") -> bytes:
    text = document if isinstance(document, bytes) else json.dumps(document).encode()
    text += b" " * (-len(text) % 4)
    chunks = struct.pack("<I4s", len(text), b"JSON") + text
    if data:
        chunks += struct.pack("<I4s", len(data), b"BIN\0") + data
    return struct.pack("<4sII", b"glTF", 2, 12 + len(chunks)) + chunks


def model(mesh: Mesh, name: str = "Thing", **placing: object) -> bytes:
    """One mesh in one node."""
    glb = Glb()
    glb.node(name, glb.add(mesh), **placing)
    return glb.bytes()


def grid(side: int) -> bytes:
    """A flat sheet of `2 * side * side` triangles, one metre a side."""
    from array import array

    row = side + 1
    points = array("f", (v for y in range(row) for x in range(row) for v in (x / side, 0.0, -y / side)))
    corners = array("I", (i for y in range(side) for x in range(side) for a in (y * row + x,) for i in (a, a + 1, a + row + 1, a, a + row + 1, a + row)))
    glb = Glb()
    primitive = {
        "attributes": {"POSITION": glb._accessor(points.tobytes(), 5126, row * row, "VEC3", min=[0, 0, -1], max=[1, 0, 0])},
        "indices": glb._accessor(corners.tobytes(), 5125, len(corners), "SCALAR"),
    }
    glb.meshes.append({"primitives": [primitive]})
    glb.node("Grid", 0)
    return glb.bytes()


def rigged() -> bytes:
    glb = Glb()
    mesh = glb.add(CUBE)
    joints = glb._accessor(bytes(4 * 8), 5121, 8, "VEC4")
    weights = glb._accessor(struct.pack("<32f", *([1, 0, 0, 0] * 8)), 5126, 8, "VEC4")
    glb.meshes[mesh]["primitives"][0]["attributes"].update({"JOINTS_0": joints, "WEIGHTS_0": weights})  # type: ignore[index]
    bone = glb.node("Bone")
    glb.node("Body", mesh, skin=0)
    return glb.bytes(skins=[{"joints": [bone]}])


@dataclass(frozen=True)
class Read:
    """What a GLB holds, read here and not by Blender: each node's points where they stand, in Blender's axes."""

    names: Sequence[str]
    points: Sequence[Point]
    triangles: Sequence[Triangle]
    document: Mapping[str, object]

    @property
    def size(self) -> Point:
        x, y, z = (max(p[i] for p in self.points) - min(p[i] for p in self.points) for i in range(3))
        return (x, y, z)

    @property
    def volume(self) -> float:
        """Above nothing only where the faces look outward."""
        total = 0.0
        for a, b, c in ((self.points[i] for i in t) for t in self.triangles):
            total += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])
        return total / 6


def _turned(point: Sequence[float], turn: Sequence[float]) -> Point:
    """glTF's turns are written (x, y, z, w)."""
    (x, y, z), (qx, qy, qz, qw) = point, turn
    tx, ty, tz = 2 * (qy * z - qz * y), 2 * (qz * x - qx * z), 2 * (qx * y - qy * x)
    return (x + qw * tx + qy * tz - qz * ty, y + qw * ty + qz * tx - qx * tz, z + qw * tz + qx * ty - qy * tx)


def read(data: bytes) -> Read:
    """Meshes under nodes that move and turn: one that stretches or has children is refused, since no test here writes one out."""
    length = struct.unpack_from("<I", data, 12)[0]
    document = json.loads(data[20 : 20 + length])
    binary = data[28 + length :]

    def values(index: int, form: str, width: int) -> list[tuple[float, ...]]:
        accessor = document["accessors"][index]
        view = document["bufferViews"][accessor["bufferView"]]
        at = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
        return [struct.unpack_from(f"<{width}{form}", binary, at + i * struct.calcsize(form) * width) for i in range(accessor["count"])]

    names: list[str] = []
    points: list[Point] = []
    triangles: list[Triangle] = []
    for node in document["nodes"]:
        names.append(node["name"])
        assert "scale" not in node and "matrix" not in node and "children" not in node
        dx, dy, dz = node.get("translation", (0, 0, 0))
        turn = node.get("rotation", (0, 0, 0, 1))
        for primitive in document["meshes"][node["mesh"]]["primitives"] if "mesh" in node else []:
            first = len(points)
            points += [(x + dx, -(z + dz), y + dy) for x, y, z in (_turned(p, turn) for p in values(primitive["attributes"]["POSITION"], "f", 3))]
            form = {5121: "B", 5123: "H", 5125: "I"}[document["accessors"][primitive["indices"]]["componentType"]]
            corners = [int(v[0]) + first for v in values(primitive["indices"], form, 1)]
            triangles += [(corners[i], corners[i + 1], corners[i + 2]) for i in range(0, len(corners), 3)]
    return Read(names, points, triangles, document)


def _numbers(node: fbx.Node | None, form: str) -> list[float]:
    raw: bytes = node.values[0][1] if node is not None else b""
    return list(struct.unpack(f"<{len(raw) // struct.calcsize(form)}{form}", raw))


def _settings(node: fbx.Node | None) -> dict[str, list[float]]:
    rows = node.child("Properties70") if node is not None else None
    return {row.values[0][1].decode(): [v for _, v in row.values[4:]] for row in (rows.children if rows is not None else ())}


@dataclass(frozen=True)
class Fbx:
    """What an FBX holds, worked out here from the numbers in it: metres, on whatever axes it says it has. `up` and `front` are
    those axes' numbers and signs."""

    names: Sequence[str]
    meshes: Sequence[str]
    materials: Sequence[str]
    parts: Mapping[str, Read]
    up: tuple[float, float]
    front: tuple[float, float]
    unit_metres: float
    raw_size: Point
    """As the numbers stand in the file, before its unit."""


def read_fbx(path: str) -> Fbx:
    top = fbx.read(path)
    fbx.refuse_what_is_not_ours(top)
    by_name = {n.name: n for n in top}
    whole = _settings(by_name["GlobalSettings"])
    unit = whole["UnitScaleFactor"][0] / 100
    things = by_name["Objects"].children

    def called(thing: fbx.Node) -> str:
        return str(thing.values[1][1].split(b"\0")[0].decode())

    geometry = {t.values[0][1]: t for t in things if t.name == "Geometry"}
    models_ = {t.values[0][1]: t for t in things if t.name == "Model"}
    parts: dict[str, Read] = {}
    every: list[Point] = []
    for link in by_name["Connections"].children:
        child, parent = link.values[1][1], link.values[2][1]
        if child not in geometry or parent not in models_:
            continue
        stands = _settings(models_[parent])
        assert not any(stands.get("Lcl Rotation", [])), "a part that is turned"
        assert all(abs(s - 1) < 1e-6 for s in stands.get("Lcl Scaling", [])), "a part that is stretched"
        dx, dy, dz = stands.get("Lcl Translation", [0, 0, 0])
        flat = _numbers(geometry[child].child("Vertices"), "d")
        raw = [(flat[i] + dx, flat[i + 1] + dy, flat[i + 2] + dz) for i in range(0, len(flat), 3)]
        every += raw
        corners = [int(c) for c in _numbers(geometry[child].child("PolygonVertexIndex"), "i")]
        assert all((c < 0) == (i % 3 == 2) for i, c in enumerate(corners)), "a face that is no triangle"
        triangles = [(corners[i], corners[i + 1], -corners[i + 2] - 1) for i in range(0, len(corners), 3)]
        name = called(models_[parent])
        parts[name] = Read([name], [(x * unit, y * unit, z * unit) for x, y, z in raw], triangles, {})
    return Fbx(
        names=[called(t) for t in things if t.name == "Model"],
        meshes=[called(t) for t in things if t.name == "Geometry"],
        materials=[called(t) for t in things if t.name == "Material"],
        parts=parts,
        up=(whole["UpAxis"][0], whole["UpAxisSign"][0]),
        front=(whole["FrontAxis"][0], whole["FrontAxisSign"][0]),
        unit_metres=unit,
        raw_size=Read([], every, [], {}).size,
    )
