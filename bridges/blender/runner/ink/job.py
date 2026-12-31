# SPDX-License-Identifier: GPL-3.0-or-later
"""Reading a job folder, before anything of it reaches Blender.

A job folder holds `job.json` and `in/`. Everything is refused here that can be: a job of another shape, a path that is
not one of ours, a link, an input that is not the file the job names, and a GLB that says it is larger than the job may
be or that asks for a file outside itself. The rules a schema cannot say:

  - no object in the JSON names a key twice;
  - inputs, and outputs, are told apart without regard to case, since a disk may not have any;
  - every file a command reads is one of the inputs, and every file in `in/` is one too;
  - a file's ending fits the command that reads or writes it;
  - a command that opens a `.blend` comes first, because opening one puts the whole scene in place of what was there;
  - `mesh.lods` stands once in a job, each of its shares smaller than the one before, and an export that names a level comes
    after it and names one it was asked for; it names a level or objects, never both;
  - `material.assign_maps` brings at least one picture;
  - a place has a size exactly when it is a shape, and stands in the list once.
"""

import hashlib
import os
import re
import stat
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from itertools import pairwise
from typing import Any, Final

from . import blend, fbx, glb, pictures, schema, strict_json
from .stop import Stop

JOB_BYTES_MAX: Final = 4 * 1024 * 1024
"""Four thousand places of a level are about one megabyte."""

Endings = tuple[str, ...]

# Which of a command's parameters name a file, and the endings that file may have.
READS: Final[Mapping[str, Mapping[str, Endings]]] = {
    "asset.import": {"file": (".glb", ".fbx")},
    "scene.describe": {"file": (".blend",)},
    "blockout.build": {"earlier": (".blend",)},
    "material.assign_maps": {"baseColour": (".png",), "normal": (".png",), "packed": (".png",)},
}
WRITES: Final[Mapping[str, Mapping[str, Endings]]] = {
    "render.sheet": {"file": (".png",)},
    "export.gltf": {"file": (".glb",)},
    "export.fbx": {"file": (".fbx",)},
    "blockout.build": {"blend": (".blend",), "glb": (".glb",), "sheet": (".png",)},
}
SHAPES: Final = frozenset({"BOX", "RAMP", "CYLINDER", "STAIRS", "MARKER_MODEL"})

# What Windows takes for a device, whatever the ending.
_DEVICE = re.compile(r"(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\..*)?", re.IGNORECASE)


@dataclass(frozen=True)
class Input:
    file: str
    sha256: str
    bytes: int


@dataclass(frozen=True)
class Command:
    id: str
    name: str
    params: Mapping[str, Any]

    def files(self, table: Mapping[str, Mapping[str, Endings]]) -> list[tuple[str, Endings]]:
        """The files it names in these parameters, each with the endings it may have."""
        return [(self.params[key], ending) for key, ending in table.get(self.name, {}).items() if key in self.params]


@dataclass(frozen=True)
class Job:
    id: str
    input_bytes: int
    triangles: int
    inputs: Sequence[Input]
    commands: Sequence[Command]

    @property
    def outputs(self) -> list[str]:
        return [file for c in self.commands for file, _ in c.files(WRITES)]


def is_link(path: str) -> bool:
    """A symbolic link, or a Windows junction. A path that is not there is none."""
    return os.path.islink(path) or os.path.isjunction(path)


def _plain_file(path: str, what: str) -> os.stat_result:
    if is_link(path):
        raise Stop("PATH_REFUSED", f"{what} is a link")
    found = os.lstat(path)
    if not stat.S_ISREG(found.st_mode):
        raise Stop("PATH_REFUSED", f"{what} is no plain file")
    return found


def read_document(folder: str) -> object:
    """`job.json`, as JSON."""
    path = os.path.join(folder, "job.json")
    try:
        size = _plain_file(path, "job.json").st_size
        if size > JOB_BYTES_MAX:
            raise Stop("JOB_TOO_LARGE", f"job.json is {size} bytes, and may be {JOB_BYTES_MAX}")
        with open(path, "rb") as f:
            return strict_json.loads(f.read(JOB_BYTES_MAX + 1))
    except OSError:
        raise Stop("JOB_UNREADABLE", "job.json cannot be read") from None
    except strict_json.KeyTwice as fault:
        raise Stop("JOB_INVALID", str(fault)) from None
    except strict_json.NotJson as fault:
        raise Stop("JOB_UNREADABLE", f"job.json: {fault}") from None


def job_id_of(document: object, rules: schema.Schema) -> str | None:
    """The id of a job that may be refused for something else, so that the refusal can name it."""
    found = document.get("jobId") if isinstance(document, dict) else None
    try:
        rules.check(found, "id")
    except schema.Violation:
        return None
    return str(found)


def _refuse_twins(files: Sequence[str], what: str) -> None:
    if len({f.casefold() for f in files}) != len(files):
        raise Stop("JOB_INVALID", f"two {what} have one name")


def _refuse_unsafe(file: str) -> None:
    name = file.rsplit("/", 1)[1]
    if _DEVICE.fullmatch(name) or name.endswith(".") or ".." in name:
        raise Stop("PATH_REFUSED", "a file name that is not safe on every system")


