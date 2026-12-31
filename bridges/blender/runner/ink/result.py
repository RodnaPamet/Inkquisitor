# SPDX-License-Identifier: GPL-3.0-or-later
"""`result.json`: what was done, and the hash of every file written. It is written last, whole, or not at all."""

import hashlib
import json
import os
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any, Final

from .job import is_link
from .stop import Stop

WARNINGS_MAX: Final = 50

PASS, WARN, FAIL, NOT_ASSESSED = "PASS", "WARN", "FAIL", "NOT_ASSESSED"


@dataclass(frozen=True)
class Check:
    id: str
    result: str
    value: float | None = None
    limit: float | None = None
    about: str | None = None
    """The id of the object it is about, where it is about one."""
    reason: str | None = None

    def as_json(self) -> dict[str, object]:
        out: dict[str, object] = {"id": self.id, "result": self.result, "value": self.value, "limit": self.limit}
        if self.about is not None:
            out["object"] = self.about
        if self.reason is not None:
            out["reason"] = self.reason
        return out


@dataclass
class Report:
    """What one command has to say, filled in while it runs."""

    metrics: dict[str, Any] = field(default_factory=dict)
    checks: list[Check] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    left_out: list[str] = field(default_factory=list)
    """Files the command names and did not write, as it may, and said so in its metrics."""

    def warn(self, line: str) -> None:
        if len(self.warnings) < WARNINGS_MAX:
            self.warnings.append(line)
        else:
            self.warnings[-1] = "and more warnings than are kept"


def outputs_of(folder: str, files: Sequence[str]) -> list[dict[str, object]]:
    """Each file the job asked for, with its hash. One that is missing, empty or a link stops the job."""
    out: list[dict[str, object]] = []
    for file in files:
        path = os.path.join(folder, *file.split("/"))
        if is_link(path) or not os.path.isfile(path) or os.path.getsize(path) == 0:
            raise Stop("OUTPUT_MISSING", f"{file} was not written")
        with open(path, "rb") as f:
            out.append({"file": file, "sha256": hashlib.file_digest(f, "sha256").hexdigest(), "bytes": os.path.getsize(path)})
    return out


def write(folder: str, result: Mapping[str, object]) -> None:
    """Beside its place first, then moved into it: a job killed in the middle leaves no `result.json`.

    A `ValueError`, and nothing on the disk, for a number or a name that JSON cannot hold.
    """
    text = (json.dumps(result, ensure_ascii=False, allow_nan=False, indent=1) + "\n").encode("utf-8")
    beside = os.path.join(folder, "result.json.part")
    with open(beside, "xb") as f:
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
    os.replace(beside, os.path.join(folder, "result.json"))