def parse(document: Any, rules: schema.Schema) -> Job:
    try:
        rules.check(document, "job")
    except schema.Violation as fault:
        path = fault.definition in ("in", "out")
        raise Stop("PATH_REFUSED" if path else "JOB_INVALID", f"not a job at {fault.place}") from None
    job = Job(
        id=document["jobId"],
        input_bytes=document["budget"]["inputBytes"],
        triangles=document["budget"]["triangles"],
        inputs=[Input(i["file"], i["sha256"], i["bytes"]) for i in document["inputs"]],
        commands=[Command(c["id"], c["name"], c["params"]) for c in document["commands"]],
    )
    files = [i.file for i in job.inputs]
    for file in [*files, *job.outputs]:
        _refuse_unsafe(file)
    _refuse_twins(files, "inputs")
    _refuse_twins(job.outputs, "outputs")
    if len({c.id for c in job.commands}) != len(job.commands):
        raise Stop("JOB_INVALID", "two commands have one id")
    for place, command in enumerate(job.commands):
        reads = command.files(READS)
        for file, ending in [*reads, *command.files(WRITES)]:
            if not file.endswith(ending):
                raise Stop("JOB_INVALID", f"commands/{place} needs a {' or '.join(ending)} file")
        if any(file not in files for file, _ in reads):
            raise Stop("JOB_INVALID", f"commands/{place} reads a file that is not one of the inputs")
        if place > 0 and (command.name == "blockout.build" or any(".blend" in ending for _, ending in reads)):
            raise Stop("JOB_INVALID", f"commands/{place} opens a scene, so it has to come first")
        if command.name == "blockout.build":
            _check_places(place, command.params)
        if command.name == "material.assign_maps" and not reads:
            raise Stop("JOB_INVALID", f"commands/{place} brings no picture")
    _check_levels(job.commands)
    return job


def _check_levels(commands: Sequence[Command]) -> None:
    levels: int | None = None
    for place, command in enumerate(commands):
        if command.name == "mesh.lods":
            ratios = command.params["ratios"]
            if levels is not None or any(b >= a for a, b in pairwise(ratios)):
                raise Stop("JOB_INVALID", f"commands/{place}: levels are made once, each smaller than the one before")
            levels = len(ratios)
        elif (
            command.name in ("export.gltf", "export.fbx")
            and "level" in command.params
            and (command.params["level"] > (levels or 0) or "objects" in command.params)
        ):
            raise Stop("JOB_INVALID", f"commands/{place} names a level nothing makes")


def _check_places(place: int, params: Mapping[str, Any]) -> None:
    ids = [p["inkId"] for p in params["places"]] + params["release"]
    if len(set(ids)) != len(ids):
        raise Stop("JOB_INVALID", f"commands/{place} names one thing twice")
    if any((p["size"] is not None) != (p["kind"] in SHAPES) for p in params["places"]):
        raise Stop("JOB_INVALID", f"commands/{place}: a shape has a size, and nothing else has")
    if "earlier" not in params and (params["release"] or any(p["keep"] for p in params["places"])):
        raise Stop("JOB_INVALID", f"commands/{place} keeps what no file holds")


def _sha256(path: str) -> str:
    with open(path, "rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def _admit_picture(path: str) -> int:
    """Its size is read before anything unpacks it. `scene.Place` adds up what all of them unpack to."""
    with open(path, "rb") as f:
        head = f.read(pictures.HEAD_BYTES)
    size = pictures.size_of(head)
    if head[:4] != b"\x89PNG" or size is None or 0 in size:
        raise Stop("INPUT_MISMATCH", "an input is not a PNG we can read")
    if max(size) > pictures.SIDE_MAX or size[0] * size[1] * 4 > pictures.BYTES_MAX:
        raise Stop("BUDGET_EXCEEDED", "a picture says it is larger than Blender has room for")
    return os.path.getsize(path) * 2


def check_inputs(folder: str, job: Job) -> int:
    """`in/` holds the job's inputs, whole, and nothing else. Each of them is read for what it claims to be. Answers
    about how many bytes Blender will make of them, each as often as the job brings it in."""
    held = 0
    if sum(i.bytes for i in job.inputs) > job.input_bytes:
        raise Stop("BUDGET_EXCEEDED", "the inputs are larger than the job may be")
    place = os.path.join(folder, "in")
    if is_link(place):
        raise Stop("PATH_REFUSED", "in is a link")
    try:
        there = sorted(os.listdir(place)) if os.path.lexists(place) else []
        # what a link leads to is never opened, so every one is refused before the first file is read
        sizes = {f"in/{name}": _plain_file(os.path.join(place, name), "a file in in/").st_size for name in there}
        if set(sizes) != {i.file for i in job.inputs}:
            raise Stop("INPUT_MISMATCH", "in/ does not hold exactly the inputs the job lists")
        for index, one in enumerate(job.inputs):
            path = os.path.join(folder, *one.file.split("/"))
            if sizes[one.file] != one.bytes or _sha256(path) != one.sha256:
                raise Stop("INPUT_MISMATCH", f"inputs/{index} is not the file the job names")
            if one.file.endswith(".glb"):
                times = sum(1 for c in job.commands for file, _ in c.files(READS) if file == one.file)
                held += glb.admit(path, job.triangles) * times
            elif one.file.endswith(".fbx"):
                times = sum(1 for c in job.commands for file, _ in c.files(READS) if file == one.file)
                held += fbx.admit(path, job.triangles) * times
            elif one.file.endswith(".blend"):
                held += blend.admit(path)
            elif one.file.endswith(".png"):
                held += _admit_picture(path)
    except OSError:
        raise Stop("INPUT_MISMATCH", "an input cannot be read") from None
    if held > glb.HELD_BYTES_MAX:
        raise Stop("BUDGET_EXCEEDED", "the inputs together say they hold more than Blender has room for")
    return held
